import { Injectable } from '@nestjs/common';
import type { Article } from '@prisma/client';
import { AIProvider } from './ai-provider';
import { aiOperation, type AiOperation } from './ai-usage';
import { parseEditorialJson, prepareEvidence } from './editorial-evidence';
import { createHash } from 'node:crypto';
import { normalize, publicUrl } from './content';
import { type Candidate, hasLead, tier } from './editorial-policy';
import { directReport } from './source-provenance';
import { inheritedImage } from './presentation-image';
import { defaultPresentation, type Presentation } from '../../../../packages/shared/src';
import { editorialPrompt } from './prompt-library';

export class InvalidCopy extends Error {
  override name = 'InvalidCopy';
}
export class CoverageRejected extends InvalidCopy {}
export type SourceInput = ReturnType<typeof sourceInput>;
function sourceInput(item: Candidate) {
  return { publisher: item.source.name, tier: tier(item.sourceId), title: item.title,
    summary: item.summary, text: item.text };
}
function numbers(text: string) {
  return text.normalize('NFKC').replace(/[۰-۹٠-٩]/g, d => String(d.charCodeAt(0) & 15))
    .replace(/(\d)[,٬](?=\d{3}(?:[^\d]|$))/g, '$1').replace(/٫/g, '.').match(/\d+(?:\.\d+)?/g) ?? [];
}
export function validateCopy(raw: string, reports: SourceInput[], format: string, score: number, high: number) {
  let copy;
  try { copy = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)); }
  catch { throw new InvalidCopy('ساختار پاسخ نامعتبر است'); }
  if (copy?.decision === 'hold' || copy?.decision === 'reject') {
    return { held: true as const, reject: copy.decision === 'reject' };
  }
  if (copy?.decision !== 'publish' || !Array.isArray(copy.support) || !copy.support.length ||
      ![copy.headline, copy.lead, copy.body].every(value => typeof value === 'string')) {
    throw new InvalidCopy('پاسخ فاقد شواهد یا متن معتبر است');
  }
  const indexes = new Set<number>();
  let supportsLead = false;
  let supportsReporting = false;
  for (const citation of copy.support) {
    const index = citation?.index;
    const source = reports[index - 1];
    const quote = citation?.quote;
    if (!Number.isInteger(index) || !source || typeof quote !== 'string' || normalize(quote).length < 8 ||
        ![source.title, source.summary, source.text].some(value => normalize(value).includes(normalize(quote)))) {
      throw new InvalidCopy('ارجاع با متن منبع سازگار نیست');
    }
    indexes.add(index - 1);
    const passage = normalize(quote);
    const inText = normalize(source.text).includes(passage);
    if (!normalize(source.title).includes(passage)) {
      supportsLead ||= hasLead(source) && (inText || normalize(source.summary).includes(passage));
      supportsReporting ||= !!source.text.trim() && inText;
    }
  }
  const cited = [...indexes].map(index => reports[index]);
  if (cited.length < 2 && cited[0].tier === 'C') throw new InvalidCopy('منبع مستقل دیگری لازم است');
  const headline: string = copy.headline.trim();
  const lead: string = copy.lead.trim();
  const body: string = copy.body.trim();
  const output = [headline, lead, body].join(' ');
  if (!headline || !body || headline.length > 400 || lead.length > 4000 || body.length > 49000 ||
      !/[آ-ی]/.test(headline) || !/[آ-ی]/.test(body) || /https?:\/\/|\[\d+\]/i.test(output)) {
    throw new InvalidCopy('متن یا تیتر برای انتشار مناسب نیست');
  }
  if (format === 'flash') {
    if (lead || body.length > 500 || body.split(/[.!؟?]\s+/).length > 2 || !supportsLead || score < high ||
        (cited.length < 2 && cited[0].tier !== 'A')) throw new InvalidCopy('شواهد خبر کوتاه ناکافی است');
  } else if (!lead || !supportsReporting ||
    (reports.some(source => source.text.length >= 1400) && new Set(body.split(/\n+/).map(normalize).filter(Boolean)).size < 2)) {
    throw new InvalidCopy('متن کافی برای گزارش وجود ندارد');
  }
  const paragraphs = body.split(/\n{2,}/).map(normalize).filter(Boolean);
  if (new Set(paragraphs).size < paragraphs.length) throw new InvalidCopy('پاراگراف تکراری در متن');
  const evidence = cited.flatMap(r => [r.title, r.summary, r.text]).join(' ');
  const allowed = new Set(numbers(evidence));
  const unsupported = [...new Set(numbers(output).filter(value => !allowed.has(value)))];
  if (unsupported.length) throw new InvalidCopy('عدد بدون پشتوانه در متن: ' + unsupported.join('، '));
  if (/^(?:به نقل از|به گزارش)/.test(body) || /^(?:به نقل از|به گزارش)/.test(lead)) throw new InvalidCopy('نیاز به اصلاح انتساب منبع');
  return { held: false as const, headline, lead, body, indexes: [...indexes] };
}

@Injectable()
export class EditorialWriter {
  constructor(private readonly ai: AIProvider) {}

  private coverage(raw: string, reports: SourceInput[], output: string) {
    const { coverage } = parseEditorialJson(raw) as { coverage?: unknown };
    if (!Array.isArray(coverage)) return 0;
    const checked = new Set<string>();
    for (const entry of coverage) {
      if (typeof entry?.quote !== 'string' || typeof entry?.passage !== 'string' || !Number.isInteger(entry?.index)) continue;
      const source = reports[entry.index - 1];
      const quote = normalize(entry.quote);
      const passage = normalize(entry.passage);
      if (quote.length >= 8 && passage.length >= 8 && normalize(source?.text ?? '').includes(quote) &&
          normalize(output).includes(passage)) checked.add(passage);
    }
    return checked.size;
  }

  private async review(reports: SourceInput[], article: string, operation: AiOperation,
    reserve: () => Promise<void>, model: string) {
    const raw = await this.ai.complete(
      { id: 'review' },
      { reports, article }, operation, reserve, model,
    );
    const result = parseEditorialJson(raw) as { pass?: boolean; issues?: string[] };
    if (typeof result.pass !== 'boolean' || !Array.isArray(result.issues) || result.issues.some(issue => typeof issue !== 'string')) {
      throw new InvalidCopy('پاسخ بازبینی معتبر نیست');
    }
    return { pass: result.pass && !result.issues.length, issues: result.issues };
  }

  async write(items: Candidate[], format: string, score: number, high: number, previous: Article | null, operation: AiOperation,
    reserve: () => Promise<void>, settings: Presentation = defaultPresentation) {
    const full = items.map(sourceInput);
    const reports = await prepareEvidence(full, this.ai, operation, settings.writingModel, reserve);
    const prior = previous && { headline: previous.headline, lead: previous.lead, body: previous.body };
    const instructions = editorialPrompt(format === 'flash', settings.articleFormat === 'detailed');
    const numericEvidence = full.map((source, index) => ({ index: index + 1,
      values: [...new Set(numbers([source.title, source.summary, source.text].join(' ')))] }));
    const payload = { format, reports, numericEvidence, previous: prior };
    let raw = await this.ai.complete(instructions, payload, operation, reserve, settings.writingModel);
    let reviewed = false;
    let corrected = false;
    let issues: string[] = [];
    let copy;
    try {
      copy = validateCopy(raw, full, format, score, high);
    } catch (error) {
      if (format === 'flash' || !(error instanceof InvalidCopy)) throw error;
      corrected = true;
      issues = [error.message];
      raw = await this.ai.complete(instructions, { ...payload, draft: raw, issues },
        aiOperation('desk-correction', operation.target), reserve, settings.writingModel);
      copy = validateCopy(raw, full, format, score, high);
    }
    if (copy.held) return copy;
    if (format !== 'flash') {
      const longest = Math.max(...full.map(source => source.text.length));
      const substantial = longest >= 2500 || reports.length > 1;
      const sample = createHash('sha256').update(items[0].eventId ?? items[0].id).digest().readUInt16BE() % 100;
      const sensitive = /بودجه|نرخ بهره|تحریم|بانک مرکزی|\bbudget\b|\binterest rate\b/i.test(
        full.map(item => item.title).join(' '),
      );
      const output = [copy.headline, copy.lead, copy.body].join('\n');
      const suspicious = longest >= 1400 && copy.body.length < longest * .25;
      if (corrected || substantial || sensitive || suspicious || sample < (settings.reviewSample ?? 10)) {
        reviewed = true;
        const review = aiOperation('desk-review', operation.target);
        const feedback = await this.review(reports, output, review, reserve, settings.writingModel);
        const coverage = this.coverage(raw, full, output);
        if (!feedback.pass || (substantial && coverage < 2)) {
          if (corrected) throw new CoverageRejected('بازبینی تحریریه: پوشش یا استناد خبر ناقص است');
          corrected = true;
          issues = feedback.issues;
          const correction = aiOperation('desk-correction', operation.target);
          raw = await this.ai.complete({ ...instructions, correction: true },
            { ...payload, draft: output, issues: feedback.issues }, correction, reserve, settings.writingModel);
          copy = validateCopy(raw, full, format, score, high);
          if (copy.held) return copy;
          const revised = [copy.headline, copy.lead, copy.body].join('\n');
          const verification = await this.review(reports, revised, review, reserve, settings.writingModel);
          if (!verification.pass || (substantial && this.coverage(raw, full, revised) < 2)) {
            throw new CoverageRejected('بازبینی تحریریه: پوشش یا استناد خبر ناقص است');
          }
        }
      }
    }
    const cited = copy.indexes.map(index => items[index]);
    const sources = cited.map(item => ({ name: item.source.name, url: publicUrl(item.url) }));
    if (cited.some(item => !directReport(item))) throw new InvalidCopy('پیوند منبع نامعتبر است');
    const credit = settings.openingCredit ? 'به نقل از ' + sources.map(s => s.name).join(' و ') + '، ' : '';
    const { support, coverage } = parseEditorialJson(raw) as { support: { index: number; quote: string }[]; coverage?: unknown };
    const sourceEvidence = support.map(({ index, quote }) => ({ reportId: items[index - 1].id,
      fingerprint: items[index - 1].capture?.fingerprint ?? null, quote }));
    const checklist = Array.isArray(coverage) ? coverage.flatMap(entry => {
      const source = Number.isInteger(entry?.index) ? items[entry.index - 1] : undefined;
      if (!source || typeof entry.quote !== 'string' || typeof entry.passage !== 'string' || !entry.quote.trim() || !entry.passage.trim() ||
          !normalize(source.text).includes(normalize(entry.quote)) ||
          !normalize(copy.headline + ' ' + copy.lead + ' ' + copy.body).includes(normalize(entry.passage))) return [];
      return [{ reportId: source.id, quote: entry.quote, passage: entry.passage }];
    }) : [];
    return { held: false as const, quality: { reviewed, corrected, issues, sourceEvidence, checklist,
      bodyLength: copy.body.length, sourceLength: full.reduce((sum, source) => sum + source.text.length, 0) }, data: {
      headline: copy.headline, lead: copy.lead ? credit + copy.lead : '', body: copy.lead ? copy.body : credit + copy.body,
      reportIds: cited.map(item => item.id), sources,
      imageUrl: (settings.sourceImage ? inheritedImage(cited) : null) ?? previous?.imageUrl ?? null,
    } };
  }
}
