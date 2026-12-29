import test from 'node:test';
import assert from 'node:assert/strict';
import { day, lanes, minute } from './editorial-policy';
import { laneStatus, type Transaction } from './editorial-store';
import { failureKind, publisherHealth } from './desk-monitoring';
import { metadata } from './public-media';
import { inheritedImage } from './presentation-image';

test('rolling capacity distinguishes publication and AI limits and waits for enough slots', async () => {
  const now = Date.parse('2026-12-29T12:00:00Z');
  const lane = lanes[0];
  const db = { editorialLog: {
    groupBy: async () => [{ action: 'published', _count: lane.hourly + 1 }, { action: 'call', _count: lane.calls }],
    count: async () => lane.hourly + 1,
    findFirst: async ({ where, skip }: { where: { action: string }; skip: number }) => {
      if (where.action === 'call') {
        assert.equal(skip, 0);
        return { createdAt: new Date(now - day + 20 * minute) };
      }
      assert.equal(skip, 1);
      return { createdAt: new Date(now - 45 * minute) };
    },
  } } as unknown as Transaction;
  const status = await laneStatus(db, lane, now);
  assert.equal(+status.capacity.hourly.availableAt!, now + 15 * minute + 1);
  assert.equal(+status.capacity.calls.availableAt!, now + 20 * minute + 1);
  assert.deepEqual(status.capacity.daily, { remaining: lane.daily - lane.hourly - 1, availableAt: null });
});

test('publisher health includes missing and incomplete captures in the denominator', async () => {
  const now = Date.now();
  const db = {
    report: { findMany: async ({ where }: { where: { sourceId: string; observedAt: { gte: Date } } }) => {
      assert.equal(+where.observedAt.gte, now - 60 * minute);
      return where.sourceId === 'irna' ? [{ capture: { status: 'complete' } }, { capture: null },
        { capture: { status: 'partial' } }, { capture: { status: 'blocked' } }] : [];
    } },
    sourceCapture: { findFirst: async () => null },
  } as unknown as Transaction;
  const [irna, isna] = await publisherHealth(db, now, 1);
  assert.deepEqual(irna, { sourceId: 'irna', incoming: 4, complete: 1, pending: 1, incomplete: 1,
    failed: 1, successRate: 25, lastCompleteAt: null });
  assert.equal(isna.successRate, null);
  assert.equal(failureKind('بازبینی تحریریه: پوشش یا استناد خبر ناقص است'), 'review');
  assert.equal(failureKind('عدد بدون پشتوانه در متن: ۱۲'), 'figures');
});

test('a publisher logo is skipped while a real article photo remains eligible', () => {
  const url = 'https://www.isna.ir/news/123';
  const logo = 'https://www.isna.ir/resources/theme/isna2/img/logo.png?1';
  const photo = 'https://cdn.isna.ir/d/article.jpg';
  const html = '<meta property="og:image" content="' + logo + '"><article><img src="' + photo + '"></article>';
  assert.equal(metadata(html, url, 'An article').imageUrl, photo);
  const report = { url, via: 'RSS', source: { id: 'isna', site: 'https://www.isna.ir', kind: 'LOCAL' } };
  assert.equal(inheritedImage([{ ...report, imageUrl: logo }, { ...report, imageUrl: photo }]), photo);
});
