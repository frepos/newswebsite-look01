import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Put, Query, StreamableFile } from '@nestjs/common';
import { ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import type { DraftText } from '../../../../packages/shared/src';
import { Database, mode, reviewer } from './database';

const categories = [{ id: 'iran', title: 'اقتصاد ایران' }, { id: 'world', title: 'اقتصاد جهان' }];
const categoryIds = categories.map(item => item.id);
// The first entry is the default. Earlier stored values that are no longer listed fall back to it.
const looks = ['look-01', 'look-00'];
const fields = { id: true, category: true, headline: true, lead: true, alt: true, caption: true, publishedAt: true, imageUrl: true, sources: true } as const;
// Editorial citation markers such as [1] are not shown to readers.
const clean = (text: string) => text.replace(/[ \t]*\[[\d۰-۹٠-٩ ,،–-]+\]/g, '').trim();

class PublishBody { @ApiProperty({ enum: categoryIds }) @IsIn(categoryIds) category!: string; }
class LookBody { @ApiProperty({ enum: looks }) @IsIn(looks) look!: string; }

@ApiTags('Site')
@Controller('site')
export class SiteController {
  constructor(private readonly db: Database) {}

  @Get() async site() {
    const setting = await this.db.siteSetting.findUnique({ where: { id: 'site' } });
    return { look: setting && looks.includes(setting.look) ? setting.look : looks[0], looks, categories };
  }

  @Put('look') async look(@Body() { look }: LookBody) {
    await this.db.siteSetting.upsert({ where: { id: 'site' }, create: { id: 'site', look }, update: { look } });
    return { look };
  }

  @Get('articles') async articles(@Query('category') category?: string) {
    const rows = await this.db.article.findMany({
      where: { mode, category: typeof category === 'string' ? category : { in: categoryIds } },
      orderBy: { publishedAt: 'desc' }, take: 40, select: fields,
    });
    const pictured = new Set((await this.db.article.findMany({
      where: { id: { in: rows.map(row => row.id) }, image: { not: null } }, select: { id: true },
    })).map(row => row.id));
    return rows.map(row => ({ ...row, hasImage: !!row.imageUrl || pictured.has(row.id) }));
  }

  @Get('articles/:id') async article(@Param('id') id: string) {
    // The address carries only the last 8 characters of the id; a full id also matches.
    const row = id.length >= 8 ? await this.db.article.findFirst({ where: { id: { endsWith: id }, mode }, select: { ...fields, body: true, updatedAt: true } }) : null;
    if (!row) throw new NotFoundException('خبر پیدا نشد');
    const hasImage = !!row.imageUrl || await this.db.article.count({ where: { id: row.id, image: { not: null } } }) > 0;
    return { ...row, hasImage };
  }

  @Get('articles/:id/image') async image(@Param('id') id: string) {
    const row = await this.db.article.findFirst({ where: { id, mode }, select: { image: true } });
    if (!row?.image) throw new NotFoundException('تصویر پیدا نشد');
    return new StreamableFile(Buffer.from(row.image), { type: 'image/png' });
  }

  @Get('publication/:id') async publication(@Param('id') id: string) {
    const row = await this.db.article.findFirst({ where: { id, mode }, select: { category: true, updatedAt: true } });
    return { published: row };
  }

  @Put('publication/:id') async publish(@Param('id') id: string, @Body() { category }: PublishBody) {
    const draft = await this.db.draft.findFirst({ where: { id, mode, userId: reviewer }, include: { image: true } });
    if (!draft) throw new NotFoundException('پیش‌نویس پیدا نشد');
    const content = draft.content as unknown as DraftText;
    const data = {
      category, headline: clean(content.headline), lead: clean(content.lead), body: clean(content.body),
      image: draft.image?.png ?? null, alt: draft.image?.alt ?? '', caption: draft.image?.caption ?? '',
    };
    if (!data.headline || !data.body) throw new BadRequestException('تیتر و متن خبر را وارد کنید.');
    await this.db.article.upsert({ where: { id }, create: { id, mode, ...data }, update: data });
    return this.publication(id);
  }

  @Delete('publication/:id') async unpublish(@Param('id') id: string) {
    await this.db.article.deleteMany({ where: { id, mode } });
    return { published: null };
  }
}
