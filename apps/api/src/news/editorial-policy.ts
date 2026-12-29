import { createHash } from 'node:crypto';
import type { Report, Source } from '@prisma/client';
import { canonicalUrl, normalize, similarity } from './content';
import type { Presentation } from '../../../../packages/shared/src';

export type Candidate = Report & { source: Source; capture?: { status: string; fingerprint: string | null } | null };
export const minute = 60_000;
export const day = 1440 * minute;
function limit(name: string, fallback: number) {
  const value = process.env['DESK_' + name]?.trim();
  return value && /^\d{1,6}$/.test(value) ? Number(value) : fallback;
}
export const lanes = ['iran', 'world'].map(category => {
  const iran = category === 'iran';
  const setting = (key: string, fallback: number) => limit(category.toUpperCase() + '_' + key, fallback);
  return { category, daily: setting('DAILY', iran ? 80 : 50), hourly: setting('HOURLY', iran ? 8 : 5),
    calls: setting('CALLS', iran ? 160 : 100), delay: setting('DELAY', iran ? 10 : 5) };
});
export type Lane = typeof lanes[number];
export const thresholds = { urgent: limit('URGENT', 85), high: limit('HIGH', 70), normal: limit('NORMAL', 50), low: limit('LOW', 30) };
const trusted = new Set((process.env.DESK_TIER_A ?? 'irna,isna,reuters,ap,bloomberg,ft,wsj,bbc').split(',').map(id => id.trim()));
const secondary = new Set((process.env.DESK_TIER_B ?? 'tasnim,ecoiran,economist,cnbc,cnn,forbes,nikkei,asharq,foxbusiness').split(',').map(id => id.trim()));
export function tier(id: string) {
  return trusted.has(id) ? 'A' : secondary.has(id) ? 'B' : 'C';
}
const macro = /بانک مرکزی|تورم|نرخ بهره|تولید ناخالص|تحریم|تنگه هرمز|بودجه|قیمت نفت|نرخ ارز|نرخ دلار|أوبك|التضخم|البنك المركزي|\b(?:central bank|interest rates?|inflation|gdp|tariffs?|sanctions?|hormuz|oil prices?|opec|federal reserve)\b/i;
const economy = /اقتصاد|ارز|دلار|طلا|سکه|بانک|وام|تجارت|واردات|صادرات|بورس|قیمت|بازار|صنعت|اشتغال|کارگر|بازنشست|حقوق|دستمزد|مالیات|مسکن|اجاره|سهام|نفت|گاز|بنزین|برق|انرژی|تولید|خودرو|سرمایه|بیمه|تورم|صنایع|یارانه|گمرک|کالا|حمل و نقل|النفط|الأسواق|الاقتصاد|التجارة|\b(?:econom\w*|financ\w*|banks?|oil|gas|crude|gold|commodit\w*|currenc\w*|rial|dollar|invest\w*|markets?|stocks?|bonds?|shares?|trading|trade|prices?|rates?|revenue|earnings|profits?|manufactur\w*|industr\w*|jobs?|employment|unemployment|housing|tax\w*|budget|imports?|exports?|crypto\w*|bitcoin|energy|electricity|shipping|business|merger|debt|mortgages?|wages?)\b/i;
const domestic = /ایران|هرمز|تهران|إيران|\b(?:iran|iranian|tehran|hormuz)\b/i;
const breaking = /فوری|تعطیلی سراسری|بسته شدن تنگه|اعلام وضعیت اضطراری|\b(?:breaking|emergency|halts?|shuts?|closes?|closure|suspends?)\b/i;
const wired = /\b(reuters|associated press|bloomberg|afp)\b|رویترز|بلومبرگ|آسوشیتدپرس/i;

export function evidenceKey(items: Candidate[]) {
  return createHash('sha256').update(JSON.stringify(items.map(r => [r.id, r.title, r.summary, r.text, r.url, r.via, r.editorBreaking, r.sourceBreaking, r.capture?.status, r.capture?.fingerprint, tier(r.sourceId)]))).digest('hex');
}

type ReportText = { title: string; summary: string; text: string };

export function hasLead(report: ReportText) {
  const headline = normalize(report.title);
  return [report.summary, report.text].some(value => normalize(value).replace(headline, '').trim().length >= 40);
}

export function hasReporting(report: ReportText) {
  const headline = normalize(report.title);
  const paragraphs = [...new Set(report.text.split(/\n+/).map(normalize))].filter(p => p !== headline && p.length >= 40);
  return paragraphs.length >= 2 && paragraphs.join(' ').length >= 120;
}

export function hasVerifiedReporting(report: Candidate) {
  return report.capture?.status === 'complete' && hasLead(report) && !!report.text.trim();
}

// One vote per origin. Reprints, explicit forwards and linked reports are dependent.
export function independent(items: Candidate[]) {
  const choices: Candidate[] = [];
  const origins = new Set<string>();
  for (const item of items) {
    const credit = (item.title + ' ' + item.summary).match(wired)?.[0].toLowerCase();
    const wireNames: Record<string, string> = { 'associated press': 'ap', 'آسوشیتدپرس': 'ap', 'رویترز': 'reuters', 'بلومبرگ': 'bloomberg' };
    const origin = credit ? wireNames[credit] ?? credit : item.sourceId;
    const links = [item.url, item.forwardUrl, ...item.attributedUrls].filter((url): url is string => !!url).map(canonicalUrl);
    if (origins.has(origin) || choices.some(other =>
      other.sourceId === item.sourceId || normalize(other.title) === normalize(item.title) ||
      [other.url, other.forwardUrl, ...other.attributedUrls].some(link => link && links.includes(canonicalUrl(link))) ||
      similarity(item.title + ' ' + item.summary, other.title + ' ' + other.summary).score >= .85)) continue;
    origins.add(origin);
    choices.push(item);
    if (choices.length === 3) break;
  }
  return choices;
}

export const isEconomic = (text: string) => macro.test(text) || economy.test(text);

export function evaluate(items: Candidate[], lane: Lane, now: number, preference: Presentation['articleFormat'] = 'evidence') {
  const material = independent(items);
  const text = items.map(r => r.title + ' ' + r.summary + ' ' + r.text.slice(0, 400)).join(' ');
  const relevant = isEconomic(text);
  const urgent = items.some(r => r.editorBreaking ?? (r.sourceBreaking || breaking.test(r.title)));
  const age = Math.max(0, now - items[0].sortAt.getTime());
  const credibility = Math.max(...material.map(r => ({ A: 15, B: 10, C: 0 })[tier(r.sourceId)]));
  const score = (macro.test(text) ? 30 : relevant ? 22 : 0) + (lane.category === 'iran' || domestic.test(text) ? 20 : 10)
    + Math.max(0, 15 - Math.floor(age / (90 * minute))) + credibility + (material.length > 1 ? 10 : 0) + (urgent ? 10 : 0);
  const substantial = material.some(hasVerifiedReporting);
  const fullArticle = preference === 'standard' || preference === 'detailed';
  const format = preference === 'quick' || (!fullArticle && !substantial && urgent) ? 'flash' : 'article';
  const priority = urgent || score >= thresholds.urgent;
  const dueAt = new Date(items.at(-1)!.sortAt.getTime() + (priority ? 0 : lane.delay * minute));
  const result = (state: string, reason: string) => ({ state, reason, score, format, dueAt });
  if (!relevant || score < thresholds.low) return result('rejected', 'ارتباط اقتصادی کافی ندارد');
  if (!items.some(r => normalize(r.title).split(' ').length >= 4)) return result('held', 'تیتر مبهم است');
  if (score < thresholds.normal) return result('held', 'اولویت پایین');
  if (!credibility && material.length < 2) return result('held', 'نیازمند تأیید مستقل');
  if ((format === 'article' && !substantial) ||
      (format === 'flash' && ((!substantial && (!urgent || material.every(report => report.capture?.status === 'pending'))) || score < thresholds.high || !material.some(hasLead) || (material.length < 2 && credibility < 15)))) {
    return result('held', 'در انتظار متن یا منبع مستقل');
  }
  return result('queued', priority ? 'فوری' : score >= thresholds.high ? 'اولویت بالا' : 'اولویت عادی');
}
