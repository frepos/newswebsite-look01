import type { SourceKind } from '../../../../packages/shared/src';

const google = (query: string) => 'https://news.google.com/rss/search?q=' + encodeURIComponent(query) + '&hl=en-US&gl=US&ceid=US:en';
export const iranQuery = 'Iran OR Iranian OR Tehran OR Hormuz OR ایران OR تهران OR هرمز';
export const regions = ['IR', 'US', 'GB', 'AE'] as const;
export const worldRegions = ['US', 'GB', 'AE'] as const;
export const defaultKeywords = ['Iran', 'Iranian', 'Iranians', 'Tehran', 'Teheran', 'Hormuz', 'Hormoz', 'ایران', 'ایرانی', 'ایرانیان', 'تهران', 'هرمز', 'تنگه هرمز'];

export const sources: { id: string; name: string; kind: SourceKind; site: string; color: string }[] = [
  { id: 'irna', name: 'ایرنا', kind: 'LOCAL', site: 'https://www.irna.ir', color: 'blue' },
  { id: 'isna', name: 'ایسنا', kind: 'LOCAL', site: 'https://www.isna.ir', color: 'green' },
  { id: 'tasnim', name: 'تسنیم', kind: 'LOCAL', site: 'https://www.tasnimnews.ir', color: 'amber' },
  { id: 'ecoiran', name: 'اکوایران', kind: 'SOCIAL', site: 'https://t.me/ecoiran_webtv', color: 'sky' },
  { id: 'bloomberg', name: 'بلومبرگ', kind: 'INTERNATIONAL', site: 'https://www.bloomberg.com', color: 'violet' },
  { id: 'economist', name: 'اکونومیست', kind: 'INTERNATIONAL', site: 'https://www.economist.com', color: 'red' },
  { id: 'cnbc', name: 'سی‌ان‌بی‌سی', kind: 'INTERNATIONAL', site: 'https://www.cnbc.com', color: 'blue' },
  { id: 'reuters', name: 'رویترز', kind: 'INTERNATIONAL', site: 'https://www.reuters.com', color: 'amber' },
  { id: 'google-iran', name: 'Google News · ایران', kind: 'DISCOVERY', site: 'https://news.google.com', color: 'blue' },
  { id: 'google-world', name: 'Google News · جهان', kind: 'WORLD', site: 'https://news.google.com', color: 'blue' },
  { id: 'manual', name: 'ثبت دستی', kind: 'MANUAL', site: '', color: 'gray' },
];

type EndpointConfig = { id: string; sourceId: string; label: string; url: string; adapter: string; collection: string; section?: string };
const rss = (id: string, sourceId: string, label: string, url: string, section?: string): EndpointConfig =>
  ({ id, sourceId, label, url, adapter: 'rss', collection: 'feed', section });
// International search results are limited to economy and finance.
export const economyQuery = '(economy OR economic OR inflation OR bank OR market OR oil OR currency OR trade)';

export const endpoints: EndpointConfig[] = [
  rss('irna-economy', 'irna', 'اقتصاد', 'https://www.irna.ir/rss/tp/20', 'economy'),
  rss('isna-economy', 'isna', 'اقتصاد', 'https://www.isna.ir/rss/tp/34', 'economy'),
  rss('tasnim-economy', 'tasnim', 'اقتصاد', 'https://www.tasnimnews.ir/fa/rss/feeds/7/0/0/0', 'economy'),
  { id: 'ecoiran-telegram', sourceId: 'ecoiran', label: 'کانال تلگرام', url: 'https://t.me/s/ecoiran_webtv', adapter: 'telegram', collection: 'feed', section: 'economy' },
  rss('bloomberg-markets', 'bloomberg', 'بازارها', 'https://www.bloomberg.com/feeds/markets/news.rss', 'economy'),
  rss('economist-finance-and-economics', 'economist', 'اقتصاد و مالی', 'https://www.economist.com/finance-and-economics/rss.xml', 'economy'),
  ...['bloomberg', 'economist', 'cnbc', 'reuters'].map(sourceId => ({
    id: sourceId + '-google', sourceId, label: 'سرخط‌ها از Google News', adapter: 'google',
    url: google('site:' + new URL(sources.find(source => source.id === sourceId)!.site).hostname.replace(/^www\./, '') + ' (' + iranQuery + ') ' + economyQuery), collection: 'feed', section: 'economy',
  })),
  { id: 'google-iran', sourceId: 'google-iran', label: 'رسانه‌های دیگر درباره ایران', url: google(iranQuery), adapter: 'google', collection: 'discovery' },
  ...worldRegions.map(region => ({
    id: 'world-' + region, sourceId: 'google-world', label: 'سرخط جهان · ' + region, adapter: 'google', collection: 'world:' + region,
    url: 'https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-' + region + '&gl=' + region + '&ceid=' + region + ':en',
  })),
];
