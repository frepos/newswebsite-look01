import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { IsBoolean, IsDateString, IsIn } from 'class-validator';
import { mode } from './database';
import { AIProvider } from './ai-provider';
import { controlId, EditorialStore, laneStatus } from './editorial-store';
import { day, lanes, tier } from './editorial-policy';
import { directWire, googleVia } from './source-provenance';
import { automaticEnabled } from './presentation-settings';
import { AutoPublisher } from './autopublish';
import { publisherHealth, recentFailures } from './desk-monitoring';

class PauseBody {
  @IsBoolean() paused!: boolean;
}
class DecisionBody {
  @IsIn(['edit', 'own', 'withdraw', 'publish', 'delete', 'retry', 'promote']) action!: string;
  @IsDateString() updatedAt!: string;
}

@Controller('news/desk')
export class DeskController {
  constructor(private readonly store: EditorialStore, private readonly ai: AIProvider, private readonly publisher: AutoPublisher) {}

  @Get()
  async desk(@Query('category') category?: string, @Query('state') state?: string, @Query('cursor') cursor?: string,
    @Query('captureHours') captureHours?: string) {
    const db = this.store.db;
    const now = Date.now();
    const since = new Date(now - day);
    const scope = { mode, category: category === 'iran' || category === 'world' ? category : undefined };
    const visible = { ...scope, visible: true };
    const filter = state === 'visible'
      ? { articleId: { in: (await db.article.findMany({ where: visible, select: { id: true } })).map(a => a.id) } }
      : { state: state || undefined };
    const [automatic, control, counts, rows, sections, incoming, events, visibleCount, captureCounts, archiveAssets, publishers, failures] = await Promise.all([
      automaticEnabled(db),
      db.editorialControl.findUnique({ where: { id: controlId } }),
      db.editorialJob.groupBy({ by: ['state'], where: scope, _count: true }),
      db.editorialJob.findMany({ where: { ...scope, ...filter },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take: 21, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) }),
      Promise.all(lanes.map(async lane => ({ ...await laneStatus(db, lane, now), running: this.publisher.isEvaluating(lane.category) }))),
      db.report.count({ where: { mode, ...(mode === 'live' ? directWire : {}), collections: { has: 'feed' },
        sections: { has: 'economy' }, observedAt: { gte: since } } }),
      db.editorialJob.count({ where: { mode, createdAt: { gte: since } } }),
      db.article.count({ where: visible }),
      db.sourceCapture.groupBy({ by: ['status'], where: { report: { mode, observedAt: { gte: since } } }, _count: true }),
      db.$queryRaw<{ count: bigint; bytes: bigint }[]>`SELECT COUNT(*) AS count, COALESCE(SUM(octet_length(data)), 0) AS bytes FROM "SourcePhoto"`,
      publisherHealth(db, now, captureHours === '1' ? 1 : 24),
      recentFailures(db, scope.category, now),
    ]);
    const page = rows.slice(0, 20);
    const [articles, reports] = await Promise.all([
      db.article.findMany({ where: { mode, id: { in: page.flatMap(j => j.articleId ?? []) } },
        select: { id: true, headline: true, format: true, visible: true, promoted: true, owned: true, auto: true, publishedAt: true } }),
      db.report.findMany({ where: { mode, id: { in: page.flatMap(j => j.reportIds) } },
        select: { id: true, sourceId: true, title: true, url: true, via: true, capture: { select: { status: true } }, source: { select: { name: true } } } }),
    ]);
    return { configured: this.ai.configured, automatic, control, sections, incoming, events, publishers, failures, nextEvaluationAt: this.publisher.nextEvaluationAt,
      captures: Object.fromEntries(captureCounts.map(row => [row.status, row._count])),
      archive: { photos: Number(archiveAssets[0]?.count ?? 0), photoBytes: Number(archiveAssets[0]?.bytes ?? 0) },
      counts: { ...Object.fromEntries(counts.map(c => [c.state, c._count])), visible: visibleCount },
      items: page.map(job => ({
        id: job.id, category: job.category, headline: job.headline, state: job.state, reason: job.reason, score: job.score,
        dueAt: job.dueAt, format: job.format, updatedAt: job.updatedAt, articleId: job.articleId,
        article: articles.find(a => a.id === job.articleId),
        reports: reports.filter(r => job.reportIds.includes(r.id)).map(r => ({ ...r, tier: r.via === googleVia ? googleVia : tier(r.sourceId) })),
      })), next: rows.length > 20 ? page.at(-1)?.id : null };
  }

  @Get(':id/history')
  history(@Param('id') jobId: string) {
    return this.store.db.editorialLog.findMany({ where: { mode, jobId, action: { not: 'call' } },
      orderBy: { createdAt: 'desc' }, take: 50 });
  }

  @Post('pause')
  pause(@Body() { paused }: PauseBody) {
    return this.store.locked(tx => tx.editorialControl.upsert({
      where: { id: controlId }, create: { id: controlId, paused }, update: { paused },
    }));
  }

  @Post(':id/action')
  change(@Param('id') id: string, @Body() body: DecisionBody) {
    return this.store.change(id, body.action, body.updatedAt);
  }
}
