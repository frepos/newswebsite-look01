import { useInfiniteQuery } from '@tanstack/react-query';
import type { ComponentType, ReactNode } from 'react';
import { skin00 } from './skin00';
import { useSiteFont } from './site-typography';
import { skin01 } from './skin01';
import { skin02 } from './skin02';
import { siteApi, useSite, type Category, type FullStory, type Site, type Story } from './site-api';

// Every skin provides these two pages from the same data. Add a new one here and in the API's `skins`.
export interface Skin {
  Home: ComponentType<{ categories: Category[]; category?: string; stories: Story[]; more?: ReactNode; note?: string }>;
  Article: ComponentType<{ categories: Category[]; story?: FullStory; note?: string }>;
}
const skins: Record<string, Skin> = { skin00, skin01, skin02 };
const loading = 'در حال دریافت…';

type StoryPage = { items: Story[]; next: string | null };

export function SiteHome({ category }: { category?: string }) {
  const site = useSite<Site>();
  const font = site.data?.font ?? 'font-default';
  useSiteFont(font);
  const section = site.data?.skin === 'skin02' ? 'iran' : category;
  const stories = useInfiniteQuery({
    queryKey: ['site', 'feed', section], initialPageParam: '', enabled: !!site.data,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams();
      if (section) query.set('category', section);
      if (pageParam) query.set('cursor', pageParam);
      return siteApi<StoryPage>('/feed?' + query);
    },
    getNextPageParam: page => page.next ?? undefined, refetchInterval: 30_000,
  });
  if (!site.data) return <p>{site.error?.message ?? loading}</p>;
  const { Home } = skins[site.data.skin] ?? skin01;
  const rows = stories.data?.pages.flatMap(page => page.items) ?? [];
  const items = [...new Map(rows.map(row => [row.id, row])).values()];
  const more = stories.hasNextPage && <div className="site-more">
    {stories.isFetchNextPageError && <p role="alert">{stories.error.message}</p>}
    <button type="button" disabled={stories.isFetching} onClick={() => void stories.fetchNextPage()}>
      {stories.isFetchingNextPage ? loading : 'خبرهای بیشتر'}
    </button>
  </div>;
  return <div className="site-presentation" data-site-font={font}>
    <Home categories={site.data.categories} category={section} stories={items} more={more}
      note={items.length ? undefined : stories.error?.message ?? (stories.isPending ? loading : 'هنوز خبری منتشر نشده است.')} />
  </div>;
}

export function SiteArticle({ id }: { id: string }) {
  const site = useSite<Site>();
  const font = site.data?.font ?? 'font-default';
  useSiteFont(font);
  const story = useSite<FullStory>('/articles/' + encodeURIComponent(id));
  if (!site.data) return <p>{site.error?.message ?? loading}</p>;
  const { Article } = skins[site.data.skin] ?? skin01;
  return <div className="site-presentation" data-site-font={font}>
    <Article categories={site.data.categories} story={story.error ? undefined : story.data}
      note={story.error?.message ?? (story.isPending ? loading : undefined)} />
  </div>;
}
