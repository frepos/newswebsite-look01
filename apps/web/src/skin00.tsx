import { ArticleRevisionTime } from './article-revision-time';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { Skin } from './site';
import { imageUrl, trySourceImageFallback, storyParams, useSite, type Category, type Story } from './site-api';
import './skin00.css';

const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', ...options });
  return (value: string | Date) => formatter.format(new Date(value));
};
const today = format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const day = format({ day: 'numeric', month: 'long' });
const time = format({ hour: '2-digit', minute: '2-digit' });
const titleOf = (categories: Category[], id?: string) => categories.find(item => item.id === id)?.title;

function Gem() {
  return <svg aria-hidden="true" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path transform="rotate(12 12 12)" d="M2 9 6.5 4h11L22 9 12 21 2 9Zm0 0h20M9.5 4 7.5 9 12 21 16.5 9l-2-5" />
  </svg>;
}

function Frame({ categories, category, children }: { categories: Category[]; category?: string; children: ReactNode }) {
  return <div className="look-1" dir="rtl" lang="fa">
    <a className="l1-skip" href="#l1-main">رفتن به متن</a>
    <div className="l1-date"><div className="l1-wrap">{today(new Date())}</div></div>
    <header><div className="l1-wrap">
      <Link to="/" search={{}} className="l1-name" aria-label="صفحه نخست"><Gem /></Link>
      <nav aria-label="بخش‌ها">
        <Link to="/" search={{}} activeOptions={{ exact: true }} aria-current={category ? undefined : 'page'}>صفحه نخست</Link>
        {categories.map(item => <Link key={item.id} to="/" search={{ category: item.id }} aria-current={category === item.id ? 'page' : undefined}>{item.title}</Link>)}
      </nav>
    </div></header>
    <main id="l1-main" className="l1-wrap">{children}</main>
    <footer><div className="l1-wrap"><Gem /></div></footer>
  </div>;
}

function Heading({ children }: { children: ReactNode }) {
  return <h2 data-site-type="section" className="l1-heading"><span>{children}</span></h2>;
}

function Latest({ stories }: { stories: Story[] }) {
  return <aside className="l1-latest" aria-label="آخرین خبرها">
    <h2>آخرین خبرها</h2>
    <ol>{stories.map(story => <li key={story.id}>
      <Link to="/$section/$slug" params={storyParams(story)}><time dateTime={story.publishedAt}>{time(story.publishedAt)}</time><span>{story.headline}</span></Link>
    </li>)}</ol>
  </aside>;
}

function Card({ story, categories }: { story: Story; categories: Category[] }) {
  return <Link to="/$section/$slug" params={storyParams(story)} className="l1-card">
    {story.hasImage ? <img src={imageUrl(story)} alt={story.alt} loading="lazy" onError={event => trySourceImageFallback(event.currentTarget, story)} /> : <div className="l1-blank" aria-hidden="true">{titleOf(categories, story.category)}</div>}
    <div>
      <b>{titleOf(categories, story.category)}</b>
      <h3 data-site-type="feed">{story.headline}</h3>
      <p>{story.lead}</p>
      <time dateTime={story.publishedAt}>{day(story.publishedAt)}، {time(story.publishedAt)}</time>
    </div>
  </Link>;
}

function Front({ stories, categories, title }: { stories: Story[]; categories: Category[]; title: string }) {
  const [top, ...rest] = stories;
  if (!top) return null;
  return <>
    <Heading>{title}</Heading>
    <div className={rest.length ? 'l1-top' : 'l1-top l1-single'}>
      <Link to="/$section/$slug" params={storyParams(top)} className={top.hasImage ? 'l1-hero' : 'l1-hero l1-plain'}>
        {top.hasImage && <img src={imageUrl(top)} alt={top.alt} onError={event => trySourceImageFallback(event.currentTarget, top)} />}
        <div>
          <b>{titleOf(categories, top.category)}</b>
          <h1 data-site-type="hero">{top.headline}</h1>
          <p>{top.lead}</p>
          <span>ادامه خبر ←</span>
        </div>
      </Link>
      {rest.length > 0 && <Latest stories={rest.slice(0, 5)} />}
    </div>
    {rest.length > 5 && <>
      <Heading>خبرهای دیگر</Heading>
      <div className="l1-grid">{rest.slice(5).map(story => <Card key={story.id} story={story} categories={categories} />)}</div>
    </>}
  </>;
}

// A separate component so the article page can list other stories using the existing endpoint.
function Aside({ current }: { current: string }) {
  const stories = useSite<Story[]>('/articles').data?.filter(story => story.id !== current).slice(0, 6);
  return stories?.length ? <Latest stories={stories} /> : null;
}

export const skin00: Skin = {
  Home: ({ categories, category, stories, note, more }) => <Frame categories={categories} category={category}>
    {note ? <p className="l1-note" role="status">{note}</p> : <Front stories={stories} categories={categories} title={titleOf(categories, category) ?? 'در صدر خبرها'} />}
    {more}
  </Frame>,
  Article: ({ categories, story, note }) => <Frame categories={categories} category={story?.category}>
    {!story ? <p className="l1-note" role="status">{note}</p> : <div className="l1-reading">
      <article>
        <Link to="/" search={{ category: story.category }} className="l1-tag">{titleOf(categories, story.category)}</Link>
        <h1 data-site-type="headline">{story.headline}</h1>
        {story.lead && <p data-site-type="lead" className="l1-standfirst">{story.lead}</p>}
        <time data-site-type="meta" dateTime={story.publishedAt}>{day(story.publishedAt)}، ساعت {time(story.publishedAt)}</time>
        <ArticleRevisionTime value={story.revisedAt} />
        {story.hasImage && <figure><img src={imageUrl(story)} alt={story.alt} onError={event => trySourceImageFallback(event.currentTarget, story)} />{story.caption && <figcaption>{story.caption}</figcaption>}</figure>}
        {story.body.split(/\n+/).map((paragraph, index) => <p data-site-type="copy" key={index}>{paragraph}</p>)}
        {!!story.sources?.length && <p>منبع خبر: {story.sources.map(source => <a key={source.url} href={source.url} target="_blank" rel="noreferrer" className="l1-tag">{source.name}، </a>)}</p>}
      </article>
      <Aside current={story.id} />
    </div>}
  </Frame>,
};
