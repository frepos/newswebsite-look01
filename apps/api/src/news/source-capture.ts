import { BadRequestException, Injectable, Logger, NotFoundException, OnApplicationShutdown } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { createHash, randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import sharp from 'sharp';
import { normalize } from './content';
import { Database, mode } from './database';
import { day, independent, minute, thresholds } from './editorial-policy';
import { readPresentation } from './presentation-settings';
import { isPublisherLogo, publicMedia, PublisherAccessError, verifiedPublisherPage } from './public-media';
import { PublisherBrowser } from './publisher-browser';
import { directReport, publisherLink } from './source-provenance';

export const captureRetryMinutes = [5, 30, 120, 360] as const;
export const captureInterval = 30_000;
export const captureHostConcurrency = 6;
export const capturesPerHost = 8;
export const retainedRefreshMinutes = 60;
const dateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' });
const dateKey = (date: Date) => dateFormat.format(date);
const digest = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
const captureFields = {
  reportId: true, status: true, dueAt: true, capturedAt: true, metadata: true, fingerprint: true,
  archiveDay: true, archiveSelected: true, editorSelected: true, publishedSource: true, photoHash: true,
} as const;

export async function queueCapture(db: Pick<Prisma.TransactionClient, 'sourceCapture'>, reportId: string, now: Date) {
  await db.sourceCapture.upsert({ where: { reportId }, create: { reportId, dueAt: now, archiveDay: dateKey(now) }, update: {} });
}

@Injectable()
export class SourceCaptureService implements OnApplicationShutdown {
  private readonly log = new Logger(SourceCaptureService.name);
  private readonly browser = new PublisherBrowser();
  private active = false;
  private lastRank = 0;

  constructor(private readonly db: Database) {}

  onApplicationShutdown() {
    return this.browser.close();
  }

  async details(reportId: string) {
    const capture = await this.db.sourceCapture.findUnique({ where: { reportId }, select: captureFields });
    if (!capture) return null;
    const history = await this.db.sourceCaptureVersion.findMany({
      where: { reportId }, take: 30, orderBy: { capturedAt: 'desc' },
      select: { id: true, capturedAt: true, fingerprint: true },
    });
    return { ...capture, history };
  }

  async select(reportId: string, action: 'retry' | 'archive') {
    const report = await this.db.report.findFirst({ where: { id: reportId, mode }, include: { source: true } });
    if (!report) throw new NotFoundException('گزارش پیدا نشد');
    if (!directReport(report) || !['LOCAL', 'INTERNATIONAL'].includes(report.source.kind)) {
      throw new BadRequestException('این گزارش پیوند مستقیم رسانه ندارد');
    }
    const now = new Date();
    await queueCapture(this.db, reportId, now);
    await this.db.sourceCapture.update({ where: { reportId },
      data: { dueAt: now, lease: null, attempts: 0, ...(action === 'archive' ? { editorSelected: true } : {}) } });
    void this.run();
    return this.details(reportId);
  }

  async captureNow(reportId: string) {
    const now = new Date();
    await queueCapture(this.db, reportId, now);
    const job = await this.db.sourceCapture.update({ where: { reportId }, data: { dueAt: now, publishedSource: true },
      select: { ...captureFields, attempts: true, report: { include: { source: true } } } });
    await this.capture(job);
  }

  @Interval(captureInterval)
  async run() {
    if (mode !== 'live' || this.active || process.env.NEWS_COLLECTION === 'off') return;
    this.active = true;
    try {
      const now = new Date();
      if (+now - this.lastRank >= 5 * minute) {
        await this.rankArchive(now);
        this.lastRank = +now;
      }
      const dueQuery = {
        where: { dueAt: { lte: now }, report: { mode, source: { enabled: true } } },
        select: { ...captureFields, attempts: true, report: { include: { source: true } } },
        orderBy: [{ dueAt: 'asc' }, { reportId: 'asc' }],
      } satisfies Prisma.SourceCaptureFindManyArgs;
      const [first, retries] = await Promise.all([
        this.db.sourceCapture.findMany({ ...dueQuery, where: { ...dueQuery.where, status: 'pending' }, take: 50 }),
        this.db.sourceCapture.findMany({ ...dueQuery, where: { ...dueQuery.where, status: { not: 'pending' } }, take: 50 }),
      ]);
      const due = [...first, ...retries];
      const hosts = [...Map.groupBy(due, job => new URL(job.report.url).hostname).values()];
      await Promise.allSettled(hosts.slice(0, captureHostConcurrency).map(async jobs => {
        for (const job of jobs.slice(0, capturesPerHost)) await this.capture(job).catch(error => {
          this.log.warn('Capture ' + job.reportId + ' · ' + (error instanceof Error ? error.name : 'failed'));
        });
      }));
    } catch (error) {
      this.log.warn(error instanceof Error ? error.name : 'Source capture failed');
    } finally {
      this.active = false;
    }
  }

  private async rankArchive(now: Date) {
    const today = dateKey(now);
    const yesterday = dateKey(new Date(+now - day));
    const settings = await readPresentation(this.db);
    // Re-evaluate yesterday once after midnight, when all candidates for that day are known.
    for (const archiveDay of [yesterday, today]) {
      const captures = await this.db.sourceCapture.findMany({
        where: { archiveDay, report: { mode } },
        select: { reportId: true, status: true, archiveSelected: true, editorSelected: true, publishedSource: true,
          photoHash: true, dueAt: true, report: { include: { source: true } } },
      });
      if (!captures.length) continue;
      const byReport = new Map(captures.map(row => [row.reportId, row]));
      const jobs = await this.db.editorialJob.findMany({
        where: { mode, score: { gte: thresholds.normal }, reportIds: { hasSome: [...byReport.keys()] }, state: { notIn: ['rejected', 'deleted', 'withdrawn'] } },
        orderBy: [{ score: 'desc' }, { id: 'asc' }], select: { category: true, reportIds: true },
      });
      const selected = new Set<string>();
      const counts = { iran: 0, world: 0 };
      const events = new Set<string>();
      for (const job of jobs) {
        const category = job.category === 'iran' ? 'iran' : 'world';
        if (counts[category] >= (category === 'iran' ? (settings.archiveIran ?? 40) : (settings.archiveWorld ?? 25))) continue;
        const candidates = job.reportIds.flatMap(id => byReport.has(id) ? [byReport.get(id)!.report] : [])
          .sort((left, right) => Number(right.access === 'TEXT') - Number(left.access === 'TEXT'));
        const primary = candidates[0];
        const event = primary?.eventId ?? primary?.id;
        if (!event || events.has(category + event)) continue;
        events.add(category + event);
        counts[category]++;
        for (const item of independent(candidates)) selected.add(item.id);
      }
      const published = await this.db.article.findMany({
        where: { mode, visible: true, reportIds: { hasSome: [...byReport.keys()] } }, select: { reportIds: true },
      });
      const publishedIds = new Set(published.flatMap(row => row.reportIds));
      for (const row of captures) {
        const archiveSelected = selected.has(row.reportId);
        const publishedSource = row.publishedSource || publishedIds.has(row.reportId);
        if (archiveSelected === row.archiveSelected && publishedSource === row.publishedSource) continue;
        await this.db.sourceCapture.update({ where: { reportId: row.reportId }, data: { archiveSelected, publishedSource,
          ...((archiveSelected || publishedSource) && !row.photoHash && !row.dueAt ? { dueAt: now, attempts: 0 } : {}) } });
      }
    }
    await this.db.sourceCapture.updateMany({
      where: { archiveDay: { lt: today }, archiveSelected: false, editorSelected: false, publishedSource: false,
        report: { mode }, OR: [{ html: { not: null } }, { photoHash: { not: null } }] },
      data: { html: null, photoHash: null },
    });
    await this.db.sourcePhoto.deleteMany({ where: { captures: { none: {} } } });
  }

  private async capture(job: Prisma.SourceCaptureGetPayload<{ select: typeof captureFields & {
    attempts: true; report: { include: { source: true } };
  } }>) {
    const report = job.report;
    const now = new Date();
    const lease = randomUUID();
    const claimed = await this.db.sourceCapture.updateMany({
      where: { reportId: report.id, dueAt: job.dueAt },
      data: { lease, dueAt: new Date(+now + 2 * minute) },
    });
    if (!claimed.count) return;
    let blocked = false;
    const accepts = (url: string) => publisherLink(url, report.source);
    const direct = () => verifiedPublisherPage(report.url, report.title, accepts, AbortSignal.timeout(5500), true);
    const rendered = () => this.browser.read(report.url, report.title, accepts).catch(error => {
      if (error instanceof PublisherAccessError) throw error;
      this.log.warn('Browser capture unavailable for ' + report.sourceId + ' · ' + (error instanceof Error ? error.name : 'failed'));
      return null;
    });
    const page = await (async () => {
      if (report.sourceId === 'irna' || report.sourceId === 'isna') return await rendered() ?? await direct();
      const fetched = await direct();
      return report.sourceId === 'tasnim' && !fetched?.complete ? await rendered() ?? fetched : fetched;
    })().catch(error => {
      blocked = error instanceof PublisherAccessError;
      return null;
    });
    const retained = job.archiveSelected || job.editorSelected || job.publishedSource;
    const imageUrl = page?.imageUrl ?? (isPublisherLogo(report.imageUrl) ? null : report.imageUrl);
    const photo = retained && imageUrl && !job.photoHash ? await this.fetchPhoto(imageUrl) : null;
    const valid = page && (!Number.isFinite(page.publishedAt) || Math.abs(page.publishedAt - +report.sortAt) < 2 * day);
    const status = blocked ? 'blocked' : valid && page.complete ? 'complete' : valid && page.text ? 'partial'
      : report.text ? 'partial' : report.summary ? 'excerpt' : 'failed';
    const attempts = valid && page.complete ? 0 : job.attempts + 1;
    const nextDelay = captureRetryMinutes[job.attempts];
    const dueAt = status === 'complete' ? (retained && +now - +report.observedAt < day ? new Date(+now + retainedRefreshMinutes * minute) : null)
      : nextDelay ? new Date(+now + nextDelay * minute) : null;
    await this.db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'newsroom-collection'}))`;
      const current = await tx.sourceCapture.findUnique({ where: { reportId: report.id }, select: captureFields });
      if (current?.fingerprint !== job.fingerprint || !(await tx.sourceCapture.updateMany({
        where: { reportId: report.id, lease }, data: {
          status: current?.status === 'complete' && status !== 'complete' ? 'complete' : status,
          attempts, lease: null, dueAt,
        },
      })).count) return;
      if (photo) {
        await tx.sourcePhoto.upsert({ where: { hash: photo.hash }, create: photo, update: {} });
        await tx.sourceCapture.update({ where: { reportId: report.id }, data: { photoHash: photo.hash } });
      }
      if (!valid || current?.status === 'complete' && !page.complete) return;
      const publishedAt = Number.isFinite(page.publishedAt) ? new Date(page.publishedAt) : report.publishedAt;
      const metadata = { ...page.details, publisher: report.source.name, sourceId: report.sourceId, via: report.via,
        originalUrl: report.url, canonicalUrl: page.url, publishedAt: publishedAt?.toISOString() ?? null,
        discoveredAt: report.observedAt.toISOString(), imageUrl: page.imageUrl };
      const snapshot = { ...metadata, text: page.text, summary: page.summary };
      const fingerprint = digest(JSON.stringify(snapshot));
      const html = retained || current?.archiveDay === dateKey(now) ? page.html : undefined;
      if (current?.fingerprint === fingerprint) {
        if (html) await tx.sourceCapture.update({ where: { reportId: report.id }, data: { html } });
        return;
      }
      await tx.sourceCaptureVersion.create({ data: { reportId: report.id, capturedAt: now, fingerprint, snapshot } });
      await tx.sourceCapture.update({ where: { reportId: report.id }, data: { capturedAt: now, fingerprint, metadata, html } });
      const stored = await tx.report.findUniqueOrThrow({ where: { id: report.id } });
      const text = page.complete || page.text.length > stored.text.length ? page.text : stored.text;
      const summary = page.summary || stored.summary;
      if (text !== stored.text || summary !== stored.summary) await tx.revision.create({
        data: { reportId: report.id, title: stored.title, text: stored.text, summary: stored.summary, observedAt: now },
      });
      await tx.report.update({ where: { id: report.id }, data: { text, summary,
        imageUrl: page.imageUrl ?? stored.imageUrl, publishedAt, access: text ? 'TEXT' : summary ? 'EXCERPT' : 'HEADLINE',
        searchable: normalize(stored.title + ' ' + summary + ' ' + text),
      } });
    });
  }

  private async fetchPhoto(url: string) {
    try {
      const response = await publicMedia(url, 'image', AbortSignal.timeout(5500));
      const data = await sharp(response.data, { limitInputPixels: 32_000_000 })
        .rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
      return { hash: digest(data), mime: 'image/png', data: new Uint8Array(data) };
    } catch { return null; }
  }
}
