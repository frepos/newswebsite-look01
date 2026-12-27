import { BadRequestException, Controller, Get, Header, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  AiActivity, AiOutcome, AiPricing, AiTarget, AiTask, AiUsageReport, AiUsageTotals, AiWorkKind,
} from '../../../../packages/shared/src';
import { Database, mode, reviewer } from './database';

const hour = 3_600_000;
const windows = { '24h': 24 * hour, '7d': 168 * hour, '30d': 720 * hour };
const pageSize = 25;
const dayName = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' });
const emptyDay: AiUsageTotals = {
  attempts: 0, succeeded: 0, failed: 0, pending: 0, interrupted: 0, missingTokenBreakdown: 0,
  inputTokens: 0, outputTokens: 0, totalTokens: 0, estimatedUsd: null, unpriced: 0, partial: 0,
};

function reportDays(since: Date, now: Date) {
  const start = Date.parse(dayName.format(since) + 'T00:00:00Z');
  const end = Date.parse(dayName.format(now) + 'T00:00:00Z');
  return Array.from({ length: (end - start) / (24 * hour) + 1 },
    (_, index) => new Date(start + index * 24 * hour).toISOString().slice(0, 10));
}

type Aggregate = AiUsageTotals & {
  task: AiTask | null;
  model: string | null;
  imageModel: string | null;
  day: string | null;
};

@Controller('news/ai-usage')
export class AiUsageController {
  constructor(private readonly db: Database) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async usage(@Query('window') window = '7d', @Query('cursor') cursor?: string): Promise<AiUsageReport> {
    if (window !== '24h' && window !== '7d' && window !== '30d') {
      throw new BadRequestException('بازهٔ گزارش نامعتبر است.');
    }
    if (cursor !== undefined && (typeof cursor !== 'string' || !/^[a-z0-9]{1,32}$/.test(cursor))) {
      throw new BadRequestException('شناسهٔ صفحه نامعتبر است.');
    }
    const now = new Date();
    const since = new Date(now.getTime() - windows[window]);
    const stale = new Date(now.getTime() - 10 * 60_000);

    return this.db.$transaction(async tx => {
      const timeRange = { gte: since, lte: now };
      const anchor = cursor ? await tx.newsAiAttempt.findFirst({
        where: { id: cursor, mode }, select: { id: true, startedAt: true },
      }) : null;
      if (cursor && !anchor) throw new BadRequestException('شناسهٔ صفحه نامعتبر است.');

      const [groups, work, rows] = await Promise.all([
        tx.$queryRaw<Aggregate[]>`
          WITH scoped AS (
            SELECT *, COALESCE("reportedModel", "requestedModel") AS model,
              to_char("startedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD') AS day,
              CASE WHEN outcome = 'pending' AND "startedAt" < ${stale} THEN 'interrupted' ELSE outcome END AS status
            FROM "NewsAiAttempt"
            WHERE mode = ${mode} AND "startedAt" >= ${since} AND "startedAt" <= ${now}
          )
          SELECT task, model, "imageModel", day,
            COUNT(*)::int AS attempts,
            (COUNT(*) FILTER (WHERE status = 'ok'))::int AS succeeded,
            (COUNT(*) FILTER (WHERE status IN ('http','timeout','transport','response')))::int AS failed,
            (COUNT(*) FILTER (WHERE status = 'pending'))::int AS pending,
            (COUNT(*) FILTER (WHERE status = 'interrupted'))::int AS interrupted,
            (COUNT(*) FILTER (WHERE "inputTokens" IS NULL OR "outputTokens" IS NULL))::int AS "missingTokenBreakdown",
            SUM("inputTokens")::float8 AS "inputTokens",
            SUM("outputTokens")::float8 AS "outputTokens",
            SUM("totalTokens")::float8 AS "totalTokens",
            SUM("estimatedUsd")::float8 AS "estimatedUsd",
            (COUNT(*) FILTER (WHERE pricing = 'unknown'))::int AS unpriced,
            (COUNT(*) FILTER (WHERE pricing = 'partial'))::int AS partial
          FROM scoped GROUP BY GROUPING SETS ((), (task), (model, "imageModel"), (day))
          ORDER BY attempts DESC, task, model, "imageModel", day
        `,
        tx.newsAiWork.groupBy({ by: ['kind'], where: { mode, completedAt: timeRange }, _count: true }),
        tx.newsAiAttempt.findMany({
          where: { mode, startedAt: timeRange, OR: anchor ? [
            { startedAt: { lt: anchor.startedAt } }, { startedAt: anchor.startedAt, id: { lt: anchor.id } },
          ] : undefined },
          orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
          take: pageSize + 1,
        }),
      ]);
      const page = rows.slice(0, pageSize);
      const completed = await tx.newsAiWork.findMany({
        where: { mode, operationId: { in: [...new Set(page.map(row => row.operationId))] } },
      });
      const byOperation = new Map(completed.map(item => [item.operationId, item]));
      const targets = page.map(row => byOperation.get(row.operationId) ?? row);
      const ids = (kind: AiTarget['kind']) => targets.flatMap(target =>
        target.targetKind === kind && target.targetId ? [target.targetId] : []);
      const [reports, drafts, articles] = await Promise.all([
        tx.report.findMany({ where: { mode, id: { in: ids('report') } }, select: { id: true } }),
        tx.draft.findMany({ where: { mode, userId: reviewer, id: { in: ids('draft') } }, select: { id: true } }),
        tx.article.findMany({ where: { mode, visible: true, id: { in: ids('article') } }, select: { id: true } }),
      ]);
      const allowed = new Set([
        ...reports.map(row => 'report:' + row.id),
        ...drafts.map(row => 'draft:' + row.id),
        ...articles.map(row => 'article:' + row.id),
      ]);
      const activity: AiActivity[] = page.map(row => {
        const { targetKind, targetId } = byOperation.get(row.operationId) ?? row;
        const target = targetId && allowed.has(targetKind + ':' + targetId)
          ? { kind: targetKind as AiTarget['kind'], id: targetId } : null;
        return {
          id: row.id, startedAt: row.startedAt.toISOString(), task: row.task as AiTask,
          outcome: row.outcome === 'pending' && row.startedAt < stale ? 'interrupted' : row.outcome as AiOutcome,
          protocol: row.protocol as AiActivity['protocol'], httpStatus: row.httpStatus,
          requestedModel: row.requestedModel, reportedModel: row.reportedModel, imageModel: row.imageModel,
          inputTokens: row.inputTokens, outputTokens: row.outputTokens, totalTokens: row.totalTokens,
          estimatedUsd: row.estimatedUsd?.toNumber() ?? null, pricing: row.pricing as AiPricing, target,
          work: (byOperation.get(row.operationId)?.kind as AiWorkKind | undefined) ?? null,
        };
      });

      const totalsOf = (row: Aggregate): AiUsageTotals => {
        const { attempts, succeeded, failed, pending, interrupted, missingTokenBreakdown, inputTokens,
          outputTokens, totalTokens, estimatedUsd, unpriced, partial } = row;
        return { attempts, succeeded, failed, pending, interrupted, missingTokenBreakdown, inputTokens,
          outputTokens, totalTokens, estimatedUsd, unpriced, partial };
      };

      const daily = new Map(groups.flatMap(row => row.day ? [[row.day, totalsOf(row)] as const] : []));
      return {
        totals: totalsOf(groups.find(row => !row.task && !row.model && !row.day)!),
        tasks: groups.flatMap(row => row.task ? [{ task: row.task, ...totalsOf(row) }] : []),
        models: groups.flatMap(row => row.model ? [{ model: row.model, imageModel: row.imageModel, ...totalsOf(row) }] : []),
        days: reportDays(since, now).map(day => ({ day, ...daily.get(day) ?? emptyDay })),
        work: work.map(row => ({ kind: row.kind as AiWorkKind, count: row._count })),
        activity, next: rows.length > pageSize ? page.at(-1)!.id : null,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
