import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Article, EditorialJob, Prisma } from '@prisma/client';
import { Database, mode, reviewer } from './database';
import { day, type Lane, minute } from './editorial-policy';
import { automaticEnabled } from './presentation-settings';

export type Transaction = Prisma.TransactionClient;
type Job = Pick<EditorialJob, 'id' | 'category'>;
export const controlId = 'desk-' + mode;
export const jobWhere = (job: EditorialJob) => ({ id: job.id, mode, lease: job.lease, updatedAt: job.updatedAt });

export function record(tx: Transaction, job: Job, action: string, detail = '', article?: Article) {
  const snapshot = article && {
    headline: article.headline, lead: article.lead, body: article.body, category: article.category,
    format: article.format, sources: article.sources, reportIds: article.reportIds, imageUrl: article.imageUrl,
    publishedAt: article.publishedAt.toISOString(), updatedAt: article.updatedAt.toISOString(),
  };
  return tx.editorialLog.create({ data: { jobId: job.id, mode, category: job.category, action, detail, snapshot } });
}

export async function usage(tx: Transaction, category: string, now = Date.now()) {
  const recent = { mode, category, createdAt: { gte: new Date(now - day) } };
  const counts = await tx.editorialLog.groupBy({ by: ['action'], where: recent, _count: true });
  const count = (action: string) => counts.find(row => row.action === action)?._count ?? 0;
  const hourly = await tx.editorialLog.count({ where: { ...recent, action: 'published', createdAt: { gte: new Date(now - 60 * minute) } } });
  return { daily: count('published'), hourly, calls: count('call'), updates: count('updated'), failures: count('failed'), retries: count('retry') };
}

export async function laneStatus(tx: Transaction, lane: Lane, now: number) {
  const used = await usage(tx, lane.category, now);
  const limits = [
    { key: 'hourly', action: 'published', window: 60 * minute },
    { key: 'daily', action: 'published', window: day },
    { key: 'calls', action: 'call', window: day },
  ] as const;
  const windows = await Promise.all(limits.map(async ({ key, action, window }) => {
    const remaining = Math.max(0, lane[key] - used[key]);
    if (remaining > 0) return { remaining, availableAt: null };
    const entry = await tx.editorialLog.findFirst({
      where: { mode, category: lane.category, action, createdAt: { gte: new Date(now - window) } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], skip: used[key] - lane[key], select: { createdAt: true },
    });
    return { remaining, availableAt: entry ? new Date(+entry.createdAt + window + 1) : null };
  }));
  const [hourly, daily, calls] = windows;
  return { ...lane, used, capacity: { hourly, daily, calls } };
}

export async function capacity(tx: Transaction, lane: Lane, updating: boolean, calling: boolean) {
  if (!await automaticEnabled(tx)) return false;
  const control = await tx.editorialControl.findUnique({ where: { id: controlId } });
  if (control?.paused || (control?.blockedUntil && control.blockedUntil > new Date())) return false;
  const used = await usage(tx, lane.category);
  return (!calling || used.calls < lane.calls) && (updating || (used.daily < lane.daily && used.hourly < lane.hourly));
}

@Injectable()
export class EditorialStore {
  constructor(readonly db: Database) {}

  // Serialize short commit sections across workers. Fetching and AI calls happen outside.
  locked<T>(fn: (tx: Transaction) => Promise<T>) {
    return this.db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(41260727)`;
      return fn(tx);
    }, { timeout: 15000 });
  }

  async change(id: string, action: string, expected: string) {
    return this.locked(async tx => {
      const job = await tx.editorialJob.findFirst({ where: { id, mode } });
      if (!job) throw new NotFoundException('خبر پیدا نشد');
      if (job.updatedAt.toISOString() !== expected || job.state === 'deleted') throw new ConflictException('وضعیت تغییر کرده است. دوباره بررسی کنید.');
      const article = job.articleId ? await tx.article.findFirst({ where: { id: job.articleId, mode } }) : null;
      const set = async (state: string, reason: string, extra: Prisma.EditorialJobUpdateInput = {}) => {
        await tx.editorialJob.update({ where: { id }, data: { state, reason, lease: null, ...extra } });
        await record(tx, job, action, reason, article ?? undefined);
      };
      if (action === 'retry') {
        if (!['failed', 'retry', 'held', 'rejected'].includes(job.state) || article?.owned) throw new ConflictException('امکان تلاش مجدد وجود ندارد');
        await set('queued', 'بررسی مجدد با درخواست دبیر', { attempts: 0, dueAt: new Date() });
      } else if (action === 'delete') {
        if (article) await tx.article.delete({ where: { id: article.id } });
        await set('deleted', 'حذف و جلوگیری از بازنشر خودکار');
      } else if (action === 'edit' || action === 'own') {
        const draftId = article?.id ?? job.articleId ?? 'desk-' + job.id;
        const sourceIds = (article?.reportIds.length ? article.reportIds : job.reportIds).slice(0, 12);
        const content = { headline: article?.headline ?? job.headline, lead: article?.lead ?? '', body: article?.body ?? '', citations: [] };
        await tx.draft.upsert({ where: { id: draftId }, create: { id: draftId, mode, userId: reviewer, content, sourceIds,
          versions: { create: { content: { ...content, sourceIds } } } }, update: {} });
        if (article) await tx.article.update({ where: { id: article.id }, data: { owned: true } });
        await set('owned', 'در اختیار دبیر', { articleId: draftId });
        return { draftId };
      } else {
        if (!article) throw new ConflictException('برای انتشار ابتدا خبر را بنویسید');
        if (action === 'promote') {
          await tx.article.update({ where: { id: article.id }, data: { promoted: !article.promoted } });
          await tx.editorialJob.update({ where: { id }, data: { updatedAt: new Date() } });
          await record(tx, job, action);
        } else {
          const visible = action === 'publish';
          await tx.article.update({ where: { id: article.id }, data: { visible, owned: true } });
          await set(visible ? 'owned' : 'withdrawn', visible ? 'انتشار دستی' : 'توقف انتشار به درخواست دبیر');
        }
      }
      return {};
    });
  }
}
