import type { SourceKind } from '../../../../packages/shared/src';

const google = (query: string) => 'https://news.google.com/rss/search?q=' + encodeURIComponent(query) + '&hl=en-US&gl=US&ceid=US:en';
export const iranQuery = 'Iran OR Iranian OR Tehran OR Hormuz OR ایران OR تهران OR هرمز';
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
  { id: 'ap', name: 'آسوشیتدپرس', kind: 'INTERNATIONAL', site: 'https://apnews.com', color: 'red' },
  { id: 'bbc', name: 'بی‌بی‌سی نیوز', kind: 'INTERNATIONAL', site: 'https://www.bbc.com', color: 'red' },
  { id: 'cnn', name: 'سی‌ان‌ان', kind: 'INTERNATIONAL', site: 'https://www.cnn.com', color: 'red' },
  { id: 'forbes', name: 'فوربز', kind: 'INTERNATIONAL', site: 'https://www.forbes.com', color: 'gray' },
  { id: 'wsj', name: 'وال‌استریت ژورنال', kind: 'INTERNATIONAL', site: 'https://www.wsj.com', color: 'gray' },
  { id: 'ft', name: 'فایننشال تایمز', kind: 'INTERNATIONAL', site: 'https://www.ft.com', color: 'amber' },
  { id: 'nikkei', name: 'نیکی آسیا', kind: 'INTERNATIONAL', site: 'https://asia.nikkei.com', color: 'blue' },
  { id: 'asharq', name: 'اشرق بیزینس', kind: 'INTERNATIONAL', site: 'https://asharqbusiness.com', color: 'green' },
  { id: 'foxbusiness', name: 'فاکس بیزینس', kind: 'INTERNATIONAL', site: 'https://www.foxbusiness.com', color: 'blue' },
  { id: 'google-iran', name: 'Google News · ایران', kind: 'DISCOVERY', site: 'https://news.google.com', color: 'blue' },
  { id: 'google-world', name: 'Google News · جهان', kind: 'WORLD', site: 'https://news.google.com', color: 'blue' },
  { id: 'manual', name: 'ثبت دستی', kind: 'MANUAL', site: '', color: 'gray' },
];

type EndpointConfig = { id: string; sourceId: string; label: string; url: string; adapter: string; collection: string; section?: string };
const rss = (id: string, sourceId: string, label: string, url: string, section?: string): EndpointConfig =>
  ({ id, sourceId, label, url, adapter: 'rss', collection: 'feed', section });
// International search results are limited to economy and finance.
export const economyQuery = '(economy OR economic OR inflation OR "central bank" OR oil OR currency OR trade OR tariffs OR markets)';
const arabicEconomyQuery = '(اقتصاد OR النفط OR التضخم OR "البنك المركزي" OR التجارة OR الأسواق)';
const siteOf = (sourceId: string) => 'site:' + new URL(sources.find(source => source.id === sourceId)!.site).hostname.replace(/^www\./, '');
const search = (id: string, sourceId: string, label: string, url: string): EndpointConfig =>
  ({ id, sourceId, label, url, adapter: 'google', collection: 'discovery', section: 'economy' });

export const publisherSections: Record<string, string> = {
  ft: 'https://www.ft.com/global-economy',
  reuters: 'https://www.reuters.com/markets/',
  ap: 'https://apnews.com/hub/business',
  cnn: 'https://www.cnn.com/business',
  forbes: 'https://www.forbes.com/business/',
  nikkei: 'https://asia.nikkei.com/Economy',
  asharq: 'https://asharqbusiness.com/',
  foxbusiness: 'https://www.foxbusiness.com/economy',
};

export const broadPublisherFeeds = new Set(['ft-middle-east', 'cnbc-economy', 'forbes-business', 'foxbusiness-economy']);

export const endpoints: EndpointConfig[] = [
  rss('irna-economy', 'irna', 'اقتصاد', 'https://www.irna.ir/rss/tp/20', 'economy'),
  rss('isna-economy', 'isna', 'اقتصاد', 'https://www.isna.ir/rss/tp/34', 'economy'),
  rss('tasnim-economy', 'tasnim', 'اقتصاد', 'https://www.tasnimnews.ir/fa/rss/feeds/7/0/0/0', 'economy'),
  { id: 'ecoiran-telegram', sourceId: 'ecoiran', label: 'کانال تلگرام', url: 'https://t.me/s/ecoiran_webtv', adapter: 'telegram', collection: 'feed', section: 'economy' },
  rss('bloomberg-markets', 'bloomberg', 'بازارها', 'https://www.bloomberg.com/feeds/markets/news.rss', 'economy'),
  rss('economist-finance-and-economics', 'economist', 'اقتصاد و مالی', 'https://www.economist.com/finance-and-economics/rss.xml', 'economy'),
  rss('ft-economy', 'ft', 'اقتصاد جهان', 'https://www.ft.com/global-economy?format=rss', 'economy'),
  rss('ft-middle-east', 'ft', 'خاورمیانه', 'https://www.ft.com/middle-east-north-africa?format=rss', 'economy'),
  rss('wsj-economy', 'wsj', 'اقتصاد', 'https://feeds.content.dowjones.io/public/rss/socialeconomyfeed', 'economy'),
  rss('bbc-business', 'bbc', 'اقتصاد', 'https://feeds.bbci.co.uk/news/business/rss.xml', 'economy'),
  rss('cnbc-economy', 'cnbc', 'اقتصاد جهان', 'https://www.cnbc.com/id/100727362/device/rss/rss.html', 'economy'),
  rss('forbes-business', 'forbes', 'کسب‌وکار', 'https://www.forbes.com/business/feed/', 'economy'),
  rss('foxbusiness-economy', 'foxbusiness', 'اقتصاد', 'https://moxie.foxbusiness.com/google-publisher/economy.xml', 'economy'),
  // Publisher-specific searches can help fill gaps in direct collection.
  ...sources.filter(source => source.kind === 'INTERNATIONAL').flatMap(({ id }) => [
    search(id + '-world', id, 'جستجوی تکمیلی اقتصاد جهان', id === 'asharq'
      ? 'https://news.google.com/rss/search?q=' + encodeURIComponent(siteOf(id) + ' ' + arabicEconomyQuery + ' when:2d') + '&hl=ar&gl=AE&ceid=AE:ar'
      : google(siteOf(id) + ' ' + economyQuery + ' when:2d')),
    search(id + '-google', id, 'جستجوی تکمیلی ایران', google(siteOf(id) + ' (' + iranQuery + ') ' + economyQuery)),
  ]),
  { id: 'google-iran', sourceId: 'google-iran', label: 'رسانه‌های دیگر درباره ایران', url: google(iranQuery), adapter: 'google', collection: 'discovery' },
  ...worldRegions.map(region => ({
    id: 'world-' + region, sourceId: 'google-world', label: 'سرخط جهان · ' + region, adapter: 'google', collection: 'world:' + region,
    url: 'https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-' + region + '&gl=' + region + '&ceid=' + region + ':en',
  })),
];
