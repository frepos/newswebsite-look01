import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import { AIProvider } from '../apps/api/src/news/ai-provider';
import { NewsAiUsage, type AiOperation } from '../apps/api/src/news/ai-usage';
import { AutoPublisher } from '../apps/api/src/news/autopublish';
import { Database, bootstrapCatalog, mode } from '../apps/api/src/news/database';
import { EditorialStore, controlId, usage } from '../apps/api/src/news/editorial-store';
import { EditorialWriter, type SourceInput } from '../apps/api/src/news/editorial-writer';
import { DeskController } from '../apps/api/src/news/desk.controller';
import { SiteController } from '../apps/api/src/news/site.controller';
import { lanes, minute } from '../apps/api/src/news/editorial-policy';

// Run against a dedicated empty local database. Every external request is replaced by a fixture.
const url = new URL(process.env.DESK_TEST_DATABASE_URL!);
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname) && url.pathname === '/newsroom_desk_test');
assert.equal(mode, 'live');
const db = new Database({ datasourceUrl: url.href });
const store = new EditorialStore(db);
let fail = false;
let revision = false;
class FixtureProvider extends AIProvider {
  get configured() { return true; }
  async complete(_instructions: string, payload: { reports: SourceInput[]; format: string }, _operation: AiOperation, reserve?: () => Promise<void>) {
    await reserve!();
    if (fail) throw new ServiceUnavailableException('fixture outage');
    const report = payload.reports[0];
    const flash = payload.format === 'flash';
    return JSON.stringify({
      decision: 'publish', headline: flash ? 'قیمت نفت در بازار جهانی افزایش یافت' : 'تصمیم جدید بانک مرکزی',
      lead: flash ? '' : 'بانک مرکزی تغییر نرخ را اعلام کرد.',
      body: flash ? 'قیمت نفت افزایش یافت.' : revision ? 'نرخ جدید از فردا اجرا خواهد شد.' : 'نرخ جدید اعلام شد.',
      support: [{ index: 1, quote: report.title }],
    });
  }
}
const provider = new FixtureProvider(new NewsAiUsage(db));
const worker = () => new AutoPublisher(store, provider, new EditorialWriter(provider));
const desk = new DeskController(store, provider);
const site = new SiteController(db, store);

async function add(sourceId: string, title: string, text = '') {
  return db.report.create({ data: { id: randomUUID(), source: { connect: { id: sourceId } }, title, text, externalId: randomUUID(),
    url: 'https://news.google.com/' + randomUUID(), language: 'en', mode, access: text ? 'TEXT' : 'HEADLINE',
    searchable: title, via: 'Google News', sections: ['economy'], collections: ['feed'], sortAt: new Date(Date.now() - 15 * minute),
    event: { create: { mode, title } } } });
}
async function check() {
  assert.equal(await db.report.count(), 0, 'Use a new empty test database');
  await bootstrapCatalog(db);
  const iran = await add('irna', 'بانک مرکزی نرخ جدید ارز را اعلام کرد', 'اطلاعیه رسمی بانک مرکزی درباره نرخ ارز در بازار و تغییر سیاست پولی کشور منتشر شد. این اطلاعیه شامل جزئیات مربوط به نرخ ارز است.');
  const world = await add('reuters', 'Breaking: oil prices rise as Iran closes shipping through Hormuz');
  await add('cnn', 'A new business opens on a street');
  await add('reuters', 'Iran holds a football tournament this weekend');
  await desk.pause({ paused: true });
  await worker().run();
  assert.equal(await db.article.count(), 0);
  await desk.pause({ paused: false });
  await Promise.all([worker().run(), worker().run()]);
  const stories = await site.articles();
  assert.equal(stories.length, 2);
  assert.equal(stories.find(s => s.category === 'world')?.format, 'flash');
  assert.equal((await usage(db, 'iran')).calls, 1);
  const current = await db.article.findFirstOrThrow({ where: { category: 'iran' } });
  const getJob = () => db.editorialJob.findFirstOrThrow({ where: { reportIds: { has: iran.id } } });
  revision = true;
  await db.report.update({ where: { id: iran.id }, data: { text: iran.text + ' تصمیم از فردا اجرا خواهد شد.' } });
  fail = true;
  await worker().run();
  assert.equal((await getJob()).state, 'retry');
  assert.equal((await site.article(current.id)).body, current.body);
  fail = false;
  await db.editorialControl.update({ where: { id: controlId }, data: { blockedUntil: new Date(0) } });
  await db.editorialJob.update({ where: { id: (await getJob()).id }, data: { dueAt: new Date(0) } });
  await worker().run();
  assert.equal((await site.article(current.id)).format, 'developing');
  assert.equal((await usage(db, 'iran')).updates, 1);
  const job = await getJob();
  await store.change(job.id, 'edit', job.updatedAt.toISOString());
  await assert.rejects(store.change(job.id, 'delete', job.updatedAt.toISOString()));
  await db.report.update({ where: { id: iran.id }, data: { text: iran.text + ' گزارش تازه منتشر شد.' } });
  await worker().run();
  assert.equal((await getJob()).state, 'owned');
  await site.unpublish(current.id);
  await assert.rejects(site.article(current.id));
  await site.publish(current.id, { category: 'iran' });
  assert.equal((await site.articles()).length, 2);
  const other = await db.editorialJob.findFirstOrThrow({ where: { reportIds: { has: world.id } } });
  await store.change(other.id, 'delete', other.updatedAt.toISOString());
  await db.report.update({ where: { id: world.id }, data: { title: world.title + ' today' } });
  await worker().run();
  assert.equal((await site.articles('world')).length, 0);
  const global = lanes.find(l => l.category === 'world')!;
  global.calls = 1;
  await add('ap', 'Breaking: Iran closes its ports as oil prices increase');
  await worker().run();
  assert.equal((await usage(db, 'world')).calls, 1);
  const iranLane = lanes.find(l => l.category === 'iran')!;
  iranLane.hourly = 1;
  await add('irna', 'بانک مرکزی نرخ بهره را تغییر داد', iran.text);
  await worker().run();
  assert.equal((await usage(db, 'iran')).daily, 1);
  console.log('Verified publication, concurrency, retry, stable updates, human overrides, suppression and limits');
}
check().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
