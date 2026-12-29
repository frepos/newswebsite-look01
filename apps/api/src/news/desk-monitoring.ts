import { mode } from './database';
import { type Transaction } from './editorial-store';
import { day, minute } from './editorial-policy';
import { directWire } from './source-provenance';

const monitoredPublishers = ['irna', 'isna', 'tasnim'];

export async function publisherHealth(db: Transaction, now: number, hours: 1 | 24) {
  const since = new Date(now - hours * 60 * minute);
  return Promise.all(monitoredPublishers.map(async sourceId => {
    const publisher = { mode, sourceId, ...directWire };
    const [reports, latest] = await Promise.all([
      db.report.findMany({ where: { ...publisher, observedAt: { gte: since } },
        select: { capture: { select: { status: true } } } }),
      db.sourceCapture.findFirst({ where: { report: publisher, status: 'complete', capturedAt: { not: null } },
        orderBy: { capturedAt: 'desc' }, select: { capturedAt: true } }),
    ]);
    const counts = { complete: 0, pending: 0, incomplete: 0, failed: 0 };
    for (const { capture } of reports) {
      switch (capture?.status) {
        case 'complete': counts.complete++; break;
        case 'blocked':
        case 'failed': counts.failed++; break;
        case 'excerpt':
        case 'partial': counts.incomplete++; break;
        default: counts.pending++;
      }
    }
    return { sourceId, incoming: reports.length, ...counts,
      successRate: reports.length ? Math.round(counts.complete * 100 / reports.length) : null,
      lastCompleteAt: latest?.capturedAt ?? null };
  }));
}

export function failureKind(reason: string) {
  if (/عدد بدون پشتوانه/u.test(reason)) return 'figures';
  if (/بازبینی تحریریه/u.test(reason)) return 'review';
  if (/ارائه‌دهنده|زمان پاسخ|شبکه/u.test(reason)) return 'provider';
  if (/پاسخ|ساختار/u.test(reason)) return 'response';
  if (/شواهد|ارجاع|منبع|متن کافی/u.test(reason)) return 'evidence';
  if (/خطای پردازش/u.test(reason)) return 'internal';
  return 'other';
}

export async function recentFailures(db: Transaction, category: string | undefined, now: number) {
  const where = { mode, category, action: 'failed', createdAt: { gte: new Date(now - day) } };
  const [reasons, recent] = await Promise.all([
    db.editorialLog.groupBy({ by: ['detail'], where, _count: true }),
    db.editorialLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: 8,
      select: { id: true, detail: true, createdAt: true } }),
  ]);
  const counts: Record<string, number> = {};
  for (const reason of reasons) {
    const kind = failureKind(reason.detail);
    counts[kind] = (counts[kind] ?? 0) + reason._count;
  }
  return { counts, recent };
}
