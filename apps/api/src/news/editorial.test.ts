import test from 'node:test';
import assert from 'node:assert/strict';
import { type Candidate, evaluate, hasReporting, independent, lanes, minute } from './editorial-policy';
import { InvalidCopy, validateCopy } from './editorial-writer';
import { parsePublisherPage, publisherContent, publisherSectionLinks, PublisherAccessError } from './public-media';
import { directReport, publisherLink } from './source-provenance';

const now = Date.now();
const world = lanes[1];
function report(title: string, sourceId = 'reuters', summary = '') {
  return { sourceId, title, summary, text: '', url: 'https://example.org/' + sourceId, attributedUrls: [],
    sourceBreaking: false, sortAt: new Date(now - minute) } as unknown as Candidate;
}
const headline = 'Iran closes the Strait of Hormuz to oil tankers';
const lead = 'The shipping authority said the suspension applies to commercial oil tankers from Thursday.';
const details = 'The authority published the shipping notice and instructed vessels to wait outside the strait.';
const source = { title: headline, publisher: 'Reuters', text: '', summary: lead, tier: 'A' as const };
const flash = { decision: 'publish', headline: 'بسته شدن تنگه هرمز', lead: '', body: 'ایران تنگه هرمز را به روی نفتکش‌ها بست.',
  support: [{ index: 1, quote: lead }] };

test('high-priority news needs a meaningful lead and multiple reporting paragraphs qualify as an article', () => {
  assert.equal(evaluate([report('Iran prepares for the football tournament')], world, now).state, 'rejected');
  assert.equal(evaluate([report('Oil prices')], world, now).state, 'held');
  const result = evaluate([{ ...report(headline), sourceBreaking: true }], world, now);
  assert.equal(result.format, 'flash');
  assert.equal(result.state, 'held');
  assert.equal(evaluate([report(headline, 'reuters', headline + '.')], world, now).state, 'held');
  assert.equal(evaluate([report('Iran oil market shipping disruptions reported by port authorities', 'reuters', lead)], world, now).state, 'held');
  const brief = evaluate([{ ...report(headline, 'reuters', lead.repeat(2)), sourceBreaking: true }], world, now);
  assert.equal(brief.state, 'queued');
  assert.equal(brief.format, 'flash');
  assert.ok(brief.dueAt.getTime() <= now);
  assert.equal(evaluate([report(headline, 'cnn', lead)], world, now).state, 'held');
  const article = evaluate([{ ...report(headline), text: lead + '\n\n' + details,
    capture: { status: 'complete', fingerprint: 'captured' } }], world, now);
  assert.equal(article.state, 'queued');
  assert.equal(article.format, 'article');
});

test('copied and forwarded material cannot corroborate itself', () => {
  const first = report('Global market prices change today');
  const copy = report(first.title, 'ap');
  const forwarded = { ...report('Oil market experiences a sudden price increase', 'cnn'), forwardUrl: first.url };
  assert.equal(independent([first, copy, forwarded]).length, 1);
  assert.equal(evaluate([first, copy, forwarded], world, now).state, 'held');
});

test('flash validation rejects invented numbers, absent citations and insufficient trust', () => {
  const check = (patch: object) => validateCopy(JSON.stringify({ ...flash, ...patch }), [source], 'flash', 85, 70);
  assert.equal(check({}).held, false);
  assert.throws(() => check({ body: 'افزایش ۳۵ درصدی' }), InvalidCopy);
  assert.throws(() => check({ support: [{ index: 2, quote: headline }] }), InvalidCopy);
  assert.throws(() => check({ support: [{ index: 1, quote: 'invented supporting text' }] }), InvalidCopy);
  assert.throws(() => check({ support: [{ index: 1, quote: headline }] }), InvalidCopy);
  assert.throws(() => validateCopy(JSON.stringify(flash), [source], 'flash', 55, 70), InvalidCopy);
  assert.equal(check({ decision: 'hold' }).held, true);
  assert.equal(check({ decision: 'reject' }).held, true);
});

test('publisher page requires an exact article headline and respects source access and snippet boundaries', () => {
  const url = 'https://www.reuters.com/markets/hormuz';
  const story = '<article><h1>' + headline + '</h1><p>' + lead + '</p><p>' + details +
    '</p><aside><p>The unrelated promotional content belongs to a different section.</p></aside></article>';
  const page = publisherContent(story, url, headline)!;
  assert.equal(page.summary, lead);
  assert.equal(page.text, lead + '\n\n' + details);
  assert.ok(hasReporting({ title: headline, ...page }));
  assert.equal(publisherContent(story, url, 'A different headline'), null);
  assert.equal(publisherContent(story, url, headline, 'nosnippet'), null);
  assert.equal(publisherContent(story, url, headline, 'max-snippet:45')?.text.length, 45);
  assert.equal(publisherContent('<script>{"isAccessibleForFree": false}</script>' + story, url, headline), null);
});

test('long publisher articles preserve short quotations, headings, tables and the ending', () => {
  const tail = 'The commission will publish the final implementation schedule on Monday.';
  const paragraphs = Array.from({ length: 120 }, (_, i) => '<p>' + details + ' ' + i + '</p>').join('');
  const html = '<article><h1>' + headline + '</h1><h2>Implementation</h2>' + paragraphs +
    '<blockquote>Wait outside.</blockquote><table><tr><td>Monday</td><td>09:00</td></tr></table><p>' + tail + '</p></article>';
  const page = publisherContent(html, 'https://www.reuters.com/markets/hormuz', headline)!;
  assert.ok(page.complete);
  assert.ok(page.text.length > 5000);
  assert.ok(page.text.includes('Wait outside.'));
  assert.ok(page.text.includes('Monday | 09:00'));
  assert.ok(page.text.endsWith(tail));
});

test('rendered article HTML keeps the verified reporting and rejects a publisher challenge', () => {
  const url = 'https://www.isna.ir/news/1';
  const accepts = (target: string) => new URL(target).hostname === 'www.isna.ir';
  const html = '<link rel="canonical" href="https://elsewhere.test/news/1"><h1>' + headline +
    '</h1><div class="item-body"><p>' + lead + '</p><p>' + details + '</p></div>';
  const page = parsePublisherPage(Buffer.from(html), url, headline, accepts, '', true);
  assert.equal(page?.complete, true);
  assert.equal(page?.url, url);
  assert.equal(page?.text, lead + '\n\n' + details);
  assert.equal(parsePublisherPage(Buffer.from(html), url, headline, accepts, 'noai', true), null);
  assert.throws(() => parsePublisherPage(Buffer.from('<form id="challenge-form"></form>' + html),
    url, headline, accepts, '', true), PublisherAccessError);
});

test('publisher sections offer only on-site links and preserve ambiguity', () => {
  const source = { id: 'reuters', site: 'https://www.reuters.com', kind: 'INTERNATIONAL' };
  const links = publisherSectionLinks('<main><a href="/markets/story">' + headline + '</a><a href="/other/story">' +
    headline + '</a><a href="https://elsewhere.test/story">' + headline + '</a></main>',
    source.site, url => publisherLink(url, source));
  assert.equal([...links.values()][0].size, 2);
  assert.ok(directReport({ via: 'Publisher site', url: 'https://www.reuters.com/markets/story', source }));
  assert.ok(!directReport({ via: 'Google News', url: 'https://www.reuters.com/markets/story', source }));
  assert.ok(!directReport({ via: 'RSS', url: 'https://news.google.com/articles/foo', source }));
});
