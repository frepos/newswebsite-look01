import { Injectable, NotFoundException } from '@nestjs/common';
import type { PolicyItem, PublisherRules, PublisherSummary } from '../../../../packages/shared/src/news-admin';
import { broadPublisherFeeds, defaultKeywords, economyQuery, publisherSections, worldRegions } from './catalog';
import {
  collectionInterval, feedHostConcurrency, feedTimeout, maxFeedItems, maxResponseBytes, publisherRecovery, wireKeywords,
} from './collection';
import { publicUrl } from './content';
import { Database, mode, reviewer } from './database';
import { thresholds, tier } from './editorial-policy';
import { readPresentation } from './presentation-settings';
import { mediaFetchLimits, publisherBodySelectors } from './public-media';
import { captureHostConcurrency, captureInterval, captureRetryMinutes, capturesPerHost, retainedRefreshMinutes } from './source-capture';
import { publisherAliases } from './source-provenance';

const sourceFields = { id: true, name: true, kind: true, site: true, enabled: true } as const;
const endpointFields = { id: true, label: true, url: true, adapter: true, collection: true, section: true, enabled: true } as const;
const persian = new Intl.NumberFormat('fa-IR', { useGrouping: false });
const n = (value: number) => persian.format(value);

function policy(id: string, title: string, description: string, details?: string[]): PolicyItem {
  return { id, title, description, details };
}

@Injectable()
export class PublisherPolicies {
  constructor(private readonly db: Database) {}

  private async keywords(): Promise<string[]> {
    const user = await this.db.user.findUnique({ where: { id: reviewer }, select: { preferences: true } });
    return (user?.preferences as { keywords?: string[] } | null)?.keywords ?? defaultKeywords;
  }

  async shared(): Promise<PolicyItem[]> {
    const [keywords, settings] = await Promise.all([this.keywords(), readPresentation(this.db)]);
    const collectionEnabled = mode === 'live' && process.env.NEWS_COLLECTION !== 'off';
    return [
      policy('collection', 'دریافت خوراک و تلاش مجدد',
        `گردآوری خودکار در این محیط ${collectionEnabled ? 'فعال' : 'غیرفعال'} است. چرخهٔ دریافت هر ${n(collectionInterval / 60_000)} دقیقه اجرا می‌شود. در هر چرخه تا ${n(feedHostConcurrency)} میزبان موازی بررسی می‌شوند. درخواست‌ها برای هر میزبان پشت سر هم انجام می‌شوند و جستجوهای گوگل جداگانه و به‌ترتیب اجرا می‌شوند.`, [
          `مهلت دریافت ${n(feedTimeout / 1000)} ثانیه، سقف پاسخ ${n(maxResponseBytes / 1_000_000)} مگابایت و سقف بررسی ${n(maxFeedItems)} خبر در هر خوراک است.`,
          'پس از خطا وضعیت خوراک ثبت می‌شود و دریافت در چرخهٔ بعد تکرار می‌شود. اگر خوراک تغییری نکرده باشد، پاسخ ۳۰۴ پذیرفته می‌شود.',
        ]),
      policy('rss', 'استخراج از RSS و Atom',
        'عنوان از title، خلاصه از description یا summary و متن از content:encoded یا content خوانده می‌شود. پیوند خبر و عنوان برای پذیرش الزامی‌اند. متن HTML به متن قابل خواندن تبدیل می‌شود.', [
          'زمان از pubDate، published، updated یا dc:date و دسته از category خوانده می‌شود. پیوندهای موجود در متن یا خلاصه نیز ثبت می‌شوند.',
          'اولویت تصویر به‌ترتیب media:thumbnail، media:content، enclosure و اولین تصویر در متن یا توضیح است.',
        ]),
      policy('telegram', 'استخراج از تلگرام',
        'پست‌های پیش‌نمایش عمومی کانال با نام همان کانال و شناسهٔ عددی پذیرفته می‌شوند. اولین سطر قابل استفاده عنوان است، ابتدای متن خلاصه است و متن کاملِ قابل دریافت در گزارش ثبت می‌شود.', [
          'زمان پیام، نام و پیوند منبع بازنشر، بازدید قابل مشاهده و پیوندهای متن ثبت می‌شوند. تصویر از عکس یا بندانگشتی ویدئو خوانده می‌شود.',
        ]),
      policy('discovery', 'جستجو در گوگل نیوز و تشخیص رسانه',
        'نام و پیوند رسانه از فیلد source خوانده می‌شود. برچسب نام رسانه در انتهای عنوان، در صورت تطابق، حذف می‌شود. جستجوی گوگل برای کشف خبر استفاده می‌شود؛ متن و خلاصه از خوراک گوگل وارد نمی‌شوند.', [
          'رسانهٔ شناخته‌شده با دامنهٔ اصلی یا نام مستعار شناسایی می‌شود. در جستجوی عمومی، دامنهٔ تازه می‌تواند به فهرست منابع اضافه شود.',
          `کلیدواژه‌های فعلی جستجوی عمومی ایران: ${keywords.join('، ')}`,
          `کلیدواژه‌های جستجوی ایران برای رسانه‌های بین‌المللی: ${wireKeywords.join('، ')}`,
        ]),
      policy('recovery', 'بازیابی پیوند مستقیم رسانه',
        'برای سرنخ اقتصادی اخیر از رسانه‌های شناخته‌شده، ابتدا پیوند خبر بررسی می‌شود. رسانه‌های دارای صفحهٔ بخش می‌توانند از یک پیوند یکتا با عنوان منطبق در آن صفحه استفاده کنند.', [
          `حداکثر ${n(publisherRecovery.perPublisher)} بررسی برای هر رسانه و ${n(publisherRecovery.perPass)} بررسی در هر چرخهٔ جستجو انجام می‌شود. حداکثر سن سرنخ ${n(publisherRecovery.maxAgeHours)} ساعت است و اختلاف تاریخ بیش از ${n(publisherRecovery.matchWindowHours)} ساعت پذیرفته نمی‌شود.`,
        ]),
      policy('verify', 'اعتبارسنجی صفحه',
        'صفحهٔ نهایی و نشانی ترجیحی باید با رسانه سازگار باشند. عنوان مورد انتظار باید با تیتر صفحه، Open Graph یا JSON-LD همخوان باشد. محدودیت‌های robots، paywall اعلام‌شده و صفحات تأیید دسترسی رعایت می‌شوند.', [
          `مهلت دریافت صفحه و تصویر ${n(mediaFetchLimits.timeoutMs / 1000)} ثانیه و حداکثر تعداد تغییر مسیر ${n(mediaFetchLimits.redirects)} است. دریافت صفحه به HTML عمومی و سقف ${n(mediaFetchLimits.articleBytes / 1_000_000)} مگابایت محدود است.`,
        ]),
      policy('article', 'متن و فرادادهٔ صفحهٔ خبر',
        'متن از بدنهٔ مقاله و در صورت نیاز از عنصر article استخراج می‌شود. دادهٔ articleBody از JSON-LD زمانی اولویت دارد که به‌طور معناداری کامل‌تر باشد. منو، بخش‌های پنهان و پیام‌های تبلیغاتی کنار گذاشته می‌شوند.', [
          `انتخابگرهای بدنه: ${publisherBodySelectors}`,
          'خلاصه از توضیح متا یا بند اول، نویسنده از JSON-LD یا متای author و تاریخ انتشار از article:published_time یا datePublished می‌آید.',
          'عنوان، عنوان فرعی، بخش، کلیدواژه‌ها، زبان، زمان تغییر، روش استخراج و زیرنویس و اعتبار تصویر نیز در صورت وجود ثبت می‌شوند.',
        ]),
      policy('images', 'تصویر صفحه و جایگزین',
        'ترتیب انتخاب در صفحه: og:image:secure_url، سپس og:image، twitter:image و نخستین تصویر داخل article. اگر صفحه تصویر قابل استفاده نداشته باشد، تصویر ثبت‌شدهٔ گزارش برای بایگانی بررسی می‌شود.', [
          `JPEG، PNG و WebP عمومی تا سقف ${n(mediaFetchLimits.imageBytes / 1_048_576)} مِبی‌بایت بررسی می‌شوند و محدودیت‌های نمایش تصویر رعایت می‌شوند.`,
        ]),
      policy('duplicates', 'شناسایی تکرار و نگهداری نسخه‌ها',
        'نشانی‌ها استاندارد می‌شوند و پارامترهای رهگیری حذف می‌شوند. رکوردهای همسان بر اساس منبع و شناسهٔ خبر به‌روزرسانی می‌شوند. در بعضی مسیرها عنوان دقیق و زمان نزدیک برای تطبیق با خبر موجود بررسی می‌شوند. تغییر متن یا تیتر نسخهٔ قبلی را نگه می‌دارد.'),
      policy('capture', 'ثبت صفحه و تلاش مجدد',
        `کارگر ثبت صفحه هر ${n(captureInterval / 1000)} ثانیه کارهای سررسیدشده را بررسی می‌کند، تا ${n(captureHostConcurrency)} میزبان موازی و ${n(capturesPerHost)} کار پیاپی در هر میزبان. نتیجه به‌صورت کامل، ناقص، خلاصه، مسدود یا ناموفق ثبت می‌شود.`, [
          `فاصلهٔ تلاش‌های خودکار پس از نتیجهٔ ناتمام: ${captureRetryMinutes.map(n).join('، ')} دقیقه. پس از آخرین تلاش، زمان‌بندی پایان می‌یابد. سردبیر می‌تواند درخواست ثبت مجدد بدهد.`,
          'متن کامل قبلی با نسخهٔ ناقص جایگزین نمی‌شود. متن، خلاصه یا عنوان موجود در صورت ناقص بودن صفحه همچنان قابل استفاده است.',
        ]),
      policy('archive', 'بایگانی و بازخوانی',
        `سهمیهٔ روزانهٔ انتخاب خبر برای بایگانی در تهران ${n(settings.archiveIran ?? 40)} خبر ایران و ${n(settings.archiveWorld ?? 25)} خبر جهان است. منابع منتخب سردبیر و منابع خبرهای منتشرشده نیز حفظ می‌شوند.`, [
          `در ۲۴ ساعت نخست از مشاهده، صفحهٔ کاملِ منتخب هر ${n(retainedRefreshMinutes)} دقیقه دوباره بررسی می‌شود. HTML و عکس روزهای گذشته برای منابع خارج از بایگانی پاک می‌شوند.`,
        ]),
      policy('editorial', 'شرایط پردازش تحریریه',
        'امتیاز خبر بر اساس ارتباط اقتصادی، اعتبار منبع، تازگی و شواهد محاسبه می‌شود. اعتبار پیوند، کفایت متن و استقلال منابع در تصمیم نگارش یا نگه‌داشتن خبر مؤثرند.', [
          `آستانهٔ امتیاز اولویت پایین ${n(thresholds.low)}، عادی ${n(thresholds.normal)}، بالا ${n(thresholds.high)} و فوری ${n(thresholds.urgent)}.`,
        ]),
    ];
  }

  async directory(): Promise<PublisherSummary[]> {
    return this.db.source.findMany({ select: sourceFields, orderBy: [{ kind: 'asc' }, { name: 'asc' }] });
  }

  async publisher(id: string): Promise<PublisherRules> {
    const source = await this.db.source.findUnique({
      where: { id }, select: { ...sourceFields, endpoints: { select: endpointFields, orderBy: { id: 'asc' } } },
    });
    if (!source) throw new NotFoundException('منبع پیدا نشد.');
    const { kind, endpoints } = source;
    const discovered = id.startsWith('publisher:');
    const publisher = kind === 'LOCAL' || kind === 'INTERNATIONAL';
    const acceptedSites = publisher || kind === 'SOCIAL' ? [source.site, ...(publisherAliases[id] ?? [])].filter(Boolean) : [];
    const rules: PolicyItem[] = [];
    const inherited: string[] = [];
    const unavailable: string[] = [];
    if (publisher) {
      inherited.push('collection', 'verify', 'article', 'images', 'duplicates', 'capture', 'archive', 'editorial');
      rules.push(policy('standard-extraction', 'استخراج از صفحهٔ رسانه',
        'متن، فراداده و تصویر با انتخابگرها و اولویت‌های مشترک صفحهٔ خبر استخراج می‌شوند.'));
      const broad = endpoints.filter(endpoint => broadPublisherFeeds.has(endpoint.id));
      if (endpoints.some(endpoint => endpoint.adapter === 'rss')) inherited.push('rss');
      if (broad.length) rules.push(policy('economic-feed', 'فیلتر خوراک گسترده',
        'از خوراک‌های زیر تنها خبرهایی که مرتبط با اقتصاد تشخیص داده شوند وارد جریان می‌شوند.', broad.map(endpoint => endpoint.label)));
      if (endpoints.some(endpoint => endpoint.adapter === 'google')) {
        inherited.push('discovery', 'recovery');
        rules.push(policy('publisher-search', 'جستجوی محدود به رسانه',
          'نتایج تکمیلی گوگل با دامنهٔ رسانه تطبیق داده می‌شوند. در جستجوی موضوعی ایران، کلیدواژه‌های ایران با جستجوی اقتصادی ترکیب می‌شوند.',
          [economyQuery]));
      }
      if (publisherSections[id]) {
        if (!inherited.includes('recovery')) inherited.push('recovery');
        rules.push(policy('publisher-section', 'صفحهٔ بخش برای بازیابی',
          'اگر سرنخ جستجو پیوند مستقیم قابل تأیید ندهد، پیوندی با عنوان منطبق از این بخش بررسی می‌شود.', [publisherSections[id]]));
      }
    } else if (kind === 'SOCIAL') {
      inherited.push('collection', 'telegram', 'duplicates', 'editorial');
      rules.push(policy('channel', 'شناسایی کانال و پیام',
        'مسیر کانال و شناسهٔ عددی پست معیار پذیرش پیوند است. متن و فراداده مستقیماً از همان پیام استخراج می‌شوند.'));
      unavailable.push('استخراج HTML صفحهٔ خبر و بایگانی صفحهٔ مستقیم رسانه');
    } else if (kind === 'MANUAL') {
      rules.push(policy('manual', 'ثبت دستی', 'سردبیر محتوای گزارش و نشانی آن را وارد می‌کند.'));
      unavailable.push('پایش خوراک، بازیابی و ثبت زمان‌بندی‌شدهٔ صفحهٔ رسانه');
    } else {
      inherited.push('collection', 'discovery', 'duplicates');
      if (discovered) {
        rules.push(policy('discovered', 'رسانهٔ کشف‌شده',
          'نام و دامنهٔ این رسانه از نتیجهٔ جستجو ثبت شده‌اند. خبرها از مسیر جستجوی عمومی و با فیلتر همان مسیر وارد می‌شوند.'));
        unavailable.push('خوراک اختصاصی و ثبت خودکار صفحهٔ خبر');
      } else if (kind === 'WORLD') {
        rules.push(policy('world', 'سرخط‌های جهان', 'خبر باید هم نشانهٔ اقتصادی داشته باشد و هم با ایران یا منطقه مرتبط باشد.', [...worldRegions]));
      } else {
        rules.push(policy('keywords', 'جستجوی عمومی ایران', 'عنوان و خلاصهٔ موجود با کلیدواژه‌های جاری اتاق خبر بررسی می‌شوند. خلاصهٔ خوراک گوگل وارد گزارش نمی‌شود.', await this.keywords()));
      }
      if (!discovered) unavailable.push('استخراج متن و خلاصه از خوراک گوگل');
    }
    if (publisherAliases[id]?.length) rules.push(policy('aliases', 'دامنه‌های جایگزین', 'این نشانی‌ها نیز متعلق به رسانه شناخته می‌شوند.', publisherAliases[id]));
    if (publisher || kind === 'SOCIAL') rules.push(policy('tier', 'ردهٔ اعتبار منبع', 'ردهٔ اعتبار در امتیازدهی تحریریه اثر دارد.', [tier(id)]));
    return { ...source, site: publicUrl(source.site), acceptedSites, rules, inherited, unavailable,
      endpoints: endpoints.map(endpoint => ({ ...endpoint, url: publicUrl(endpoint.url) })) };
  }
}
