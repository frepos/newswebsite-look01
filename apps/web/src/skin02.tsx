import { ArticleRevisionTime } from './article-revision-time';
import { Link, Navigate } from '@tanstack/react-router';
import { useEffect, type ReactNode } from 'react';
import type { Skin } from './site';
import { imageUrl, trySourceImageFallback, storyParams, useSite, type FullStory, type Story } from './site-api';
import './skin02.css';

// A reading edition: no navigation, and local (Iran) coverage only.
const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', ...options });
  return (value: string | Date) => formatter.format(new Date(value));
};
const today = format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const when = format({ day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const number = new Intl.NumberFormat('fa-IR');

function Frame({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => { document.title = title; }, [title]);
  return <div className="skin02" dir="rtl" lang="fa">
    <header>
      <Link to="/" search={{}} aria-label="صفحه نخست" className="s2-gem">
        <svg aria-hidden="true" width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path transform="rotate(12 12 12)" d="M2 9 6.5 4h11L22 9 12 21 2 9Zm0 0h20M9.5 4 7.5 9 12 21 16.5 9l-2-5" />
        </svg>
      </Link>
      <p>{today(new Date())}</p>
    </header>
    <main>{children}</main>
  </div>;
}

function Picture({ story, className }: { story: Story; className: string }) {
  if (!story.hasImage) return null;
  return <img key={story.id} className={className} src={imageUrl(story)} alt={story.alt ?? ''} onError={event => { if (!trySourceImageFallback(event.currentTarget, story)) event.currentTarget.style.display = 'none'; }} />;
}

function Lead({ story }: { story: Story }) {
  // The list carries no body, so the lead story's opening paragraphs are fetched separately.
  const full = useSite<FullStory>('/articles/' + story.id);
  const opening = full.data?.body.split(/\n+/).filter(Boolean).slice(0, 2) ?? [];
  return <article className="s2-lead">
    <time data-site-type="meta" dateTime={story.publishedAt}>{when(story.publishedAt)}</time>
    <h1 data-site-type="hero"><Link to="/$section/$slug" params={storyParams(story)}>{story.headline}</Link></h1>
    <Picture story={story} className="s2-wide" />
    {story.lead && <p className="s2-standfirst">{story.lead}</p>}
    {opening.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
    <Link to="/$section/$slug" params={storyParams(story)} className="s2-more">ادامه خبر ←</Link>
  </article>;
}

const Home: Skin['Home'] = ({ stories, note, more }) => {
  const [top, ...rest] = stories;
  return <Frame title="مرجع اخبار اقتصادی">
    {!top ? <p className="s2-note" role="status">{note}</p> : <>
      <Lead story={top} />
      <ol className="s2-list">{rest.map((story, index) => <li key={story.id}>
        <span className="s2-number" aria-hidden="true">{number.format(index + 2)}</span>
        <div>
          <h2 data-site-type="feed"><Link to="/$section/$slug" params={storyParams(story)}>{story.headline}</Link></h2>
          <p>{story.lead}</p>
          <time dateTime={story.publishedAt}>{when(story.publishedAt)}</time>
        </div>
        <Picture story={story} className="s2-thumb" />
      </li>)}</ol>
    </>}
    {more}
  </Frame>;
}

export const skin02: Skin = {
  Home,
  Article: ({ story, note }) => {
    if (story && story.category !== 'iran') return <Navigate to="/" search={{}} replace />;
    return <Frame title={story?.headline ?? 'خبر'}>
      {!story ? <p className="s2-note" role="status">{note}</p> : <article className="s2-story">
        <time data-site-type="meta" dateTime={story.publishedAt}>{when(story.publishedAt)}</time>
        <ArticleRevisionTime value={story.revisedAt} />
        <h1 data-site-type="headline">{story.headline}</h1>
        {story.lead && <p data-site-type="lead" className="s2-standfirst">{story.lead}</p>}
        <Picture story={story} className="s2-wide" />
        {story.body.split(/\n+/).filter(Boolean).map((paragraph, index) => <p data-site-type="copy" key={index}>{paragraph}</p>)}
        {!!story.sources?.length && <p className="s2-sources">منبع خبر: {story.sources.map((source, index) => <span key={source.url}>{index ? '، ' : ''}<a href={source.url} target="_blank" rel="noreferrer">{source.name}</a></span>)}</p>}
        <Link to="/" search={{}} className="s2-more">بازگشت به صفحه نخست ←</Link>
      </article>}
    </Frame>;
  },
};
