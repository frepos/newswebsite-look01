import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Put, Query, StreamableFile } from '@nestjs/common';
import { ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { EditorialStore, record } from './editorial-store';
import { defaultPresentation, siteLayouts, type DraftText } from '../../../../packages/shared/src';
import { Database, mode, reviewer } from './database';
import { googleVia } from './source-provenance';
import { inheritedImage } from './presentation-image';
import { presentationId, readPresentation } from './presentation-settings';
import { isPublisherLogo } from './public-media';

const categories = [{ id: 'iran', title: 'اقتصاد ایران' }, { id: 'world', title: 'اقتصاد جهان' }];
const categoryIds = categories.map(item => item.id);
const fields = { format: true, revisedAt: true, updatedAt: true, id: true, category: true, headline: true, lead: true, alt: true, caption: true, publishedAt: true, imageUrl: true, sources: true } as const;
// Editorial citation markers such as [1] are not shown to readers.
const clean = (text: string) => text.replace(/[ \t]*\[[\d۰-۹٠-٩ ,،–-]+\]/g, '').trim();
const articleImage = (imageUrl: string | null, hasStoredImage: boolean) => {
  const usableUrl = isPublisherLogo(imageUrl) ? null : imageUrl;
  return { imageUrl: usableUrl, hasImage: !!usableUrl || hasStoredImage, hasStoredImage };
};

class PublishBody { @ApiProperty({ enum: categoryIds }) @IsIn(categoryIds) category!: string; }
class SkinBody { @ApiProperty({ enum: siteLayouts }) @IsIn(siteLayouts) skin!: typeof siteLayouts[number]; }

@ApiTags('Site')
@Controller('site')
export class SiteController {
  constructor(private readonly db: Database, private readonly desk: EditorialStore) {}

  @Get() async site() {
    const { skin, font } = await readPresentation(this.db);
    return { skin, font, skins: siteLayouts, categories };
  }

  @Put('skin') async skin(@Body() { skin }: SkinBody) {
    await this.desk.locked(tx => tx.siteSetting.upsert({
      where: { id: presentationId }, create: { id: presentationId, ...defaultPresentation, skin }, update: { skin },
    }));
    return { skin };
  }

  @Get('articles') async articles(@Query('category') category?: string) {
    return this.list(category, undefined, 40);
  }

  @Get('feed') async feed(@Query('category') category?: string, @Query('cursor') cursor?: string) {
    const rows = await this.list(category, cursor, 21);
    return { items: rows.slice(0, 20), next: rows.length > 20 ? rows[19].id : null };
  }

  private async list(category: string | undefined, cursor: string | undefined, take: number) {
    const rows = await this.db.article.findMany({
      where: { mode, visible: true, category: typeof category === 'string' ? category : { in: categoryIds } },
      orderBy: [{ promoted: 'desc' }, { publishedAt: 'desc' }, { id: 'desc' }], take, select: fields,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const pictured = new Set((await this.db.article.findMany({
      where: { id: { in: rows.map(row => row.id) }, image: { not: null } }, select: { id: true },
    })).map(row => row.id));
    return rows.map(row => ({ ...row, ...articleImage(row.imageUrl, pictured.has(row.id)) }));
  }

  @Get('articles/:id') async article(@Param('id') id: string) {
    // The address carries only the last 8 characters of the id; a full id also matches.
    const row = id.length >= 8 ? await this.db.article.findFirst({ where: { id: { endsWith: id }, mode, visible: true }, select: { ...fields, body: true, updatedAt: true } }) : null;
    if (!row) throw new NotFoundException('خبر پیدا نشد');
    const hasStoredImage = await this.db.article.count({ where: { id: row.id, image: { not: null } } }) > 0;
    return { ...row, ...articleImage(row.imageUrl, hasStoredImage) };
  }

  @Get('articles/:id/image') async image(@Param('id') id: string) {
    const row = await this.db.article.findFirst({ where: { id, mode, visible: true }, select: { image: true } });
    if (!row?.image) throw new NotFoundException('تصویر پیدا نشد');
    return new StreamableFile(Buffer.from(row.image), { type: 'image/png' });
  }

  @Get('publication/:id') async publication(@Param('id') id: string) {
    const row = await this.db.article.findFirst({ where: { id, mode, visible: true }, select: { category: true, updatedAt: true } });
    return { published: row };
  }

  @Put('publication/:id') async publish(@Param('id') id: string, @Body() { category }: PublishBody) {
    await this.desk.locked(async tx => {
      const draft = await tx.draft.findFirst({ where: { id, mode, userId: reviewer }, include: { image: true } });
      if (!draft) throw new NotFoundException('پیش‌نویس پیدا نشد');
      const content = draft.content as unknown as DraftText;
      const data = {
        category, headline: clean(content.headline), lead: clean(content.lead), body: clean(content.body),
        image: draft.image?.png ?? null, alt: draft.image?.alt ?? '', caption: draft.image?.caption ?? '',
      };
      if (!data.headline || !data.body) throw new BadRequestException('تیتر و متن خبر را وارد کنید.');
      const previous = await tx.article.findFirst({ where: { id, mode } });
      const job = await tx.editorialJob.findUnique({ where: { articleId: id } });
      const reports = (await tx.report.findMany({ where: { id: { in: draft.sourceIds }, mode, via: { not: googleVia } },
        include: { source: true } })).filter(report => new URL(report.url).hostname !== 'news.google.com');
      const sources = reports.map(r => ({ name: r.source.name, url: r.url }));
      const reportsById = new Map(reports.map(report => [report.id, report]));
      const citedIds = content.citations?.length ? content.citations.map(index => draft.sourceIds[index - 1]) : draft.sourceIds;
      const cited = citedIds.flatMap(reportId => {
        const report = reportsById.get(reportId);
        return report ? [report] : [];
      });
      const revised = previous && (data.headline !== previous.headline || data.body !== previous.body || data.lead !== previous.lead);
      const { sourceImage } = await readPresentation(tx);
      const archive = sourceImage && !data.image ? await tx.sourceCapture.findFirst({
        where: { reportId: { in: cited.map(report => report.id) }, photoHash: { not: null } },
        select: { photo: { select: { data: true } }, metadata: true }, orderBy: { reportId: 'asc' },
      }) : null;
      const metadata = archive?.metadata as { caption?: string; alt?: string } | null;
      if (archive?.photo) {
        data.image = archive.photo.data;
        data.alt = metadata?.alt ?? '';
        data.caption = metadata?.caption ?? '';
      }
      const changes = { ...data, visible: true, owned: true, reportIds: reports.map(report => report.id), sources,
        imageUrl: (sourceImage ? inheritedImage(cited) : null) ?? previous?.imageUrl ?? null };
      const saved = await tx.article.upsert({ where: { id }, create: { id, mode, ...changes },
        update: { ...changes, revisedAt: revised ? new Date() : undefined } });
      const entry = { category, headline: data.headline, state: 'owned', reason: 'انتشار دستی', lease: null,
        reportIds: [...new Set([...(job?.reportIds ?? []), ...draft.sourceIds])] };
      const current = await tx.editorialJob.upsert({ where: { articleId: id }, update: entry,
        create: { ...entry, id: 'article-' + id, articleId: id, mode, score: 0, format: 'article', fingerprint: 'manual', dueAt: new Date() } });
      await record(tx, current, 'manual', entry.reason, previous ?? saved);
    });
    return this.publication(id);
  }

  @Delete('publication/:id') async unpublish(@Param('id') id: string) {
    await this.desk.locked(async tx => {
      const job = await tx.editorialJob.findFirst({ where: { articleId: id, mode } });
      await tx.article.updateMany({ where: { id, mode }, data: { visible: false, owned: true } });
      if (job && job.state !== 'deleted') {
        await tx.editorialJob.update({ where: { id: job.id }, data: { state: 'withdrawn', reason: 'توقف انتشار به درخواست دبیر', lease: null } });
        await record(tx, job, 'withdraw');
      }
    });
    return { published: null };
  }
}
