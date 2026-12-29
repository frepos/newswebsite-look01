import { BadGatewayException, BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { DraftText, Report, WritingMode, ImageOptions } from '../../../../packages/shared/src';
import { article } from './public-media';
import { AIProvider } from './ai-provider';
import { aiOperation } from './ai-usage';
import { prepareEvidence } from './editorial-evidence';
import { DraftImages, imageJob } from './draft-images';
import { Database, mode, reviewer } from './database';
import { NewsService } from './news.service';
import { googleVia } from './source-provenance';
import { readPresentation } from './presentation-settings';
import { draftPrompt } from './prompt-library';

export { writingRules } from './prompt-library';

function publisher(report: Report) {
  if (report.source.kind === 'MANUAL') return new URL(report.url).hostname.replace(/^www\./, '');
  return report.source.name;
}

export function attributedText(input: DraftText, names: string[]) {
  const unique = [...new Set(names)];
  const credit = unique.length < 2 ? unique[0] : unique.slice(0, -1).join('، ') + ' و ' + unique.at(-1);
  const clean = (text: string) => text
    .replace(/\n\s*(?:منابع|منبع|ارجاعات|Sources?)\s*[:：][\s\S]*$/i, '')
    .replace(/[ \t]*\[[\d۰-۹٠-٩ ,،–-]+\]/g, '').trim()
    .replace(/^(?:به نقل از|به گزارش|بنا بر گزارش)\s+[^،:\n]{1,160}[،:]\s*/u, '');
  const lead = clean(input.lead.replace('به نقل از ' + credit + '،', ''));
  return { ...input, headline: clean(input.headline), lead: lead ? 'به نقل از ' + credit + '، ' + lead : '',
    body: clean(input.body), citations: names.map((_, i) => i + 1) };
}

function draftContent(value: unknown, sources: number): DraftText {
  const input = value as Partial<DraftText>;
  if (!input || typeof input.headline !== 'string' || typeof input.lead !== 'string' || typeof input.body !== 'string') {
    throw new BadGatewayException('پاسخ ارائه‌دهنده ساختار مورد انتظار را ندارد');
  }
  const citations = Array.isArray(input.citations) ? input.citations : [];
  return {
    writingMode: input.writingMode ?? 'standard',
    headline: input.headline.trim().slice(0, 400), lead: input.lead.trim().slice(0, 4_000), body: input.body.trim().slice(0, 50_000),
    citations: [...new Set(citations.filter(id => Number.isInteger(id) && id >= 1 && id <= sources))],
  };
}

@Injectable()
export class NewsAI {
  constructor(private readonly db: Database, private readonly news: NewsService,
    private readonly provider: AIProvider, private readonly images: DraftImages) {}

  get configured() { return this.provider.configured; }

  async translate(id: string) {
    const report = await this.news.requireReport(id);
    if (report.language === 'fa') return { translation: report.title };
    if (report.translation) return { translation: report.translation };
    const target = { kind: 'report', id } as const;
    const operation = aiOperation('translation', target);
    const { translationModel } = await readPresentation(this.db);
    const translation = (await this.provider.complete(
      { id: 'translation' },
      { headline: report.title }, operation, undefined, translationModel,
    )).slice(0, 500);
    const saved = await this.db.report.updateMany({ where: { id, title: report.title, translation: report.translation }, data: { translation } });
    if (saved.count) await this.provider.recordWork(operation, 'translation', target);
    return { translation };
  }

  async list() {
    const rows = await this.db.draft.findMany({ where: { mode, userId: reviewer }, orderBy: { updatedAt: 'desc' }, take: 100 });
    return Promise.all(rows.map(row => this.get(row.id)));
  }

  async archive(q = '', cursor?: string) {
    const rows = await this.db.draft.findMany({
      where: { mode, userId: reviewer, ...(q.trim() ? {
        OR: ['headline', 'lead', 'body'].map(key => ({ content: { path: [key], string_contains: q.trim() } })),
      } : {}) },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take: 21,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: { image: { select: { revision: true } } },
    });
    const page = rows.slice(0, 20);
    const reports = new Map((await this.news.reports(page.flatMap(row => row.sourceIds))).map(r => [r.id, r]));
    const items = page.map(row => ({
      id: row.id, ...(row.content as unknown as DraftText), updatedAt: row.updatedAt.toISOString(),
      revision: row.image?.revision ?? null,
      sources: row.sourceIds.flatMap(id => reports.has(id) ? [{ ...reports.get(id)!, text: '' }] : []),
    }));
    return { items, next: rows.length > 20 ? items.at(-1)!.id : null };
  }

  async remove(id: string) {
    const result = await this.db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(41260727)`;
      const deleted = await tx.draft.deleteMany({ where: { id, mode, userId: reviewer } });
      if (deleted.count) {
        await tx.article.deleteMany({ where: { id, mode } });
        await tx.editorialJob.updateMany({ where: { articleId: id, mode }, data: { state: 'deleted', reason: 'حذف توسط دبیر', lease: null } });
      }
      return deleted;
    });
    if (!result.count) throw new NotFoundException('خبر پیدا نشد');
    return { id };
  }

  async get(id: string) {
    const row = await this.db.draft.findFirst({ where: { id, mode, userId: reviewer }, include: { versions: { orderBy: { createdAt: 'desc' } } } });
    if (!row) throw new NotFoundException('پیش‌نویس پیدا نشد');
    return { id: row.id, ...(row.content as unknown as DraftText), sources: await this.news.reports(row.sourceIds),
      updatedAt: row.updatedAt.toISOString(), versions: row.versions.map(version => ({ ...version, createdAt: version.createdAt.toISOString() })) };
  }

  async generate(input: ImageOptions & { writingMode?: WritingMode; excerpts?: { id: string; text: string }[]; sourceIds: string[]; tone: string; length: string; instructions?: string; draftId?: string; generateImage?: boolean }) {
    const { writingModel } = await readPresentation(this.db);
    const previous = input.draftId ? await this.get(input.draftId) : null;
    const deduped = [...new Set(input.sourceIds)];
    const reports = await this.news.reports(deduped);
    if (!reports.length || reports.length !== deduped.length) throw new BadRequestException('منابع انتخاب شده در دسترس نیستند');
    if (reports.some(report => report.via === googleVia || new URL(report.url).hostname === 'news.google.com')) {
      throw new BadRequestException('برای نگارش از گزارش‌های تکمیلی، پیوند مستقیم رسانه را وارد کنید.');
    }
    const writingMode = input.writingMode ?? 'standard';
    const signal = AbortSignal.timeout(7000);
    const material = await Promise.all(reports.map(async report => {
      const pasted = input.excerpts?.find(entry => entry.id === report.id)?.text.trim();
      if (!pasted && report.access !== 'HEADLINE') return report;
      const summary = pasted || (report.demo ? '' : (await article(report.url, report.title, signal)).excerpt);
      return { ...report, text: pasted ?? '', summary };
    }));
    const missing = material.filter(report => !report.text.trim() && !report.summary.trim());
    if (missing.length === reports.length || (writingMode === 'attributed' && missing.length)) {
      throw new BadRequestException('متن در دسترس نیست. متن منبع را وارد کنید یا منبع دیگری انتخاب کنید. ' + missing.map(publisher).join('، '));
    }
    const sourceInput = (report: Report, index: number) => ({
      index: index + 1, publisher: publisher(report), date: report.publishedAt, url: report.url,
      headline: report.title, summary: report.summary, text: report.text,
    });
    const operation = aiOperation('draft', previous ? { kind: 'draft', id: previous.id } : undefined);
    const evidence = await prepareEvidence(material.map(sourceInput), this.provider, operation, writingModel);
    const response = await this.provider.complete(
      draftPrompt(writingMode),
      { writingMode, tone: input.tone, length: input.length, editorInstructions: input.instructions, reports: evidence },
      operation, undefined, writingModel,
    );
    let parsed: unknown;
    try { parsed = JSON.parse(response.replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/gi, '')); }
    catch { throw new BadGatewayException('پاسخ ارائه‌دهنده به صورت متن ساختاریافته دریافت نشد'); }
    const raw = { ...draftContent(parsed, reports.length), writingMode };
    const content = writingMode === 'attributed' ? attributedText(raw, reports.map(publisher)) : raw;
    if (writingMode === 'attributed' && (!content.lead || content.lead.length > 4000)) {
      throw new BadGatewayException('لید معتبری دریافت نشد. دوباره تلاش کنید.');
    }
    if (!content.headline || !content.body || !content.citations.length) {
      throw new BadGatewayException('پاسخ ارائه‌دهنده متن یا ارجاع معتبر ندارد');
    }
    const job = input.generateImage ? imageJob() : undefined;
    const row = previous
      ? await this.db.draft.update({ where: { id: previous.id }, data: {
        image: job && { upsert: { create: job, update: job } },
        sourceIds: deduped, content: { ...content }, versions: { create: { content: { ...content, sourceIds: deduped } } },
      } })
      : await this.db.draft.create({ data: { mode, userId: reviewer, sourceIds: deduped, content: { ...content },
        image: job && { create: job }, versions: { create: { content: { ...content, sourceIds: deduped } } } } });
    await this.provider.recordWork(operation, 'draft', { kind: 'draft', id: row.id });
    if (job) this.images.launch(row.id, job, content, deduped, input);
    return this.get(row.id);
  }

  async save(id: string | undefined, input: DraftText & { sourceIds?: string[]; image?: { revision: string; caption: string; alt: string } }) {
    const draft = id ? await this.get(id) : null;
    const sourceIds = [...new Set(input.sourceIds ?? draft?.sources.map(r => r.id) ?? [])];
    if ((await this.news.reports(sourceIds)).length !== sourceIds.length) throw new BadRequestException('منبع در دسترس نیست');
    const data = draftContent({ ...input, writingMode: input.writingMode ?? draft?.writingMode }, sourceIds.length);
    if (!data.headline || !data.body) throw new BadRequestException('تیتر و متن خبر را وارد کنید.');
    const versions = { create: { content: { ...data, sourceIds } } };
    const savedId = await this.db.$transaction(async tx => {
      const row = id
        ? await tx.draft.update({ where: { id }, data: { content: { ...data }, sourceIds, versions } })
        : await tx.draft.create({ data: { mode, userId: reviewer, content: { ...data }, sourceIds, versions } });
      const image = input.image;
      if (image) {
        const result = await tx.draftImage.updateMany({
          where: { draftId: row.id, revision: image.revision }, data: { caption: image.caption, alt: image.alt },
        });
        if (!result.count) throw new ConflictException('تصویر تغییر کرده است. تصویر جدید را بررسی کنید.');
      }
      return row.id;
    });
    return this.get(savedId);
  }
}
