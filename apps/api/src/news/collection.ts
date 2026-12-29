import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { Endpoint, Prisma } from '@prisma/client';
import { EnvHttpProxyAgent, fetch } from 'undici';
import { broadPublisherFeeds, defaultKeywords, economyQuery, publisherSections, sources } from './catalog';
import { canonicalUrl, CollectedReport, matchesTerms, normalize, parseRss, parseTelegram, parseTrends, similarity } from './content';
import { Database, mode, reviewer } from './database';
import { isEconomic } from './editorial-policy';
import { queueCapture } from './source-capture';
import { publicMedia, publisherSectionLinks, verifiedPublisherPage } from './public-media';
import { directWire, googleVia, publisherHost, publisherLink, publisherVia } from './source-provenance';

export const wireKeywords = ['Iran', 'Tehran', 'Hormuz'];
export const collectionInterval = 5 * 60_000;
export const maxResponseBytes = 6_000_000;
export const feedTimeout = 15_000;
export const feedHostConcurrency = 5;
export const maxFeedItems = 100;
export const publisherRecovery = { perPublisher: 2, perPass: 12, maxAgeHours: 24, matchWindowHours: 48 };
const client = new EnvHttpProxyAgent();
type CollectionEndpoint = Endpoint & { source: { id: string; site: string; kind: string } };
type Transaction = Prisma.TransactionClient;
const unique = <T>(values: T[]) => [...new Set(values)];

@Injectable()
export class Collection implements OnApplicationBootstrap {
  private readonly log = new Logger(Collection.name);
  private running = false;
  private discovering = false;
  private readonly recoveryAttempts = new Map<string, number>();
  private readonly sections = new Map<string, Promise<Map<string, Set<string>>>>();

  constructor(private readonly db: Database) {}

  get active() { return this.running; }

  onApplicationBootstrap() {
    if (mode === 'live') void this.refresh();
  }

  @Interval(collectionInterval)
  async schedule() { await this.refresh(); }

  async refresh() {
    if (mode === 'demo' || process.env.NEWS_COLLECTION === 'off' || this.running) return;
    this.running = true;
    try {
      const endpoints = await this.db.endpoint.findMany({
        where: { enabled: true, source: { enabled: true } },
        include: { source: true },
        orderBy: { id: 'asc' },
      });
      // Keep requests to each host serial so sources sharing a host are polled politely.
      const reviewerRecord = await this.db.user.findUniqueOrThrow({ where: { id: reviewer } });
      const settings = reviewerRecord.preferences as { keywords?: string[] };
      const keywords = settings.keywords ?? defaultKeywords;
      const direct = endpoints.filter(endpoint => endpoint.adapter !== 'google');
      const queues = [...Map.groupBy(direct, endpoint => new URL(endpoint.url).hostname).values()];
      await Promise.all(Array.from({ length: Math.min(feedHostConcurrency, queues.length) }, async () => {
        while (queues.length) for (const endpoint of queues.shift() ?? []) await this.collect(endpoint, keywords);
      }));
      void this.discover(endpoints.filter(endpoint => endpoint.adapter === 'google'), keywords);
    } catch (error) {
      this.log.error(error instanceof Error ? error.message : 'Collection failed');
    } finally {
      this.running = false;
    }
  }

  private async discover(endpoints: CollectionEndpoint[], keywords: string[]) {
    if (this.discovering) return;
    this.discovering = true;
    this.recoveryAttempts.clear();
    this.sections.clear();
    try {
      for (const endpoint of endpoints) {
        await this.collect(endpoint, endpoint.source.kind === 'INTERNATIONAL' ? wireKeywords : keywords);
      }
    } catch (error) {
      this.log.warn(error instanceof Error ? error.message : 'Supplemental collection failed');
    } finally {
      this.discovering = false;
    }
  }

  private async collect(endpoint: CollectionEndpoint, keywords: string[]) {
    const now = new Date();
    try {
      const headers: Record<string, string> = { 'user-agent': 'NewsroomReader/0.1', accept: '*/*' };
      if (endpoint.adapter !== 'telegram' && endpoint.etag) headers['if-none-match'] = endpoint.etag;
      if (endpoint.adapter !== 'telegram' && endpoint.modified) headers['if-modified-since'] = endpoint.modified;
      const url = new URL(endpoint.url);
      if (endpoint.adapter === 'google' && !endpoint.id.endsWith('-world') && (endpoint.source.kind === 'INTERNATIONAL' || endpoint.source.kind === 'DISCOVERY')) {
        const terms = keywords.map(normalize).filter(Boolean).slice(0, 20).map(term => '"' + term + '"').join(' OR ');
        const site = endpoint.source.kind === 'INTERNATIONAL' ? 'site:' + new URL(endpoint.source.site).hostname.replace(/^www\./, '') + ' ' : '';
        url.searchParams.set('q', site + '(' + terms + ')' + (site ? ' ' + economyQuery : ''));
      }
      const response = await fetch(url, { dispatcher: client, signal: AbortSignal.timeout(feedTimeout), headers });
      if (response.status !== 304) {
        if (!response.ok) {
          await response.body?.cancel();
          throw new Error('HTTP ' + response.status);
        }
        const stream = response.body?.getReader();
        const chunks: Uint8Array[] = [];
        let length = 0;
        if (stream) {
          for (;;) {
            const chunk = await stream.read();
            if (chunk.done) break;
            length += chunk.value.byteLength;
            if (length > maxResponseBytes) {
              await stream.cancel();
              throw new Error('حجم خوراک از حد مجاز بیشتر است');
            }
            chunks.push(chunk.value);
          }
        }
        const body = Buffer.concat(chunks).toString('utf-8');
        if (endpoint.adapter === 'trends') {
          for (const trend of parseTrends(body)) {
            const data = { ...trend, mode, region: endpoint.collection };
            await this.db.trend.upsert({
              where: { mode_region_term_publishedAt: { mode, region: data.region, term: data.term, publishedAt: data.publishedAt } },
              create: data, update: data,
            });
          }
        } else {
          const items = endpoint.adapter === 'telegram'
            ? parseTelegram(body, new URL(endpoint.source.site).pathname.slice(1))
            : parseRss(body, endpoint.adapter === 'google');
          for (const report of items.slice(0, maxFeedItems)) {
            // International feeds carry general world economy news; Iran relevance only affects ranking.
            if (broadPublisherFeeds.has(endpoint.id) && !isEconomic(report.title + ' ' + report.summary)) continue;
            if (endpoint.source.kind === 'INTERNATIONAL' && endpoint.adapter === 'google' &&
              !publisherHost(report.publisherUrl, endpoint.source)) continue;
            if (endpoint.source.kind === 'DISCOVERY') {
              if (!matchesTerms(report.title + ' ' + report.summary, keywords)) continue;
            }
            // World headlines: keep only economic items that also relate to Iran and its surroundings.
            if (endpoint.source.kind === 'WORLD' && !(matchesTerms(report.title + ' ' + report.summary, wireKeywords.concat('Iranian', 'Hormouz'))
              && /econom|financ|inflation|bank|market|oil|gas\b|currency|trade|tariff|sanction|price/i.test(report.title + ' ' + report.summary))) continue;
            if (endpoint.adapter === 'google') {
              const publisher = sources.find(source => ['LOCAL', 'INTERNATIONAL'].includes(source.kind) &&
                publisherHost(report.publisherUrl, source));
              await this.persist(endpoint, report, now, publisher?.id);
              if (publisher) await this.recover(endpoint, report, now, publisher);
            } else if (publisherLink(report.url, endpoint.source)) await this.persist(endpoint, report, now);
          }
        }
      }
      await this.db.endpoint.update({
        where: { id: endpoint.id },
        data: {
          lastAttempt: now, lastSuccess: now, health: 'OK', error: null,
          etag: response.status === 304 ? endpoint.etag : response.headers.get('etag'),
          modified: response.status === 304 ? endpoint.modified : response.headers.get('last-modified'),
        },
      });
    } catch (error) {
      const description = error instanceof Error ? error.message : 'خطای دریافت خوراک';
      const cause = error instanceof Error && error.cause instanceof Error ? ' · ' + error.cause.message : '';
      await this.db.endpoint.update({
        where: { id: endpoint.id }, data: { lastAttempt: now, health: 'ERROR', error: (description + cause).slice(0, 250) },
      });
      this.log.warn(endpoint.id + ' · ' + description + cause);
    }
  }

  private async recover(endpoint: CollectionEndpoint, lead: CollectedReport, now: Date, publisher: typeof sources[number]) {
    const attempts = this.recoveryAttempts.get(publisher.id) ?? 0;
    if (attempts >= publisherRecovery.perPublisher ||
      [...this.recoveryAttempts.values()].reduce((total, count) => total + count, 0) >= publisherRecovery.perPass ||
      !lead.publishedAt || now.getTime() - lead.publishedAt.getTime() > publisherRecovery.maxAgeHours * 3_600_000 ||
      lead.publishedAt > now || !await this.db.source.count({ where: { id: publisher.id, enabled: true } })) return;
    const known = await this.db.report.findMany({
      where: { mode, sourceId: publisher.id, ...directWire,
        sortAt: { gte: new Date(lead.publishedAt.getTime() - publisherRecovery.matchWindowHours * 3_600_000) } },
      orderBy: { sortAt: 'desc' }, take: 180, select: { title: true },
    });
    if (known.some(item => normalize(item.title) === normalize(lead.title))) return;
    this.recoveryAttempts.set(publisher.id, attempts + 1);
    const accepts = (url: string) => publisherLink(url, publisher);
    const read = (url: string) => verifiedPublisherPage(url, lead.title, accepts, AbortSignal.timeout(5500));
    const linkedPage = await read(lead.url);
    const links = linkedPage ? undefined : (await this.sectionLinks(publisher))?.get(normalize(lead.title));
    const page = linkedPage ?? (links?.size === 1 ? await read([...links][0]) : null);
    if (!page || !(page.summary || page.text) ||
      !isEconomic(lead.title + ' ' + page.summary + ' ' + page.text.slice(0, 400)) ||
      (Number.isFinite(page.publishedAt) && Math.abs(page.publishedAt - lead.publishedAt.getTime()) > publisherRecovery.matchWindowHours * 3_600_000)) return;
    const publishedAt = Number.isFinite(page.publishedAt) ? new Date(page.publishedAt) : lead.publishedAt;
    if (publishedAt > now || now.getTime() - publishedAt.getTime() > publisherRecovery.maxAgeHours * 3_600_000) return;
    await this.persist({ ...endpoint, sourceId: publisher.id, collection: 'feed', section: 'economy' }, {
      ...lead, via: publisherVia, url: page.url, publishedAt, summary: page.summary, text: page.text,
      imageUrl: page.imageUrl, media: [], section: [], breaking: false, attributedUrls: [],
    }, now);
  }

  private sectionLinks(publisher: typeof sources[number]) {
    const section = publisherSections[publisher.id];
    if (!section) return undefined;
    const loaded = this.sections.get(publisher.id) ??
      publicMedia(section, 'article', AbortSignal.timeout(5500), url => publisherHost(url.href, publisher))
        .then(page => publisherSectionLinks(page.data.toString(), page.url, url => publisherLink(url, publisher)))
        .catch(() => new Map<string, Set<string>>());
    this.sections.set(publisher.id, loaded);
    return loaded;
  }

  private async persist(endpoint: CollectionEndpoint, input: CollectedReport, observedAt: Date, publisherId?: string) {
    await this.db.$transaction(async tx => {
      // Collection queues can discover the same publisher at the same time.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'newsroom-collection'}))`;
      const incomingUrl = canonicalUrl(input.url);
      const headline = normalize(input.title);
      const google = input.via === googleVia;
      let sourceId = publisherId ?? endpoint.sourceId;
      if (google && !publisherId && ['WORLD', 'DISCOVERY'].includes(endpoint.source.kind) && input.publisherUrl) {
        const publisherHost = new URL(input.publisherUrl).hostname.replace(/^www\./, '');
        sourceId = 'publisher:' + publisherHost;
        await tx.source.upsert({
          where: { id: sourceId },
          create: { id: sourceId, name: input.publisher || publisherHost, kind: endpoint.source.kind, site: input.publisherUrl, color: 'gray' },
          update: {},
        });
      }
      const externalId = google ? 'google:' + incomingUrl : endpoint.adapter === 'telegram' ? input.externalId : incomingUrl;
      const exact = await tx.report.findUnique({ where: { mode_sourceId_externalId: { mode, sourceId, externalId } } }) ??
        (google ? await tx.report.findFirst({ where: { mode, sourceId, externalId: incomingUrl, via: googleVia } }) : null);
      // Search feeds have opaque URLs. Reconcile an exact title only within its actual publisher.
      const candidate = !google && !exact && headline.length >= 16
        ? (await tx.report.findMany({
          where: { mode, sourceId, sortAt: { gte: new Date((input.publishedAt ?? observedAt).getTime() - 48 * 3_600_000) } },
          orderBy: { sortAt: 'desc' }, take: 180,
        })).find(item => normalize(item.title) === headline &&
          (item.via === googleVia ? !item.externalId.startsWith('google:') : item.via === publisherVia || input.via === publisherVia) &&
          Math.abs(item.sortAt.getTime() - (input.publishedAt ?? observedAt).getTime()) < 48 * 3_600_000)
        : undefined;
      const existing = exact ?? candidate;
      const preferIncoming = !existing || existing.via !== 'RSS' || input.via === 'RSS';
      const title = preferIncoming ? input.title : existing.title;
      const trustedExisting = !google && existing?.via === googleVia ? undefined : existing;
      const savedCapture = existing && !google ? await tx.sourceCapture.findUnique({ where: { reportId: existing.id }, select: { status: true, fingerprint: true } }) : null;
      const preserve = Boolean(savedCapture?.fingerprint && existing?.text && (savedCapture.status === 'complete' || existing.text.length >= input.text.length));
      const summary = (preserve && existing?.summary) || (preferIncoming && input.summary) || trustedExisting?.summary || (!preferIncoming ? input.summary : '') || '';
      const text = (preserve && existing?.text) || (preferIncoming && input.text) || trustedExisting?.text || (!preferIncoming ? input.text : '') || '';
      const publishedAt = preferIncoming && input.publishedAt || existing?.publishedAt || null;
      const data = {
        title, summary, text, publishedAt, sortAt: publishedAt ?? existing?.observedAt ?? observedAt,
        url: preferIncoming ? input.url : existing.url, searchable: normalize(title + ' ' + summary + ' ' + text),
        sections: unique([...(existing?.sections ?? []), ...input.section, ...(endpoint.section ? [endpoint.section] : []),
          ...(input.section.some(section => /^(اقتصاد|اقتصادی|economy|business)$/i.test(section)) ? ['economy'] : [])]),
        collections: unique([...(existing?.collections ?? []), google && endpoint.collection === 'feed' ? 'discovery' : endpoint.collection]),
        media: unique([...(existing?.via === googleVia && !google ? [] : existing?.media ?? []), ...input.media]),
        language: /[\u0600-\u06ff]/.test(title) ? 'fa' : 'en', via: preferIncoming ? input.via : existing.via,
        imageUrl: (preserve && existing?.imageUrl) || input.imageUrl || (existing?.via !== googleVia ? existing?.imageUrl : null) || null,
        access: text ? 'TEXT' : summary ? 'EXCERPT' : 'HEADLINE',
        sourceBreaking: preferIncoming ? input.breaking : existing.sourceBreaking,
        forwardUrl: input.forwardUrl ?? trustedExisting?.forwardUrl, forwardLabel: input.forwardLabel ?? trustedExisting?.forwardLabel,
        engagementViews: input.engagementViews ?? trustedExisting?.engagementViews,
        attributedUrls: unique([...(trustedExisting?.attributedUrls ?? []), ...input.attributedUrls]),
      };
      if (existing) {
        const changed = existing.title !== title || existing.summary !== summary || existing.text !== text;
        if (changed) await tx.revision.create({
          data: { reportId: existing.id, title: existing.title, summary: existing.summary, text: existing.text, observedAt },
        });
        const updated = await tx.report.update({
          where: { id: existing.id },
          data: { ...data, externalId: preferIncoming && (!google || existing.externalId.startsWith('google:')) ? externalId : existing.externalId,
            ...(changed ? { translation: null } : {}) },
        });
        if (!google && endpoint.adapter !== 'telegram') await queueCapture(tx, updated.id, observedAt);
        if (!google && (!updated.eventId || existing.via === googleVia) && !updated.editorGrouped) await this.group(tx, updated);
        if (!google && (!existing.collections.includes('feed') || existing.via === googleVia) &&
          observedAt.getTime() - existing.observedAt.getTime() < collectionInterval * 2) await this.alert(tx, updated);
      } else {
        const row = await tx.report.create({ data: { ...data, mode, sourceId, externalId, observedAt,
          firstVia: input.via === publisherVia ? googleVia : input.via } });
        if (!google) {
          if (endpoint.adapter !== 'telegram') await queueCapture(tx, row.id, observedAt);
          await this.group(tx, row);
          await this.alert(tx, row);
        }
      }
    }, { timeout: 15_000 });
  }

  private async alert(tx: Transaction, row: { id: string; sourceId: string; searchable: string }) {
    const watches = await tx.watch.findMany({ where: { mode, userId: reviewer } });
    const hits = watches.filter(watch => (!watch.sourceIds.length || watch.sourceIds.includes(row.sourceId)) && matchesTerms(row.searchable, watch.terms));
    if (hits.length) await tx.alert.createMany({ data: hits.map(watch => ({ watchId: watch.id, reportId: row.id })), skipDuplicates: true });
  }

  private async group(tx: Transaction, row: {
    id: string; sourceId: string; title: string; summary: string; sortAt: Date; url: string; forwardUrl: string | null; attributedUrls: string[];
  }) {
    const window = 36 * 3_600_000;
    // International and local reports are grouped separately, matching the two publishing pipelines.
    const international = sources.filter(source => source.kind === 'INTERNATIONAL').map(source => source.id);
    const candidates = await tx.report.findMany({
      where: { mode, ...directWire, id: { not: row.id }, sourceId: international.includes(row.sourceId) ? { in: international } : { notIn: international },
        sortAt: { gte: new Date(row.sortAt.getTime() - window), lte: new Date(row.sortAt.getTime() + window) } },
      orderBy: { sortAt: 'desc' }, take: 240,
    });
    const rowLinks = new Set(row.attributedUrls.map(canonicalUrl));
    const related = candidates.flatMap(item => {
      const href = canonicalUrl(item.url);
      const forwards = row.forwardUrl && canonicalUrl(row.forwardUrl) === href;
      const reverseForward = item.forwardUrl && canonicalUrl(item.forwardUrl) === canonicalUrl(row.url);
      const cited = rowLinks.has(href);
      const reverseCitation = item.attributedUrls.some(url => canonicalUrl(url) === canonicalUrl(row.url));
      const comparison = similarity(row.title + ' ' + row.summary.slice(0, 240), item.title + ' ' + item.summary.slice(0, 240));
      const titleComparison = similarity(row.title, item.title);
      const score = Math.max(comparison.score, titleComparison.score);
      const close = comparison.shared >= 3 && comparison.score >= .32 || titleComparison.shared >= 3 && titleComparison.score >= .43;
      if (!(forwards || reverseForward || cited || reverseCitation || close)) return [];
      const direct = forwards || cited;
      const reverse = reverseForward || reverseCitation;
      const kind = forwards || reverseForward ? 'FORWARD' : cited || reverseCitation ? 'ATTRIBUTION' : 'SIMILARITY';
      const explanation = kind === 'FORWARD' ? 'پیوند بازنشر در پیام تلگرام' : kind === 'ATTRIBUTION' ? 'پیوند مستقیم در متن منبع' : 'واژه‌های مشترک و زمان انتشار نزدیک';
      return [{ item, fromId: !direct && reverse ? item.id : row.id, toId: !direct && reverse ? row.id : item.id, kind, score, explanation }];
    }).sort((a, b) => Number(b.kind !== 'SIMILARITY') - Number(a.kind !== 'SIMILARITY') || b.score - a.score);
    const best = related[0];
    const eventId = best?.item.eventId ?? (await tx.event.create({
      data: { mode, title: best?.item.title ?? row.title, firstSeen: best && best.item.sortAt < row.sortAt ? best.item.sortAt : row.sortAt },
    })).id;
    if (best && !best.item.eventId && !best.item.editorGrouped) await tx.report.update({ where: { id: best.item.id }, data: { eventId } });
    await tx.report.update({ where: { id: row.id }, data: { eventId } });
    await tx.event.update({ where: { id: eventId }, data: { updatedAt: new Date() } });
    if (related.length) await tx.evidence.createMany({
      data: related.slice(0, 12).map(({ fromId, toId, kind, explanation, score }) => ({ fromId, toId, kind, explanation, score: kind === 'SIMILARITY' ? score : null })),
      skipDuplicates: true,
    });
  }
}
