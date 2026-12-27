import test from 'node:test';
import assert from 'node:assert/strict';
import { type Candidate, evaluate, independent, lanes, minute } from './editorial-policy';
import { InvalidCopy, validateCopy } from './editorial-writer';

const now = Date.now();
const world = lanes[1];
function report(title: string, sourceId = 'reuters', summary = '') {
  return { sourceId, title, summary, text: '', url: 'https://example.org/' + sourceId, attributedUrls: [],
    sourceBreaking: false, sortAt: new Date(now - minute) } as unknown as Candidate;
}
const headline = 'Iran closes the Strait of Hormuz to oil tankers';
const source = { title: headline, publisher: 'Reuters', text: '', summary: '', tier: 'A' as const };
const flash = { decision: 'publish', headline: 'بسته شدن تنگه هرمز', lead: '', body: 'ایران تنگه هرمز را به روی نفتکش‌ها بست.',
  support: [{ index: 1, quote: headline }] };

test('economic relevance precedes Iran priority and a vague title is held', () => {
  assert.equal(evaluate([report('Iran prepares for the football tournament')], world, now).state, 'rejected');
  assert.equal(evaluate([report('Oil prices')], world, now).state, 'held');
  const result = evaluate([report(headline)], world, now);
  assert.equal(result.format, 'flash');
  assert.equal(result.state, 'queued');
  assert.ok(result.dueAt.getTime() <= now);
  assert.equal(evaluate([report(headline, 'cnn')], world, now).state, 'held');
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
  assert.throws(() => validateCopy(JSON.stringify(flash), [source], 'flash', 55, 70), InvalidCopy);
  assert.equal(check({ decision: 'hold' }).held, true);
  assert.equal(check({ decision: 'reject' }).held, true);
});
