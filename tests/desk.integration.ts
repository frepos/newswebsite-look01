import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mock } from 'node:test';
import { ServiceUnavailableException } from '@nestjs/common';
import { AIProvider } from '../apps/api/src/news/ai-provider';
import { PromptStore } from '../apps/api/src/news/prompt-store';
import { NewsAiUsage, type AiOperation } from '../apps/api/src/news/ai-usage';
import { AutoPublisher } from '../apps/api/src/news/autopublish';
import { Database, bootstrapCatalog, mode } from '../apps/api/src/news/database';
import { EditorialStore, controlId, usage } from '../apps/api/src/news/editorial-store';
import { EditorialWriter, type SourceInput } from '../apps/api/src/news/editorial-writer';
import { DeskController } from '../apps/api/src/news/desk.controller';
import { SiteController } from '../apps/api/src/news/site.controller';
import { evidenceKey, lanes, minute } from '../apps/api/src/news/editorial-policy';
import { SourceCaptureService } from '../apps/api/src/news/source-capture';
import { Collection } from '../apps/api/src/news/collection';
import { normalize, type CollectedReport } from '../apps/api/src/news/content';
import { sources } from '../apps/api/src/news/catalog';
import { googleVia, publisherVia } from '../apps/api/src/news/source-provenance';

const publisherPages = require('../apps/api/src/news/public-media') as typeof import('../apps/api/src/news/public-media');

// Run against a dedicated empty local database. Every external request is replaced by a fixture.
const url = new URL(process.env.DESK_TEST_DATABASE_URL!);
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname) && (url.pathname === '/newsroom_desk_test' ||
  /^newsroom_desk_test_[0-9]+$/.test(url.searchParams.get('schema') ?? '')));
assert.equal(mode, 'live');
const db = new Database({ datasourceUrl: url.href });
const store = new EditorialStore(db);
let fail = false;
let revision = false;
class FixtureProvider extends AIProvider {
  get configured() { return true; }
  async complete(_request: Parameters<AIProvider['complete']>[0], payload: unknown, _operation: AiOperation, reserve?: () => Promise<void>) {
    await reserve!();
    if (fail) throw new ServiceUnavailableException('fixture outage');
    if (_operation.task === 'desk-review') return JSON.stringify({ pass: true, issues: [] });
    const input = payload as { reports: SourceInput[]; format: string };
    const report = input.reports[0];
    const flash = input.format === 'flash';
    const oil = report.publisher === 'رویترز';
    return JSON.stringify({
      decision: 'publish', headline: flash || oil ? 'قیمت نفت در بازار جهانی افزایش یافت' : 'تصمیم جدید بانک مرکزی',
      lead: flash ? '' : oil ? 'اختلال در کشتیرانی بر تحویل نفت خام اثر گذاشت.' : 'بانک مرکزی تغییر نرخ را اعلام کرد.',
      body: flash ? 'قیمت نفت افزایش یافت.' : oil ? 'تعطیلی مسیر بر تحویل نفت خام اثر گذاشت.\n\nمقام‌های بندر دستورالعمل تازه‌ای برای نفتکش‌ها منتشر کردند.' :
        (revision ? 'نرخ جدید از فردا اجرا خواهد شد.' : 'نرخ جدید اعلام شد.') +
        '\n\nبانک مرکزی جزئیات سیاست پولی را اعلام کرد.',
      support: [{ index: 1, quote: flash ? report.summary : report.text.split('\n')[0] }],
    });
  }
}
const provider = new FixtureProvider(new NewsAiUsage(db), new PromptStore(db));
const worker = () => new AutoPublisher(store, provider, new EditorialWriter(provider));
const desk = new DeskController(store, provider, worker());
const site = new SiteController(db, store);

async function add(sourceId: string, title: string, text = '', summary = '', via = 'RSS') {
  const source = sources.find(item => item.id === sourceId)!;
  return db.report.create({ data: { id: randomUUID(), source: { connect: { id: sourceId } }, title, text, externalId: randomUUID(),
    url: (via === googleVia ? 'https://news.google.com/rss/articles' : source.site) + '/' + randomUUID(),
    language: 'en', mode, access: text ? 'TEXT' : summary ? 'EXCERPT' : 'HEADLINE',
    searchable: normalize(title + ' ' + summary), via, summary, sections: ['economy'], collections: ['feed'],
    sortAt: new Date(Date.now() - 15 * minute),
    event: { create: { mode, title } }, ...(text && via === 'RSS' ? { capture: { create: { status: 'complete', fingerprint: 'fixture' } } } : {}),
  }, include: { source: true, capture: { select: { status: true, fingerprint: true } } } });
}

async function verifyDiscovery() {
  const collection = new Collection(db);
  const now = new Date();
  const endpoint = await db.endpoint.findUniqueOrThrow({ where: { id: 'ft-world' }, include: { source: true } });
  const original = 'https://www.ft.com/content/recovered-fixture';
  const lead: CollectedReport = { url: 'https://news.google.com/rss/articles/recovery-fixture', publisher: 'Financial Times',
    publisherUrl: 'https://www.ft.com', externalId: 'recovery', title: 'Oil market shipping supply falls after strike',
    publishedAt: new Date(now.getTime() - 5 * minute), media: [], text: '', summary: '', imageUrl: null,
    section: [], access: 'HEADLINE', via: googleVia, breaking: false, forwardUrl: null, forwardLabel: null,
    attributedUrls: [], engagementViews: null };
  const readPage = mock.method(publisherPages, 'verifiedPublisherPage', async () => null);
  const readSection = mock.method(publisherPages, 'publicMedia', async () => { throw Error('No section match'); });
  await collection['persist'](endpoint, lead, now, 'ft');
  await collection['recover'](endpoint, lead, now, endpoint.source as typeof sources[number]);
  assert.equal(await db.report.count({ where: { sourceId: 'ft', via: publisherVia } }), 0);
  readPage.mock.mockImplementation(async () => ({ url: original, publishedAt: now.getTime(), canonical: original,
    summary: 'The shipping disruption reduced crude deliveries to the region according to port officials.', text: '', imageUrl: null, complete: false, html: Buffer.from('<article/>'),
    details: { title: lead.title, subtitle: '', author: '', category: '', keywords: '', language: 'en', modifiedAt: '', method: 'html', caption: '', credit: '', alt: '' } }));
  await collection['recover'](endpoint, lead, now, endpoint.source as typeof sources[number]);
  const recovered = await db.report.findFirstOrThrow({ where: { sourceId: 'ft', via: publisherVia } });
  assert.equal(recovered.url, original);
  assert.ok(recovered.collections.includes('feed'));
  assert.equal(await db.report.count({ where: { title: lead.title, via: googleVia, collections: { has: 'feed' } } }), 0);
  const direct = await db.endpoint.findUniqueOrThrow({ where: { id: 'ft-economy' }, include: { source: true } });
  await collection['persist'](direct, { ...lead, url: original, via: 'RSS' }, now);
  assert.equal((await db.report.findUniqueOrThrow({ where: { id: recovered.id } })).via, 'RSS');
  assert.equal(await db.report.count({ where: { title: lead.title, collections: { has: 'feed' } } }), 1);
  readPage.mock.restore();
  readSection.mock.restore();

  const older = await db.editorialJob.create({ data: { mode, category: 'world', id: 'older-tie-test',
    headline: 'A competing headline', state: 'queued', format: 'flash', score: 200, fingerprint: '', reportIds: [],
    reason: 'test', dueAt: new Date(now.getTime() - 2 * minute) } });
  const tied = await db.editorialJob.create({ data: { ...older, id: 'coverage-tie-test', headline: lead.title, dueAt: now } });
  assert.equal((await worker()['nextJob'](lanes[1], true))?.id, tied.id);
  await db.editorialJob.update({ where: { id: older.id }, data: { score: 201 } });
  assert.equal((await worker()['nextJob'](lanes[1], true))?.id, older.id);
}

async function verifyArchive() {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  await db.siteSetting.upsert({ where: { id: 'site' }, update: { archiveWorld: 1 }, create: { id: 'site', skin: 'skin01', archiveWorld: 1 } });
  const first = await add('reuters', 'Shipping port supplies fuel to stranded crews');
  const second = await add('ft', 'Tankers receive oil while traffic operations resume');
  const third = await add('bbc', 'Commercial vessels wait for maritime clearance');
  const lower = await add('ap', 'Business operators revise market prices this week');
  await db.report.updateMany({ where: { id: { in: [second.id, third.id] } }, data: { eventId: first.eventId } });
  await db.sourceCapture.createMany({ data: [first, second, third, lower].map(report => ({ reportId: report.id, archiveDay: day })) });
  for (const [score, ids] of [[99, [first.id, second.id, third.id]], [90, [lower.id]]] as const) {
    await db.editorialJob.create({ data: { id: 'archive-test-' + score, mode, category: 'world', state: 'held',
      headline: first.title, format: 'article', score, reason: 'fixture', fingerprint: '', reportIds: [...ids], dueAt: new Date() } });
  }
  const captures = new SourceCaptureService(db);
  await captures['rankArchive'](new Date());
  const kept = await db.sourceCapture.findMany({ where: { reportId: { in: [first.id, second.id, third.id, lower.id] }, archiveSelected: true } });
  assert.deepEqual(new Set(kept.map(row => row.reportId)), new Set([first.id, second.id, third.id]));
  const mockPage = mock.method(publisherPages, 'verifiedPublisherPage', async (url: string) => url === first.url ? ({
    url, publishedAt: +first.sortAt, canonical: url, text: 'Port operators confirmed that the supply operation has resumed.\n\nCrew members received emergency provisions on Friday.',
    summary: 'Port operators confirmed that the supply operation has resumed.', imageUrl: 'https://media.example.com/port.png', complete: true,
    html: Buffer.from('<article/>'), details: { title: first.title, subtitle: '', author: '', category: '', keywords: '', language: 'en',
      modifiedAt: '', method: 'html', caption: 'Port facilities', credit: 'Publisher', alt: 'A port' },
  }) : null);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRhoAAAAASUVORK5CYII=', 'base64');
  const mockPhoto = mock.method(publisherPages, 'publicMedia', async () => ({ data: png, url: 'https://media.example.com/port.png', robots: '' }));
  await captures.run();
  mockPage.mock.restore();
  mockPhoto.mock.restore();
  const archived = await db.sourceCapture.findUniqueOrThrow({ where: { reportId: first.id }, include: { photo: true } });
  assert.ok(archived.html?.length);
  assert.ok(archived.photo?.data.length);
}

async function check() {
  assert.equal(await db.report.count(), 0, 'Use a new empty test database');
  await bootstrapCatalog(db);
  const iran = await add('irna', 'بانک مرکزی نرخ جدید ارز را اعلام کرد', 'اطلاعیه رسمی بانک مرکزی درباره نرخ ارز در بازار و تغییر سیاست پولی کشور منتشر شد.\n\nاین اطلاعیه شامل جزئیات مربوط به تغییر نرخ ارز در بازار رسمی کشور است.');
  const worldLead = 'Shipping officials said the closure affected crude deliveries and several commercial routes on Thursday.';
  const world = await add('reuters', 'Breaking: oil prices rise as Iran closes shipping through Hormuz', '', worldLead);
  const legacy = await add('ft', 'Iran closes Hormuz as the oil market reacts', '', worldLead, googleVia);
  await db.editorialJob.create({ data: { mode, category: 'world', id: 'legacy-publisher-job', format: 'flash', state: 'queued',
    reportIds: [legacy.id], headline: legacy.title, reason: 'legacy', fingerprint: evidenceKey([legacy]), score: 99, dueAt: new Date(0) } });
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
  assert.equal((await db.editorialJob.findUniqueOrThrow({ where: { id: 'legacy-publisher-job' } })).state, 'held');
  const publishedBrief = stories.find(s => s.category === 'world')!;
  assert.deepEqual(publishedBrief.sources, [{ name: world.source.name, url: world.url }]);
  const worldText = worldLead + '\n\nPort officials published updated instructions for commercial tankers affected by the shipping closure.';
  await db.sourceCapture.create({ data: { reportId: world.id, dueAt: new Date() } });
  const pages = mock.method(publisherPages, 'verifiedPublisherPage', async () => ({ url: world.url, publishedAt: +world.sortAt,
    canonical: world.url, text: worldText, summary: worldLead, imageUrl: null, complete: true, html: Buffer.from('<article/>'),
    details: { title: world.title, subtitle: '', author: '', category: '', keywords: '', language: 'en', modifiedAt: '', method: 'html', caption: '', credit: '', alt: '' },
  }));
  await new SourceCaptureService(db).run();
  pages.mock.restore();
  assert.equal((await db.report.findUniqueOrThrow({ where: { id: world.id } })).text, worldText);
  assert.equal(await db.sourceCaptureVersion.count({ where: { reportId: world.id } }), 1);
  await worker().run();
  assert.equal((await site.article(publishedBrief.id.slice(-8))).format, 'article');
  assert.equal((await site.articles('world')).length, 1);
  assert.equal((await usage(db, 'iran')).calls, 2);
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
  const globalCalls = (await usage(db, 'world')).calls;
  global.calls = globalCalls;
  await add('ap', 'Breaking: Iran closes its ports as oil prices increase', '', worldLead);
  await worker().run();
  assert.equal((await usage(db, 'world')).calls, globalCalls);
  const iranLane = lanes.find(l => l.category === 'iran')!;
  iranLane.hourly = 1;
  await add('irna', 'بانک مرکزی نرخ بهره را تغییر داد', iran.text);
  await worker().run();
  assert.equal((await usage(db, 'iran')).daily, 1);
  await verifyDiscovery();
  await verifyArchive();
  console.log('Verified direct publication, discovery and recovery, ranking, concurrency, revision, suppression and limits');
}
check().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
