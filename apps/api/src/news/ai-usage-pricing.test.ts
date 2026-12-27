import assert from 'node:assert/strict';
import test from 'node:test';
import { estimateUsage, readRates } from './ai-usage-pricing';

const rates = readRates('{"text":{"inputPerMillion":1,"outputPerMillion":4},"image":{"perImage":{"high":0.08}}}');

test('prices input, output and an image once, preserving partial and unknown estimates', () => {
  const usage = { reportedModel: 'text', inputTokens: 120, outputTokens: 36 };
  const image = { model: 'image', quality: 'high', completed: true };
  const result = estimateUsage(rates, usage, 'alias', image);
  assert.equal(result.pricing, 'estimated');
  assert.equal(result.estimatedUsd?.toString(), '0.080264');
  const partial = estimateUsage(rates, { totalTokens: 156 }, 'text', image);
  assert.equal(partial.pricing, 'partial');
  assert.equal(partial.estimatedUsd?.toString(), '0.08');
  assert.deepEqual(estimateUsage(rates, { totalTokens: 156 }, 'text', undefined),
    { pricing: 'unknown', estimatedUsd: null });
  assert.deepEqual(estimateUsage(rates, usage, 'alias', { ...image, completed: false }).pricing, 'partial');
});

test('uses a configured per-image rate once for a direct Images API render', () => {
  const directRates = readRates('{"mini":{"inputPerMillion":1,"outputPerMillion":4,"perImage":{"medium":0.02}}}');
  const result = estimateUsage(directRates, { inputTokens: 12, outputTokens: 34 }, 'mini',
    { model: 'mini', quality: 'medium', completed: true }, true);
  assert.equal(result.pricing, 'estimated');
  assert.equal(result.estimatedUsd?.toString(), '0.02');
});
