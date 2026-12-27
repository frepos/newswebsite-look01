import { HttpException, Injectable, Logger, OnApplicationBootstrap, ServiceUnavailableException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import type { EditorialJob, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AIProvider } from './ai-provider';
import { aiOperation } from './ai-usage';
import { sources } from './catalog';
import { hostMatches, normalize } from './content';
import { mode } from './database';
import { type Candidate, day, evaluate, evidenceKey, independent, type Lane, lanes, minute, thresholds } from './editorial-policy';
import { EditorialStore, capacity, controlId, jobWhere, record } from './editorial-store';
import { EditorialWriter, InvalidCopy } from './editorial-writer';
import { article } from './public-media';

const protectedStates = ['owned', 'withdrawn', 'deleted'];
const retryMinutes = [5, 15, 60];
class Deferred extends ServiceUnavailableException {}

@Injectable()
export class AutoPublisher implements OnApplicationBootstrap {
  private readonly log = new Logger(AutoPublisher.name);
  private readonly running = new Set<string>();

  constructor(private readonly store: EditorialStore, private readonly ai: AIProvider, private readonly writer: EditorialWriter) {}

  onApplicationBootstrap() {
    if (mode === 'live') setTimeout(() => void this.run(), 10_000).unref();
  }

  @Interval(5 * minute)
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
    const rows = await db.report.findMany({
      where: { mode, sourceId: { in: sourceIds }, source: { enabled: true }, sections: { has: 'economy' },
        collections: { has: 'feed' }, sortAt: { gte: new Date(now - day), lte: new Date(now) } },
      include: { source: true }, orderBy: [{ sortAt: 'desc' }, { id: 'asc' }],
    });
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
      const assessment = evaluate(items, lane, now);
      const reportIds = items.map(item => item.id);
      if (prior?.fingerprint === fingerprint) {
        if (prior.state === 'queued' && prior.score !== assessment.score) {
          await db.editorialJob.updateMany({ where: jobWhere(prior), data: { score: assessment.score, updatedAt: prior.updatedAt } });
        }
        if (prior.state !== 'held' || prior.reason !== 'در انتظار متن یا منبع مستقل' || prior.dueAt.getTime() > now) continue;
        if (!items.some(canEnrich)) continue;
      }
      const data = { ...assessment, headline: items[0].title, reportIds, fingerprint };
      if (prior?.articleId && assessment.state !== 'queued') {
        data.format = prior.format;
      }
      if (assessment.state === 'held' && assessment.reason === 'در انتظار متن یا منبع مستقل' && items.some(canEnrich)) {
        data.state = 'queued';
        data.reason = 'جستجوی متن منبع';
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
    for (const job of expired) await db.editorialJob.updateMany({ where: jobWhere(job), data: { state: 'held', reason: 'خارج از بازه انتشار' } });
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
      const next = await db.editorialJob.findFirst({
        where: { mode, category: lane.category, state: { in: ['queued', 'retry'] }, dueAt: { lte: new Date() },
          ...(allowNew ? {} : { articleId: { not: null } }) },
        orderBy: [{ score: 'desc' }, { dueAt: 'asc' }, { id: 'asc' }],
      });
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

  private async finish(job: EditorialJob, state: string, reason: string, dueAt = new Date()) {
    await this.store.locked(async tx => {
      const result = await tx.editorialJob.updateMany({ where: { id: job.id, lease: job.lease, state: 'working' },
        data: { state: state === 'unchanged' ? 'published' : state, reason, lease: null, dueAt } });
      if (result.count) await record(tx, job, state, reason);
    });
  }

  private async failure(job: EditorialJob, error: unknown) {
    const delay = retryMinutes[job.attempts];
    const reason = error instanceof InvalidCopy || error instanceof HttpException ? error.message : 'خطای پردازش خبر';
    const provider = error instanceof HttpException;
    await this.store.locked(async tx => {
      const state = delay ? 'retry' : 'failed';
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
    const reports = await db.report.findMany({ where: { id: { in: job.reportIds }, mode, source: { enabled: true } },
      include: { source: true }, orderBy: [{ sortAt: 'desc' }, { id: 'asc' }] });
    if (!reports.length || reports[0].sortAt.getTime() < Date.now() - day) return this.finish(job, 'held', 'خارج از بازه انتشار');
    if (evidenceKey(reports) !== job.fingerprint) return this.finish(job, 'held', 'اطلاعات منبع تغییر کرد');
    const previous = job.articleId ? await db.article.findUnique({ where: { id: job.articleId } }) : null;
    if (job.articleId && (!previous?.auto || previous.owned || !previous.visible)) return this.finish(job, 'owned', 'در اختیار دبیر');
    const ranked = reports.slice().sort((a, b) => Number(hasText(b)) - Number(hasText(a)));
    const material = independent(ranked);
    await Promise.all(material.map(async item => {
      if (!canEnrich(item)) return;
      const extra = await article(item.url, item.title, AbortSignal.timeout(5500));
      if (extra.excerpt.length > item.summary.length) item.summary = extra.excerpt;
      if (!item.imageUrl && extra.imageUrl) item.imageUrl = extra.imageUrl;
    }));
    const decision = evaluate(reports, lane, Date.now());
    if (decision.state !== 'queued') return this.finish(job, decision.state, decision.reason, new Date(Date.now() + 60 * minute));
    if (previous && previous.format !== 'flash' && decision.format === 'flash') return this.finish(job, 'held', 'در انتظار اطلاعات تکمیلی');
    const reserve = () => this.store.locked(async tx => {
      if (!await capacity(tx, lane, !!previous, true) || !await tx.editorialJob.count({ where: { id: job.id, lease: job.lease } })) throw new Deferred();
      await record(tx, job, 'call');
    });
    const operation = aiOperation('desk', previous ? { kind: 'article', id: previous.id } : undefined);
    const copy = await this.writer.write(material, decision.format, decision.score, thresholds.high, previous, operation, reserve);
    await db.editorialControl.updateMany({ where: { id: controlId, blockedUntil: { lte: new Date() } },
      data: { blockedUntil: null, problem: null } });
    if (copy.held) return this.finish(job, copy.reject ? 'rejected' : 'held', copy.reject ? 'نامرتبط یا تکراری' : 'شواهد ناکافی، متناقض یا بدون تحول تازه');
    if (previous && normalize(previous.body) === normalize(copy.data.body)) return this.finish(job, 'unchanged', 'بدون تغییر محتوایی');
    const articleId = await this.store.locked(async tx => {
      if (!await tx.editorialJob.count({ where: { id: job.id, lease: job.lease, state: 'working' } })) return;
      if (!await capacity(tx, lane, !!previous, false)) throw new Deferred();
      const latest = await tx.report.findMany({ where: { mode, id: { in: job.reportIds }, source: { enabled: true } },
        include: { source: true }, orderBy: [{ sortAt: 'desc' }, { id: 'asc' }] });
      if (evidenceKey(latest) !== job.fingerprint) throw new Deferred();
      const duplicate = await tx.article.findFirst({ where: { mode, id: { not: previous?.id ?? '' },
        OR: [{ reportIds: { hasSome: job.reportIds } }, { headline: copy.data.headline, publishedAt: { gte: new Date(Date.now() - day) } }] },
        select: { id: true } });
      if (duplicate) {
        await tx.editorialJob.update({ where: { id: job.id }, data: { state: 'held', lease: null, reason: 'پیش‌تر منتشر شده است' } });
        await record(tx, job, 'duplicate');
        return;
      }
      const format = previous ? 'developing' : decision.format;
      const data = { ...copy.data, format };
      const published = previous
        ? await tx.article.update({ where: { id: previous.id, updatedAt: previous.updatedAt, visible: true, owned: false },
            data: { ...data, revisedAt: new Date() } })
        : await tx.article.create({ data: { ...data, id: 'auto-' + randomUUID().replaceAll('-', ''), auto: true, mode, category: job.category } });
      const action = previous ? 'updated' : 'published';
      const reason = previous ? 'اطلاعات جدید منتشر شد' : 'انتشار خودکار';
      await tx.editorialJob.update({ where: { id: job.id }, data: { state: 'published', format, lease: null, articleId: published.id,
        reason, headline: published.headline, attempts: 0 } });
      await record(tx, job, action, reason, previous ?? published);
      return published.id;
    });
    if (articleId) await this.ai.recordWork(operation, previous ? 'update' : 'publication', { kind: 'article', id: articleId });
  }
}

function hasText(item: Candidate) {
  return Math.max(item.summary.trim().length, item.text.trim().length) >= 100;
}

function canEnrich(item: Candidate) {
  return !hasText(item) && item.source.kind !== 'SOCIAL' && hostMatches(item.url, item.source.site);
}
