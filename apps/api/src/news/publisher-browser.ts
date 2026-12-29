import { lookup } from 'node:dns/promises';
import { chromium, type Browser } from 'playwright';
import { isPublicAddress, mediaFetchLimits, parsePublisherPage, publisherBodySelectors, PublisherAccessError, safeTarget } from './public-media';

const hosts = new Set([
  'irna.ir', 'www.irna.ir', 'isna.ir', 'www.isna.ir',
  'tasnimnews.ir', 'www.tasnimnews.ir', 'tasnimnews.com', 'www.tasnimnews.com',
]);
const timeout = 20_000;

export class PublisherBrowser {
  private browser?: Promise<Browser>;
  private slots = 2;
  private readonly waiting: (() => void)[] = [];

  private async launch() {
    const mappings = await Promise.all([...hosts].map(async host => {
      try {
        const addresses = await lookup(host, { all: true });
        if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) return '';
        const { address, family } = addresses.find(result => result.family === 4) ?? addresses[0];
        return 'MAP ' + host + ' ' + (family === 6 ? '[' + address + ']' : address);
      } catch {
        return '';
      }
    }));
    const options = { timeout, args: ['--no-proxy-server', '--host-resolver-rules=' +
      [...mappings.filter(Boolean), 'MAP * ~NOTFOUND'].join(', ')] };
    const browser = await chromium.launch(options).catch(() => chromium.launch({ ...options, channel: 'chrome' }));
    browser.once('disconnected', () => { this.browser = undefined; });
    return browser;
  }

  async close() {
    await this.browser?.then(browser => browser.close()).catch(() => {});
  }

  async read(url: string, headline: string, accepts: (url: string) => boolean) {
    if (!hosts.has(safeTarget(url).hostname) || !accepts(url)) return null;
    if (this.slots > 0) this.slots--;
    else await new Promise<void>(resolve => this.waiting.push(resolve));
    try {
      const browser = await (this.browser ??= this.launch().catch(error => {
        this.browser = undefined;
        throw error;
      }));
      const context = await browser.newContext({ serviceWorkers: 'block' });
      try {
        const page = await context.newPage();
        const session = await context.newCDPSession(page);
        // Check every request, including redirects, before Chromium sends it.
        session.on('Fetch.requestPaused', ({ requestId, request, resourceType }) => {
          let allowed = false;
          try {
            const target = safeTarget(request.url);
            allowed = hosts.has(target.hostname) && target.hostname.replace(/^www\./, '') ===
              new URL(url).hostname.replace(/^www\./, '') &&
              (resourceType === 'Document' ? accepts(target.href) : ['Script', 'XHR', 'Fetch'].includes(resourceType)) &&
              ['GET', 'HEAD'].includes(request.method);
          } catch { /* Deny invalid targets. */ }
          void (allowed ? session.send('Fetch.continueRequest', { requestId }) :
            session.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })).catch(() => {});
        });
        await session.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
        const start = Date.now();
        const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
        if (!response || !accepts(page.url())) return null;
        if ([401, 403, 451].includes(response.status())) throw new PublisherAccessError('Publisher access restricted');
        if (!response.ok()) return null;
        await page.waitForFunction(selectors => Array.from(document.querySelectorAll(selectors)).some(
          element => !!element.textContent?.trim(),
        ), publisherBodySelectors, {
          timeout: Math.max(1, Math.min(3500, timeout - (Date.now() - start))),
        }).catch(() => {});
        const html = Buffer.from(await page.content());
        if (html.length > mediaFetchLimits.articleBytes) return null;
        return parsePublisherPage(html, page.url(), headline, accepts, await response.headerValue('x-robots-tag') ?? '', true);
      } finally {
        await context.close();
      }
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.slots++;
    }
  }
}
