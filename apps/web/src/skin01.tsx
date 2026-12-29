import { ArticleRevisionTime } from './article-revision-time';
import { Link } from '@tanstack/react-router';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowLeft, CalendarDays, Clock3, Search, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Skin } from './site';
import { imageUrl, trySourceImageFallback, storyParams, useSite, type Category, type Story } from './site-api';
import './skin01.css';

const makeFormatter = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', ...options });
const date = makeFormatter({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const day = makeFormatter({ day: 'numeric', month: 'long' });
const clock = makeFormatter({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const count = new Intl.NumberFormat('fa-IR');
const titleOf = (categories: Category[], id?: string) => categories.find(item => item.id === id)?.title;
const wrap = 'mx-auto w-full max-w-[1256px] px-4 sm:px-8';
const button = 'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border border-[var(--gd-line)] px-3 text-sm font-bold hover:bg-[var(--gd-paper)]';
const topical = 'text-sm font-extrabold text-[var(--gd-rust)]';

function Gem({ size = 24 }: { size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path transform="rotate(12 12 12)" d="M2 9 6.5 4h11L22 9 12 21 2 9Zm0 0h20M9.5 4 7.5 9 12 21 16.5 9l-2-5" />
  </svg>;
}

function Brand({ footer = false }: { footer?: boolean }) {
  return <span className={footer ? 'text-[var(--gd-gold)]' : 'text-[var(--gd-rust)]'}><Gem size={footer ? 28 : 36} /></span>;
}

function normalize(value: string) {
  return value.trim().toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\s]+/g, ' ');
}

function SearchControl({ categories }: { categories: Category[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  return <Dialog.Root open={open} onOpenChange={value => { setOpen(value); if (value) setQuery(''); }}>
    <Dialog.Trigger className={button} aria-label="جست‌وجوی اخبار">
      <Search size={18} aria-hidden="true" /><span className="hidden sm:inline">جست‌وجو</span>
    </Dialog.Trigger>
    {open && <SearchPanel categories={categories} query={query} setQuery={setQuery} close={() => setOpen(false)} />}
  </Dialog.Root>;
}

function SearchPanel({ categories, query, setQuery, close }: { categories: Category[]; query: string; setQuery: (value: string) => void; close: () => void }) {
  const feed = useSite<Story[]>('/articles');
  const input = useRef<HTMLInputElement>(null);
  const term = normalize(query);
  const results = (feed.data ?? []).filter(story => normalize(`${story.headline} ${story.lead} ${titleOf(categories, story.category) ?? ''}`).includes(term));
  return <Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-[80] bg-[#131d29]/70" />
    <Dialog.Content dir="rtl" onOpenAutoFocus={event => { event.preventDefault(); input.current?.focus(); }} className="grandeur fixed inset-x-0 top-[8dvh] z-[81] mx-auto max-h-[84dvh] w-[min(42rem,calc(100%-2rem))] overflow-auto rounded-lg bg-white p-5 shadow-xl sm:p-8">
      <div className="flex items-center justify-between gap-4">
        <Dialog.Title className="text-2xl font-black">جست‌وجوی اخبار</Dialog.Title>
        <Dialog.Close className={button} aria-label="بستن"><X size={19} aria-hidden="true" /></Dialog.Close>
      </div>
      <Dialog.Description className="mt-2 text-sm text-[var(--gd-muted)]">در تازه‌ترین خبرهای منتشرشده جست‌وجو کنید.</Dialog.Description>
      <label className="mt-4 block text-sm font-bold" htmlFor="gd-search">عنوان یا موضوع خبر</label>
      <input ref={input} id="gd-search" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="مثلاً تورم یا مسکن" className="mt-2 min-h-11 w-full rounded-md border border-[var(--gd-line)] bg-[var(--gd-paper)] px-3 text-base" />
      <p role="status" className="mt-4 text-sm text-[var(--gd-muted)]">{feed.isPending ? 'در حال دریافت خبرها…' : !feed.data && feed.error ? feed.error.message : results.length ? `${count.format(results.length)} خبر` : 'خبری پیدا نشد.'}</p>
      <ul className="mt-2 divide-y divide-[var(--gd-line)]">
        {results.map(story => <li key={story.id}><Link to="/$section/$slug" params={storyParams(story)} onClick={close} className="flex min-h-11 items-center py-2 text-sm font-bold hover:text-[var(--gd-rust)]"><span dir="auto">{story.headline}</span></Link></li>)}
      </ul>
    </Dialog.Content>
  </Dialog.Portal>;
}

function Frame({ categories, category, pageTitle, children }: { categories: Category[]; category?: string; pageTitle: string; children: ReactNode }) {
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.title;
    document.title = pageTitle;
    return () => { document.title = previous; };
  }, [pageTitle]);
  const navClass = (selected: boolean) => `inline-flex min-h-11 items-center border-b-[3px] px-1 text-sm font-bold sm:text-base ${selected ? 'border-[var(--gd-gold)] text-[var(--gd-ink)]' : 'border-transparent text-[var(--gd-muted)] hover:text-[var(--gd-rust)]'}`;
  return <div className="grandeur flex h-dvh flex-col overflow-y-auto bg-[var(--gd-paper)]" dir="rtl" lang="fa">
    <a className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-white focus:p-3" href="#grandeur-main" onClick={() => main.current?.focus()}>رفتن به محتوای اصلی</a>
    <header className="shrink-0 border-y border-[var(--gd-line)] border-t-4 border-t-[var(--gd-ink)] bg-white">
      <div className="border-b border-[var(--gd-line)]">
        <div className={`${wrap} flex min-h-11 items-center justify-between gap-3 text-sm text-[var(--gd-muted)]`}>
          <span className="flex items-center gap-2"><CalendarDays size={16} aria-hidden="true" />{date.format(new Date())}</span>
          <span className="hidden items-center gap-2 sm:flex"><span aria-hidden="true" className="size-1.5 rounded-full bg-[var(--gd-rust)]" />اخبار و تحلیل اقتصاد ایران و جهان</span>
        </div>
      </div>
      <div className={`${wrap} grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 lg:grid-cols-[1fr_auto_1fr]`}>
        <Link to="/" search={{}} aria-label="صفحه نخست" className="my-3 inline-flex min-h-11 w-fit items-center sm:my-5"><Brand /></Link>
        <nav aria-label="بخش‌های خبری" className="col-span-2 row-start-2 flex flex-wrap items-stretch gap-x-3 sm:gap-x-7 lg:col-span-1 lg:row-start-1 lg:h-full">
          <Link to="/" search={{ category: undefined }} activeOptions={{ exact: true, explicitUndefined: true }} className={navClass(!category)}>صفحه نخست</Link>
          {categories.map(item => <Link key={item.id} to="/" search={{ category: item.id }} activeOptions={{ exact: true }}
            className={navClass(category === item.id)} aria-current={category === item.id ? 'location' : undefined}>{item.title}</Link>)}
        </nav>
        <div className="col-start-2 row-start-1 justify-self-end lg:col-start-3"><SearchControl categories={categories} /></div>
      </div>
    </header>
    <main ref={main} tabIndex={-1} id="grandeur-main" className={`${wrap} shrink-0 grow pb-12 pt-6 sm:pt-8`}>{children}</main>
    <footer className="shrink-0 border-t-4 border-[var(--gd-gold)] bg-[var(--gd-ink)] text-white">
      <div className={`${wrap} flex flex-wrap items-center justify-between gap-x-5 gap-y-3 py-5`}>
        <Link to="/" search={{}} aria-label="صفحه نخست" className="flex min-h-11 items-center"><Brand footer /></Link>
        <p className="text-sm text-[#d8dee6]">اخبار و تحلیل اقتصاد ایران و جهان</p>
      </div>
    </footer>
  </div>;
}

function Heading({ title, level = 'h2' }: { title: string; level?: 'h1' | 'h2' }) {
  const Tag = level;
  return <div className="mb-4 flex items-center gap-3">
    <span aria-hidden="true" className="h-6 w-1 rounded-full bg-[var(--gd-gold)]" />
    <Tag data-site-type="section" className="text-xl font-black sm:text-2xl">{title}</Tag>
    <span aria-hidden="true" className="h-px flex-1 bg-[var(--gd-line)]" />
  </div>;
}

function StoryImage({ story, priority = false, cover = false }: { story: Story; priority?: boolean; cover?: boolean }) {
  const url = imageUrl(story);
  const [failed, setFailed] = useState<string>();
  if (!story.hasImage || failed === url) return <div className="gd-art absolute inset-0 overflow-hidden" aria-hidden="true">
    <div className="absolute end-[8%] top-[10%] text-[#d9aa71]/35"><Gem size={cover ? 214 : 112} /></div>
  </div>;
  return <img src={url} alt={story.alt ?? ''} loading={priority ? 'eager' : 'lazy'} onError={event => { if (!trySourceImageFallback(event.currentTarget, story)) setFailed(url); }} className="absolute inset-0 size-full object-cover" />;
}

function Published({ value, full = false }: { value: string; full?: boolean }) {
  const published = new Date(value);
  return <time data-site-type="meta" dateTime={value}>{full && `${day.format(published)}، `}{clock.format(published)}</time>;
}

function Latest({ stories }: { stories: Story[] }) {
  return <aside aria-labelledby="gd-latest" className="border border-[var(--gd-line)] bg-white px-4 sm:px-5">
    <div className="flex min-h-14 items-center border-b border-[var(--gd-line)]">
      <h2 id="gd-latest" className="text-lg font-black">آخرین خبرها</h2>
    </div>
    <ol className="divide-y divide-[var(--gd-line)]">
      {stories.map(story => <li key={story.id}><Link to="/$section/$slug" params={storyParams(story)} className="group grid min-h-[3.7rem] grid-cols-[42px_minmax(0,1fr)] items-start gap-2 py-3 text-sm font-bold leading-6">
        <span className="text-[var(--gd-rust)]"><Published value={story.publishedAt} /></span>
        <span data-site-type="feed" dir="auto" className="group-hover:text-[var(--gd-rust)]">{story.headline}</span>
      </Link></li>)}
    </ol>
  </aside>;
}

function Card({ story, categories }: { story: Story; categories: Category[] }) {
  return <Link to="/$section/$slug" params={storyParams(story)} className="group flex min-w-0 flex-col border border-[var(--gd-line)] bg-white">
    <div className="relative aspect-[1.9] overflow-hidden"><StoryImage story={story} /></div>
    <div className="flex flex-1 flex-col gap-2 px-4 pb-4 pt-3">
      <span className={topical}>{titleOf(categories, story.category) ?? 'اقتصاد'}</span>
      <h3 data-site-type="feed" dir="auto" className="text-lg font-extrabold leading-[1.65] group-hover:text-[var(--gd-rust)]">{story.headline}</h3>
      {story.lead && <p dir="auto" className="line-clamp-2 text-sm leading-6 text-[var(--gd-muted)]">{story.lead}</p>}
      <span className="mt-auto flex items-center gap-1.5 pt-1 text-sm text-[var(--gd-muted)]"><Clock3 size={16} aria-hidden="true" /><Published value={story.publishedAt} full /></span>
    </div>
  </Link>;
}

function CompactStory({ story }: { story: Story }) {
  return <Link to="/$section/$slug" params={storyParams(story)} className="gd-compact-story group grid min-h-16 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border border-[var(--gd-line)] bg-white px-2 py-1 sm:gap-3 sm:px-3">
    <span className="gd-compact-thumbnail relative h-11 w-16 overflow-hidden sm:h-[52px] sm:w-20">
      <StoryImage story={story} />
    </span>
    <span data-site-type="feed" dir="auto" className="line-clamp-2 text-start text-sm font-bold leading-6 group-hover:text-[var(--gd-rust)]">{story.headline}</span>
    <span className="whitespace-nowrap text-xs text-[var(--gd-muted)]"><Published value={story.publishedAt} /></span>
  </Link>;
}

function Front({ stories, categories, category }: { stories: Story[]; categories: Category[]; category?: string }) {
  const [top, ...rest] = stories;
  if (!top) return null;
  const topCategory = titleOf(categories, top.category);
  const cards = category ? stories : rest.slice(5);
  return <>
    {!category && <div className={`grid gap-5 ${rest.length ? 'lg:grid-cols-[minmax(0,2.34fr)_minmax(0,1fr)]' : ''}`}>
      <Link to="/$section/$slug" params={storyParams(top)} className="group relative isolate flex min-h-[350px] min-w-0 items-end overflow-hidden text-white sm:min-h-[398px]">
        <StoryImage key={top.id} story={top} priority cover />
        <div aria-hidden="true" className="absolute inset-0 bg-linear-to-t from-[#0a1018] from-10% via-[#0a1018]/75 via-44% to-transparent" />
        <div className="relative w-full px-5 pb-6 pt-24 sm:px-8 sm:pb-8">
          {topCategory && <span className="inline-block rounded-sm bg-[var(--gd-gold)] px-2.5 py-1 text-sm font-black text-[var(--gd-ink)]">{topCategory}</span>}
          <h2 data-site-type="hero" dir="auto" className="mt-3 max-w-3xl text-3xl font-black leading-[1.4] sm:text-[42px]">{top.headline}</h2>
          {top.lead && <p dir="auto" className="mt-2 line-clamp-3 max-w-2xl text-sm leading-7 text-[#f0f1f2] sm:text-base">{top.lead}</p>}
          <span className="mt-3 inline-flex items-center gap-2 text-sm font-extrabold text-[#ffbf73] group-hover:underline">مطالعه خبر <ArrowLeft size={17} aria-hidden="true" /></span>
        </div>
      </Link>
      {!!rest.length && <Latest stories={rest.slice(0, 5)} />}
    </div>}
    {!!cards.length && <section aria-label={category ? 'مطالب این بخش' : 'خبرهای دیگر'} className={category ? '' : 'mt-6'}>
      {!category && <div className="relative flex min-h-11 flex-wrap items-start justify-between gap-x-4">
        <div className="min-w-[9rem] flex-1"><Heading title="خبرهای دیگر" /></div>
      </div>}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{cards.slice(0, 3).map(story => <Card key={story.id} story={story} categories={categories} />)}</div>
      {cards.length > 3 && <ul className="mt-4 grid gap-1">
        {cards.slice(3).map(story => <li key={story.id}><CompactStory story={story} /></li>)}
      </ul>}
    </section>}
  </>;
}

function Related({ current }: { current: string }) {
  const stories = useSite<Story[]>('/articles').data?.filter(story => story.id !== current).slice(0, 5);
  return stories?.length ? <Latest stories={stories} /> : null;
}

export const skin01: Skin = {
  Home: ({ categories, category, stories, note, more }) => {
    const title = titleOf(categories, category) ?? (category ? 'خبرهای این بخش' : 'در صدر خبرها');
    return <Frame categories={categories} category={category} pageTitle={category ? title : 'مرجع اخبار اقتصادی'}>
      <Heading title={title} level="h1" />
      {note ? <p role="status" className="border border-[var(--gd-line)] bg-white px-4 py-12 text-center text-[var(--gd-muted)]">{note}</p> : <Front key={category ?? 'home'} stories={stories} categories={categories} category={category} />}
      {more}
    </Frame>;
  },
  Article: ({ categories, story, note }) => <Frame categories={categories} category={story?.category} pageTitle={story?.headline ?? 'خبر'}>
    {!story ? <p role="status" className="border border-[var(--gd-line)] bg-white px-4 py-12 text-center text-[var(--gd-muted)]">{note}</p> : <>
      <Link to="/" search={{}} className={`mb-3 inline-flex min-h-11 items-center gap-2 hover:underline ${topical}`}>صفحه نخست <ArrowLeft size={17} aria-hidden="true" /></Link>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2.34fr)_minmax(0,1fr)]">
        <article className="min-w-0 border border-[var(--gd-line)] bg-white px-5 py-6 sm:p-9">
          <Link to="/" search={{ category: story.category }} className={`inline-flex min-h-11 items-center hover:underline ${topical}`}>{titleOf(categories, story.category) ?? 'اقتصاد'}</Link>
          <h1 data-site-type="headline" dir="auto" className="text-[clamp(1.75rem,4vw,2.75rem)] font-black leading-[1.45]">{story.headline}</h1>
          {story.lead && <p data-site-type="lead" dir="auto" className="mt-3 border-s-4 border-[var(--gd-gold)] ps-3 text-lg font-bold leading-8 text-[var(--gd-muted)]">{story.lead}</p>}
          <span className="mt-4 flex items-center gap-2 text-sm text-[var(--gd-muted)]"><Clock3 size={16} aria-hidden="true" /><Published value={story.publishedAt} full /></span>
          <ArticleRevisionTime value={story.revisedAt} />
          {story.hasImage && <figure className="mt-5">
            <div className="relative aspect-video overflow-hidden"><StoryImage key={story.id} story={story} priority /></div>
            {story.caption && <figcaption dir="auto" className="mt-2 text-sm text-[var(--gd-muted)]">{story.caption}</figcaption>}
          </figure>}
          <div data-site-type="copy" className="mt-5 space-y-4 text-base leading-9 sm:text-lg">
            {story.body.split(/\n+/).filter(Boolean).map((paragraph, index) => <p dir="auto" key={index}>{paragraph}</p>)}
          </div>
          {!!story.sources?.length && <div className="mt-6 border-t border-[var(--gd-line)] pt-3">
            <h2 className="text-base font-black">منبع خبر</h2>
            <ul className="flex flex-wrap gap-x-4">{story.sources.map(source => <li key={source.url}><a href={source.url} target="_blank" rel="noreferrer" className={`inline-flex min-h-11 items-center underline ${topical}`}><span dir="auto">{source.name}</span></a></li>)}</ul>
          </div>}
        </article>
        <Related current={story.id} />
      </div>
    </>}
  </Frame>,
};
