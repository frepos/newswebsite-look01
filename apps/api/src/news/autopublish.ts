import { HttpException, Injectable, Logger, OnApplicationBootstrap, ServiceUnavailableException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import type { EditorialJob, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AIProvider } from './ai-provider';
import { aiOperation } from './ai-usage';
import { sources } from './catalog';
import { normalize } from './content';
import { mode } from './database';
import { type Candidate, day, evaluate, evidenceKey, hasLead, hasVerifiedReporting, independent, type Lane, lanes, minute, thresholds } from './editorial-policy';
import { EditorialStore, capacity, controlId, jobWhere, record } from './editorial-store';
import { CoverageRejected, EditorialWriter, InvalidCopy } from './editorial-writer';
import { directReport, directWire, googleVia } from './source-provenance';
import { readPresentation } from './presentation-settings';

const protectedStates = ['owned', 'withdrawn', 'deleted'];
const retryMinutes = [5, 15, 60];
const evaluationInterval = 5 * minute;
const recheckAt = () => new Date(Date.now() + 60 * minute);
class Deferred extends ServiceUnavailableException {}

@Injectable()
export class AutoPublisher implements OnApplicationBootstrap {
  private readonly log = new Logger(AutoPublisher.name);
  private readonly running = new Set<string>();
  nextEvaluationAt: Date | null = null;

  constructor(private readonly store: EditorialStore, private readonly ai: AIProvider, private readonly writer: EditorialWriter) {}

  onApplicationBootstrap() {
    if (mode === 'live') {
      this.nextEvaluationAt = new Date(Date.now() + 10_000);
      setTimeout(() => {
        this.nextEvaluationAt = new Date(Date.now() + evaluationInterval - 10_000);
        void this.run();
      }, 10_000).unref();
    }
  }

  @Interval(evaluationInterval)
  async scheduledEvaluation() {
    this.nextEvaluationAt = mode === 'live' ? new Date(Date.now() + evaluationInterval) : null;
    await this.run();
  }

  isEvaluating(category: string) {
    return this.running.has(category);
  }

  async run() {
    if (mode !== 'live') return;
    await Promise.all(lanes.map(async lane => {
      if (this.running.has(lane.category)) return;
      this.running.add(lane.category);
      try {
        await this.evaluateLane(lane);
        if (this.ai.configured) await this.process(lane);
      } catch (error) {
        this.log.error(lane.category + ': ' + (error instanceof Error ? error.name : 'publisher failure'));
      } finally {
        this.running.delete(lane.category);
      }
    }));
  }

  private async evaluateLane(lane: Lane) {
    const db = this.store.db;
    const now = Date.now();
    const category = lane.category;
    const sourceIds = sources.filter(source => category === 'iran' ? ['LOCAL', 'SOCIAL'].includes(source.kind) : source.kind === 'INTERNATIONAL').map(s => s.id);
    const rows = (await db.report.findMany({
      where: { mode, ...directWire, sourceId: { in: sourceIds }, source: { enabled: true }, sections: { has: 'economy' },
        collections: { has: 'feed' }, sortAt: { gte: new Date(now - day), lte: new Date(now) } },
      include: { source: true, capture: { select: { status: true, fingerprint: true } } }, orderBy: [{ sortAt: 'desc' }, { id: 'asc' }],
    })).filter(directReport);
    const settings = await readPresentation(db);
    const ids = rows.map(row => row.id);
    const recent = await db.editorialJob.findMany({ where: { mode, OR: [
      { reportIds: { hasSome: ids } }, { category, updatedAt: { gte: new Date(now - 2 * day) } },
      { category, state: { in: ['queued', 'retry', 'working'] } },
    ] } });
    const byReport = new Map<string, EditorialJob>();
    const jobs = new Map(recent.map(job => [job.id, job]));
    for (const job of recent) for (const id of job.reportIds) {
      if (!byReport.has(id) || job.articleId || protectedStates.includes(job.state)) byReport.set(id, job);
    }
    const events = Map.groupBy(rows, row => row.eventId ?? row.id);
    const groups = new Map<string, Candidate[]>();
    for (const [key, members] of events) {
      const linked = members.flatMap(item => byReport.get(item.id) ?? []);
      const existing = linked.find(j => protectedStates.includes(j.state)) ?? linked.find(j => j.articleId) ?? linked[0];
      const id = existing?.id ?? [mode, category, key].join('-');
      groups.set(id, [...(groups.get(id) ?? []), ...members]);
    }
    const fresh: Prisma.EditorialJobCreateManyInput[] = [];
    for (const [id, items] of groups) {
      const prior = jobs.get(id);
      if (prior && (prior.category !== category || protectedStates.includes(prior.state) || prior.state === 'working')) continue;
      const fingerprint = evidenceKey(items);
      const preference = prior?.articleId && settings.articleFormat === 'quick' ? 'evidence' : settings.articleFormat;
      const assessment = evaluate(items, lane, now, preference);
      const reportIds = items.map(item => item.id);
      if (prior?.fingerprint === fingerprint) {
        if (prior.state === 'queued' && prior.score !== assessment.score) {
          await db.editorialJob.updateMany({ where: jobWhere(prior), data: { score: assessment.score, updatedAt: prior.updatedAt } });
        }
        continue;
      }
      const data = { ...assessment, headline: items[0].title, reportIds, fingerprint };
      if (prior?.articleId && assessment.state !== 'queued') {
        data.format = prior.format;
      }
      if (prior) {
        // Rolling-window expiry by itself is never new evidence.
        if (prior.articleId && reportIds.every(r => prior.reportIds.includes(r)) &&
            (prior.fingerprint === 'legacy' || prior.reportIds.length > reportIds.length)) {
          await db.editorialJob.updateMany({ where: jobWhere(prior), data: { fingerprint, reportIds } });
          continue;
        }
        await db.editorialJob.updateMany({ where: jobWhere(prior), data: { ...data, attempts: 0 } });
      } else fresh.push({ ...data, id, category, mode });
    }
    if (fresh.length) await db.editorialJob.createMany({ data: fresh, skipDuplicates: true });
    const expired = recent.filter(job => job.category === category && !groups.has(job.id) && ['queued', 'retry'].includes(job.state));
    for (const job of expired) await db.editorialJob.updateMany({ where: jobWhere(job),
      data: { state: 'held', reason: 'گزارش مستقیم واجد شرایط در بازه انتشار موجود نیست' } });
    await db.editorialJob.updateMany({ where: { mode, category, state: 'working', dueAt: { lte: new Date() } },
      data: { state: 'retry', reason: 'بازیابی پردازش نیمه‌تمام', lease: null } });
    await db.editorialControl.upsert({ where: { id: controlId }, create: { id: controlId, checkedAt: new Date() }, update: { checkedAt: new Date() } });
    this.log.log(category + ': ' + rows.length + ' reports, ' + groups.size + ' events, ' + fresh.length + ' new');
  }

  private async process(lane: Lane) {
    const deadline = Date.now() + 4 * minute;
    // Leave capacity for later arrivals even when a backlog contains many rejected reports.
    let remaining = Math.max(2, Math.ceil(lane.calls / 72));
    const db = this.store.db;
    while (remaining > 0 && Date.now() < deadline) {
      if (!await capacity(db, lane, true, true)) break;
      const allowNew = await capacity(db, lane, false, true);
      const next = await this.nextJob(lane, allowNew);
      if (!next) break;
      const lease = randomUUID();
      const claim = await db.editorialJob.updateMany({ where: jobWhere(next), data: {
        state: 'working', lease, dueAt: new Date(Date.now() + 5 * minute), reason: 'در حال بررسی و نگارش' } });
      if (!claim.count) continue;
      remaining--;
      const job = { ...next, lease };
      try {
        await this.publish(job, lane);
      } catch (error) {
        if (error instanceof Deferred) {
          await this.finish(job, 'queued', 'در انتظار ظرفیت انتشار', new Date(Date.now() + 5 * minute));
          break;
        }
        await this.failure(job, error);
      }
    }
  }

  private async nextJob(lane: Lane, allowNew: boolean) {
    const db = this.store.db;
    const now = new Date();
    const where = { mode, category: lane.category, state: { in: ['queued', 'retry'] }, dueAt: { lte: now },
      ...(allowNew ? {} : { articleId: { not: null } }) };
    const oldest = await db.editorialJob.findFirst({ where, orderBy: [{ score: 'desc' }, { dueAt: 'asc' }, { id: 'asc' }] });
    if (!oldest) return oldest;
    const tied = await db.editorialJob.findMany({ where: { ...where, score: oldest.score }, orderBy: [{ dueAt: 'asc' }, { id: 'asc' }] });
    const eligible = tied;
    if (eligible.length < 2) return oldest;
    const coverage = await db.report.findMany({
      where: { mode, via: googleVia, sortAt: { gte: new Date(now.getTime() - day), lte: now },
        searchable: { in: eligible.map(job => normalize(job.headline)) } },
      distinct: ['searchable'], select: { searchable: true },
    });
    return eligible.find(job => coverage.some(row => row.searchable === normalize(job.headline))) ?? oldest;
  }

  private async finish(job: EditorialJob, state: string, reason: string, dueAt = new Date()) {
    await this.store.locked(async tx => {
      const result = await tx.editorialJob.updateMany({ where: { id: job.id, lease: job.lease, state: 'working' },
        data: { state: state === 'unchanged' ? 'published' : state, reason, lease: null, dueAt } });
      if (result.count) await record(tx, job, state, reason);
    });
  }

  private async failure(job: EditorialJob, error: unknown) {
    const coverageRejected = error instanceof CoverageRejected;
    const delay = coverageRejected ? undefined : retryMinutes[job.attempts];
    const reason = error instanceof InvalidCopy || error instanceof HttpException ? error.message : 'خطای پردازش خبر';
    const provider = error instanceof HttpException;
    await this.store.locked(async tx => {
      const state = coverageRejected ? 'held' : delay ? 'retry' : 'failed';
      const result = await tx.editorialJob.updateMany({ where: { id: job.id, lease: job.lease, state: 'working' },
        data: { state, reason, attempts: { increment: 1 }, lease: null, dueAt: new Date(Date.now() + (delay ?? 0) * minute) } });
      if (!result.count) return;
      await record(tx, job, 'failed', reason);
      if (delay) await record(tx, job, 'retry', String(delay));
      if (provider) await tx.editorialControl.update({ where: { id: controlId },
        data: { problem: reason, blockedUntil: new Date(Date.now() + (delay ?? 60) * minute) } });
    });
    this.log.warn(job.category + ': ' + reason);
  }

  private async publish(job: EditorialJob, lane: Lane) {
    const db = this.store.db;
    const reports = (await db.report.findMany({ where: { id: { in: job.reportIds }, mode, ...directWire, source: { enabled: true } },
      include: { source: true, capture: { select: { status: true, fingerprint: true } } }, orderBy: [{ sortAt: 'desc' }, { id: 'asc' }] })).filter(directReport);
    if (!reports.length || reports[0].sortAt.getTime() < Date.now() - day) return this.finish(job, 'held', 'گزارش مستقیم واجد شرایط در بازه انتشار موجود نیست');
    if (evidenceKey(reports) !== job.fingerprint) return this.finish(job, 'held', 'اطلاعات منبع تغییر کرد');
    const previous = job.articleId ? await db.article.findUnique({ where: { id: job.articleId } }) : null;
    if (job.articleId && (!previous?.auto || previous.owned || !previous.visible)) return this.finish(job, 'owned', 'در اختیار دبیر');
    const ranked = reports.slice().sort((a, b) => Number(hasVerifiedReporting(b)) - Number(hasVerifiedReporting(a)) || Number(hasLead(b)) - Number(hasLead(a)));
    const material = independent(ranked);
    const settings = await readPresentation(db);
    const preference = previous && settings.articleFormat === 'quick' ? 'evidence' : settings.articleFormat;
    const decision = evaluate(reports, lane, Date.now(), preference);
    if (previous && (decision.state !== 'queued' || decision.format === 'flash')) {
      return this.finish(job, 'unchanged', 'در انتظار اطلاعات تکمیلی', recheckAt());
    }
    if (decision.state !== 'queued') return this.finish(job, decision.state, decision.reason, recheckAt());
    const reserve = () => this.store.locked(async tx => {
      if (!await capacity(tx, lane, !!previous, true) || !await tx.editorialJob.count({ where: { id: job.id, lease: job.lease } })) throw new Deferred();
      await tx.editorialJob.updateMany({ where: { id: job.id, lease: job.lease, state: 'working' },
        data: { dueAt: new Date(Date.now() + 5 * minute) } });
      await record(tx, job, 'call');
    });
    const operation = aiOperation('desk', previous ? { kind: 'article', id: previous.id } : undefined);
    const copy = await this.writer.write(material, decision.format, decision.score, thresholds.high, previous, operation, reserve, settings);
    await db.editorialControl.updateMany({ where: { id: controlId, blockedUntil: { lte: new Date() } },
      data: { blockedUntil: null, problem: null } });
    if (copy.held) return this.finish(job, copy.reject ? 'rejected' : 'held', copy.reject ? 'نامرتبط یا تکراری' : 'شواهد ناکافی، متناقض یا بدون تحول تازه');
    if (previous && normalize([previous.headline, previous.lead, previous.body].join(' ')) ===
      normalize([copy.data.headline, copy.data.lead, copy.data.body].join(' '))) return this.finish(job, 'unchanged', 'بدون تغییر محتوایی', recheckAt());
    const articleId = await this.store.locked(async tx => {
      if (!await tx.editorialJob.count({ where: { id: job.id, lease: job.lease, state: 'working' } })) return;
      if (!await capacity(tx, lane, !!previous, false)) throw new Deferred();
      const latest = await tx.report.findMany({ where: { mode, ...directWire, id: { in: job.reportIds }, source: { enabled: true } },
        include: { source: true, capture: { select: { status: true, fingerprint: true } } }, orderBy: [{ sortAt: 'desc' }, { id: 'asc' }] });
      if (evidenceKey(latest.filter(directReport)) !== job.fingerprint) throw new Deferred();
      const duplicate = await tx.article.findFirst({ where: { mode, id: { not: previous?.id ?? '' },
        OR: [{ reportIds: { hasSome: job.reportIds } }, { headline: copy.data.headline, publishedAt: { gte: new Date(Date.now() - day) } }] },
        select: { id: true } });
      if (duplicate) {
        await tx.editorialJob.update({ where: { id: job.id }, data: { state: 'held', lease: null, reason: 'پیش‌تر منتشر شده است' } });
        await record(tx, job, 'duplicate');
        return;
      }
      const format = previous && previous.format !== 'flash' ? 'developing' : decision.format;
      const archived = settings.sourceImage && !previous?.image ? await tx.sourceCapture.findFirst({
        where: { reportId: { in: copy.data.reportIds }, photoHash: { not: null } },
        select: { photo: { select: { data: true } }, metadata: true }, orderBy: { reportId: 'asc' },
      }) : null;
      const metadata = archived?.metadata as { caption?: string; alt?: string } | null;
      const data = { ...copy.data, format, ...(archived?.photo ? {
        image: archived.photo.data, alt: metadata?.alt ?? '', caption: metadata?.caption ?? '',
      } : {}) };
      const published = previous
        ? await tx.article.update({ where: { id: previous.id, updatedAt: previous.updatedAt, visible: true, owned: false },
            data: { ...data, revisedAt: new Date() } })
        : await tx.article.create({ data: { ...data, id: 'auto-' + randomUUID().replaceAll('-', ''), auto: true, mode, category: job.category } });
      const action = previous ? 'updated' : 'published';
      const reason = previous ? 'اطلاعات جدید منتشر شد' : 'انتشار خودکار';
      await tx.editorialJob.update({ where: { id: job.id }, data: { state: 'published', format, lease: null, articleId: published.id,
        reason, headline: published.headline, attempts: 0, dueAt: format === 'flash' ? recheckAt() : new Date() } });
      await record(tx, job, action, reason, previous ?? published);
      await tx.editorialLog.create({ data: { mode, category: job.category, jobId: job.id,
        action: 'quality', detail: copy.quality.corrected ? 'بازنویسی پس از بازبینی' : copy.quality.reviewed ? 'بازبینی مستقل' : 'بررسی شواهد',
        snapshot: copy.quality } });
      return published.id;
    });
    if (articleId) await this.ai.recordWork(operation, previous ? 'update' : 'publication', { kind: 'article', id: articleId });
  }
}
