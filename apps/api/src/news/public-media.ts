import { lookup } from 'node:dns';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { Agent, fetch } from 'undici';
import { load } from 'cheerio';
import { canonicalUrl, normalize, publicUrl } from './content';

export function isPublicAddress(address: string) {
  if (!isIP(address)) return false;
  const ip = ipaddr.process(address);
  return ip.range() === 'unicast' && (ip instanceof ipaddr.IPv4 || ip instanceof ipaddr.IPv6 && ip.match(ipaddr.IPv6.parse('2000::'), 3));
}

// Validate the address used by the socket, including on a fresh DNS resolution.
const dispatcher = new Agent({ connections: 3, connect: {
  lookup(host, options, callback) {
    lookup(host, { all: true, family: options.family }, (error, results) => {
      if (error || !results.length || results.some(r => !isPublicAddress(r.address))) {
        callback(error ?? new Error('Non-public address'), '', 0);
      } else if (options.all) callback(null, results);
      else callback(null, results[0].address, results[0].family);
    });
  },
} });

export function safeTarget(raw: string) {
  const url = new URL(publicUrl(raw));
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (url.port || raw.length > 4096 || (isIP(host) && !isPublicAddress(host))) throw new Error('Invalid target');
  return url;
}

export class PublisherAccessError extends Error {}

export function isPublisherLogo(raw: string | null) {
  const url = raw && URL.parse(raw);
  return !!url && ['www.isna.ir', 'isna.ir'].includes(url.hostname) &&
    /^\/resources\/theme\/[^/]+\/img\/logo\.[a-z]+$/i.test(url.pathname);
}

export const publisherBodySelectors = '[itemprop="articleBody"], [data-trackable="article-body"], .item-body, .news-text, .news-body';
export const mediaFetchLimits = { articleBytes: 2_000_000, imageBytes: 8_388_608, timeoutMs: 5500, redirects: 3 };

export async function publicMedia(raw: string, type: 'image' | 'article' | 'json' | 'rss', deadline: AbortSignal,
  acceptTarget?: (url: URL) => boolean) {
  const limit = type === 'image' ? mediaFetchLimits.imageBytes : mediaFetchLimits.articleBytes;
  const signal = AbortSignal.any([deadline, AbortSignal.timeout(mediaFetchLimits.timeoutMs)]);
  let target = safeTarget(raw);
  for (let hop = 0; hop <= mediaFetchLimits.redirects; hop++) {
    if (acceptTarget && !acceptTarget(target)) throw new Error('Unexpected publisher');
    const response = await fetch(target, { dispatcher, signal, redirect: 'manual', headers: { 'User-Agent': 'NewsroomPreview/1.0' } });
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      target = safeTarget(new URL(location, target).href);
      continue;
    }
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '';
    const blocked = /noimageindex|nosnippet|noai|noindex|max-snippet:\s*0/i.test(response.headers.get('x-robots-tag') ?? '');
    if (!response.ok || !response.body || blocked || Number(response.headers.get('content-length')) > limit
      || (type === 'image' && !/^image\/(jpeg|png|webp)$/.test(mime))
      || (type === 'article' && mime !== 'text/html')) {
      await response.body?.cancel();
      if (blocked || [401, 403, 451].includes(response.status)) throw new PublisherAccessError('Publisher access restricted');
      throw new Error('Unavailable resource');
    }
    let bytes = 0;
    const chunks: Uint8Array[] = [];
    for await (const chunk of response.body) {
      bytes += chunk.byteLength;
      if (bytes > limit) throw new Error('Resource too large');
      chunks.push(chunk);
    }
    return { data: Buffer.concat(chunks), url: target.href, robots: response.headers.get('x-robots-tag') ?? '' };
  }
  throw new Error('Too many redirects');
}

export function metadata(html: string, url: string, title: string) {
  const $ = load(html);
  const robots = $('meta[name="robots" i]').map((_, el) => $(el).attr('content')).get().join(',');
  const meta = (key: string) => $('meta[property="' + key + '"],meta[name="' + key + '"]').first().attr('content')?.trim();
  const none = { imageUrl: '', excerpt: '' };
  if (/noindex|nosnippet|noai|max-snippet:\s*0/i.test(robots) || /"isAccessibleForFree"\s*:\s*"?false/i.test(html)
    || new URL(url).hostname === 'news.google.com') return none;
  let imageUrl = '';
  if (!/noimageindex|max-image-preview:\s*none/i.test(robots)) {
    for (const raw of [meta('og:image:secure_url'), meta('og:image'), meta('twitter:image'), $('article img').first().attr('src')]) {
      if (!raw) continue;
      try {
        const candidate = safeTarget(new URL(raw, url).href).href;
        if (!isPublisherLogo(candidate)) { imageUrl = candidate; break; }
      } catch { /* Skip invalid metadata. */ }
    }
  }
  const description = meta('og:description') || meta('description') || $('article p').first().text().trim();
  const max = Number(robots.match(/max-snippet:\s*(\d+)/i)?.[1] ?? 1000);
  const excerpt = description.slice(0, Math.min(1000, max));
  return { imageUrl, excerpt: excerpt.length >= 40 && normalize(excerpt) !== normalize(title) ? excerpt : '' };
}

export async function article(url: string, title: string, signal: AbortSignal) {
  try {
    const page = await publicMedia(url, 'article', signal);
    return metadata(page.data.toString(), page.url, title);
  } catch { return { imageUrl: '', excerpt: '' }; }
}

export function publisherContent(html: string, url: string, headline: string, headerRobots = '') {
  const $ = load(html);
  const meta = (key: string) => $('meta[property="' + key + '"],meta[name="' + key + '"]').first().attr('content')?.trim() ?? '';
  const article = $(publisherBodySelectors).first();
  const body = article.length ? article : $('article').first();
  const structured = $('script[type="application/ld+json"]').map((_, script) => {
    try { return [JSON.parse($(script).text())]; } catch { return []; }
  }).get().flatMap(value => value?.['@graph'] ?? value)
    .find(value => /Article|Reportage|BlogPosting/.test(String(value?.['@type'])));
  const pageTitle = $('article h1, main h1, h1').first().text().trim() || meta('og:title');
  const titles = [pageTitle, meta('og:title'), String(structured?.headline ?? '')].map(normalize);
  if (!titles.includes(normalize(headline)) || !normalize(headline)) return null;

  const robots = [headerRobots, ...$('meta[name="robots" i]').map((_, el) => $(el).attr('content')).get()].join(',');
  if (/noindex|nosnippet|noai|max-snippet:\s*0/i.test(robots) ||
    /"isAccessibleForFree"\s*:\s*(?:"false"|false)/i.test(html)) return null;

  const content = body.clone();
  content.find('aside, nav, footer, header, figure, figcaption, form, [hidden], [aria-hidden="true"]').remove();
  const paragraphs = content.find('p, h2, h3, h4, blockquote, li, tr').filter((_, el) =>
    !$(el).parentsUntil(content, 'p, h2, h3, h4, blockquote, li, tr').length)
    .map((_, el) => $(el).is('tr')
      ? $(el).find('th,td').map((__, cell) => $(cell).text().trim()).get().join(' | ')
      : $(el).text().replace(/\s+/g, ' ').trim()).get()
    .filter(value => value && !/^(?:subscribe|sign up|register|advertisement|newsletter|read more|all rights reserved|already a subscriber|cookie policy)\b/i.test(value));
  const structuredBody = typeof structured?.articleBody === 'string' ? structured.articleBody.trim() : '';
  const extracted = paragraphs.join('\n\n');
  const fullText = structuredBody.length > extracted.length * 1.15 ? structuredBody : extracted;
  const max = Number(robots.match(/max-snippet:\s*(-?\d+)/i)?.[1] ?? -1);
  const text = max < 0 ? fullText : fullText.slice(0, max);
  const preview = metadata(html, url, headline);
  const description = preview.excerpt || paragraphs[0] || '';
  const summary = description.slice(0, max < 0 ? 1000 : Math.min(max, 1000));
  const canonical = $('link[rel="canonical"]').first().attr('href');
  const publishedAt = Date.parse(meta('article:published_time') || $('time[itemprop="datePublished"]').first().attr('datetime') || '');
  const complete = max < 0 && !!text && (article.length > 0 || !!structuredBody || paragraphs.length > 1);
  const photo = $('figure').filter((_, el) => {
    const image = $(el).find('img').first();
    const src = image.attr('src') || image.attr('data-src');
    return !!(preview.imageUrl && src && URL.parse(src, url)?.pathname === URL.parse(preview.imageUrl)?.pathname);
  }).first();
  const authors = [structured?.author].flat().map(author => typeof author === 'string' ? author : author?.name)
    .filter((name): name is string => typeof name === 'string' && !!name);
  return { summary, text, complete, imageUrl: preview.imageUrl || null, canonical, publishedAt,
    details: { title: pageTitle, subtitle: $('article h2').first().text().trim(),
      author: authors.join('، ') || meta('author'), category: meta('article:section'),
      keywords: meta('keywords'), language: $('html').attr('lang') ?? '',
      modifiedAt: meta('article:modified_time') || String(structured?.dateModified ?? ''),
      method: fullText === structuredBody ? 'json-ld' : 'html',
      caption: photo.find('figcaption').text().trim(), credit: photo.find('[itemprop="creditText"]').text().trim(),
      alt: photo.find('img').first().attr('alt') ?? '' } };
}

export async function verifiedPublisherPage(url: string, headline: string, accepts: (url: string) => boolean, signal: AbortSignal, reportAccessErrors = false) {
  try {
    const google = (target: URL) => target.hostname === 'news.google.com' &&
      /^\/(?:rss\/)?articles\//.test(target.pathname);
    const page = await publicMedia(url, 'article', signal, target => accepts(target.href) || google(target));
    if (!accepts(page.url)) return null;
    return parsePublisherPage(page.data, page.url, headline, accepts, page.robots, reportAccessErrors);
  } catch (error) {
    if (reportAccessErrors && error instanceof PublisherAccessError) throw error;
    return null;
  }
}

export function parsePublisherPage(data: Buffer<ArrayBuffer>, url: string, headline: string, accepts: (url: string) => boolean,
  robots = '', reportAccessErrors = false) {
  const html = data.toString();
  if (reportAccessErrors && /Transferring to the website|verify (?:that )?you are human|id="(?:challenge-form|cf-challenge)|"isAccessibleForFree"\s*:\s*"?false/i.test(html)) {
    throw new PublisherAccessError('Publisher access restricted');
  }
  const content = publisherContent(html, url, headline, robots);
  if (!content) return null;
  const canonical = content.canonical ? URL.parse(content.canonical, url)?.href : undefined;
  return { ...content, url: canonical && accepts(canonical) ? canonical : url, html: data };
}

export function publisherSectionLinks(html: string, pageUrl: string, accepts: (url: string) => boolean) {
  const $ = load(html);
  const links = new Map<string, Set<string>>();
  $('main a[href], article a[href]').each((_, link) => {
    const element = $(link);
    const title = normalize(element.find('h1, h2, h3, h4').first().text() || element.attr('aria-label') || element.text());
    const url = publicUrl(URL.parse($(link).attr('href')!, pageUrl)?.href);
    if (title.length < 16 || !accepts(url)) return;
    const urls = links.get(title) ?? new Set<string>();
    if (![...urls].some(existing => canonicalUrl(existing) === canonicalUrl(url))) urls.add(url);
    links.set(title, urls);
  });
  return links;
}
