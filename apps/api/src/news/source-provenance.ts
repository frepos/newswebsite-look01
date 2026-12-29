import { hostMatches, publicUrl } from './content';

export const publisherVia = 'Publisher site';
export const googleVia = 'Google News';
export const directWire = { via: { in: ['RSS', 'Telegram', publisherVia] } };

export const publisherAliases: Record<string, string[]> = {
  bbc: ['https://www.bbc.co.uk'],
  tasnim: ['https://www.tasnimnews.com'],
};

type Publisher = { id: string; site: string; kind: string };

export function publisherHost(url: string, source: Publisher) {
  return !!publicUrl(url) && !!source.site &&
    [source.site, ...(publisherAliases[source.id] ?? [])].some(site => hostMatches(url, site));
}

export function publisherLink(url: string, source: Publisher) {
  if (!publicUrl(url) || !source.site) return false;
  if (source.kind === 'SOCIAL') {
    const link = new URL(url);
    const channel = new URL(source.site);
    const path = link.pathname.replace(/^\/s\//, '/');
    return link.hostname === channel.hostname && path.startsWith(channel.pathname + '/') &&
      /^\d+\/?$/.test(path.slice(channel.pathname.length + 1));
  }
  return publisherHost(url, source) && new URL(url).pathname !== '/';
}

export function directReport(item: { via: string; url: string; source: { id: string; site: string; kind: string } }) {
  return directWire.via.in.includes(item.via) && publisherLink(item.url, item.source);
}
