import assert from 'node:assert/strict';
import test from 'node:test';
import type { Prisma } from '@prisma/client';
import { automaticEnabled, readPresentation } from './presentation-settings';
import { PresentationController } from './presentation.controller';
import { inheritedImage } from './presentation-image';
import { capacity, type EditorialStore } from './editorial-store';
import { lanes, type Candidate } from './editorial-policy';
import { EditorialWriter } from './editorial-writer';
import type { AIProvider } from './ai-provider';
import { aiOperation, type AiOperation } from './ai-usage';
import { defaultPresentation, type Presentation } from '../../../../packages/shared/src';

const settingsReader = (setting: unknown) => ({
  siteSetting: { findUnique: async () => setting },
}) as unknown as Pick<Prisma.TransactionClient, 'siteSetting'>;

test('missing settings use the defaults and independent editor preferences disable automation', async () => {
  assert.deepEqual(await readPresentation(settingsReader(null)), defaultPresentation);
  assert.deepEqual(await readPresentation(settingsReader({ skin: 'skin02' })), { ...defaultPresentation, skin: 'skin02' });
  const editorSettings = { ...defaultPresentation, automatic: false, articleFormat: 'quick', generatedImage: true };
  assert.deepEqual(await readPresentation(settingsReader(editorSettings)), editorSettings);
  assert.equal(await automaticEnabled(settingsReader(editorSettings)), false);
  assert.equal(await automaticEnabled(settingsReader(defaultPresentation)), true);
  assert.equal(await capacity(settingsReader(editorSettings) as Prisma.TransactionClient,
    lanes[0], false, true), false);
});

test('saving presentation persists independent choices and rejects an unapproved model', async () => {
  let row: Presentation = defaultPresentation;
  const db = { siteSetting: {
    findUnique: async () => row,
    upsert: async ({ update }: { update: Presentation }) => { row = update; },
  } };
  const controller = new PresentationController({
    db,
    locked: (save: (tx: typeof db) => Promise<void>) => save(db),
  } as unknown as EditorialStore);
  const choices: Presentation = {
    ...defaultPresentation, font: 'font-isna', openingCredit: false, articleFormat: 'detailed', sourceImage: false,
  };
  const result = await controller.put(choices);
  assert.deepEqual(row, choices);
  assert.equal(result.automatic, true);
  assert.equal(result.sourceImage, false);
  assert.equal(result.articleFormat, 'detailed');
  await assert.rejects(() => controller.put({ ...choices, translationModel: 'unapproved-test-model' }));
  assert.deepEqual(row, choices);
});

test('only cited publisher reports can supply an inherited image', () => {
  const source = { id: 'irna', site: 'https://www.irna.ir/', kind: 'LOCAL' };
  const article = { source, via: 'RSS', url: 'https://www.irna.ir/news/1' };
  assert.equal(inheritedImage([
    { ...article, via: 'Google News', imageUrl: 'https://cdn.example.com/search.jpg' },
    { ...article, imageUrl: 'https://127.0.0.1/private.png' },
    { ...article, imageUrl: 'https://cdn.example.com/source.jpg' },
  ]), 'https://cdn.example.com/source.jpg');
  assert.equal(inheritedImage([{ ...article, url: 'https://other.example.com/item', imageUrl: 'https://cdn.example.com/invalid.jpg' }]), null);
});

test('automatic stories credit the actual publisher in the lead or the brief body and inherit its photo', async () => {
  const passage = 'بانک مرکزی اعلام کرد بررسی تغییرات سیاست پولی برای بازار ارز در دستور کار شورای تخصصی قرار گرفته است.';
  const report = {
    id: 'publisher-report', sourceId: 'irna', source: { id: 'irna', name: 'ایرنا', site: 'https://www.irna.ir/', kind: 'LOCAL' },
    title: 'بررسی سیاست پولی بانک مرکزی', summary: passage,
    text: passage + '\n\nجزئیات این بررسی در نشست رسمی هفته آینده با حضور اعضای شورای تخصصی و کارشناسان اعلام خواهد شد.',
    via: 'RSS', url: 'https://www.irna.ir/news/123', imageUrl: 'https://cdn.example.com/photo.png',
  } as Candidate;
  const headline = 'بررسی سیاست پولی در بانک مرکزی';
  for (const format of ['flash', 'article']) {
    const body = format === 'flash' ? 'بانک مرکزی سیاست پولی را بررسی می‌کند.' :
      'بانک مرکزی سیاست پولی را بررسی می‌کند.\n\nجزئیات بررسی در نشست رسمی اعلام خواهد شد.';
    const lead = format === 'flash' ? '' : 'بررسی سیاست پولی در دستور کار بانک مرکزی است.';
    const provider = { complete: async (_rules: string, _payload: unknown, operation: AiOperation) => JSON.stringify(
      operation.task === 'desk-review' ? { pass: true, issues: [] } : {
        decision: 'publish', headline, lead, body, support: [{ index: 1, quote: passage }],
      },
    ) } as unknown as AIProvider;
    const result = await new EditorialWriter(provider).write(
      [report], format, 100, 50, null, aiOperation('desk'), async () => {},
    );
    assert.equal(result.held, false);
    if (result.held) continue;
    assert.equal(result.data.lead, lead && 'به نقل از ایرنا، ' + lead);
    assert.equal(result.data.body, lead ? body : 'به نقل از ایرنا، ' + body);
    assert.equal(result.data.imageUrl, report.imageUrl);
    const plain = await new EditorialWriter(provider).write(
      [report], format, 100, 50, null, aiOperation('desk'), async () => {},
      { ...defaultPresentation, openingCredit: false, sourceImage: false },
    );
    if (plain.held) return assert.fail('Expected the same evidence to produce an article');
    assert.equal(plain.data.lead, lead);
    assert.equal(plain.data.body, body);
    assert.deepEqual(plain.data.sources, result.data.sources);
    assert.equal(plain.data.imageUrl, null);
  }
});
