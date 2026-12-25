import type { ComponentType } from 'react';
import { look00 } from './look-00';
import { look01 } from './look-01';
import { useSite, type Category, type FullStory, type Site, type Story } from './site-api';

// Every look provides these two pages from the same data. Add a new one here and in the API's `looks`.
export interface Look {
  Home: ComponentType<{ categories: Category[]; category?: string; stories: Story[]; note?: string }>;
  Article: ComponentType<{ categories: Category[]; story?: FullStory; note?: string }>;
}
const looks: Record<string, Look> = { 'look-00': look00, 'look-01': look01 };
const loading = 'در حال دریافت…';

export function SiteHome({ category }: { category?: string }) {
  const site = useSite<Site>();
  const stories = useSite<Story[]>('/articles' + (category ? '?category=' + encodeURIComponent(category) : ''));
  if (!site.data) return <p>{site.error?.message ?? loading}</p>;
  const { Home } = looks[site.data.look] ?? look01;
  return <Home categories={site.data.categories} category={category} stories={stories.data ?? []}
    note={stories.data?.length ? undefined : stories.error?.message ?? (stories.isPending ? loading : 'هنوز خبری منتشر نشده است.')} />;
}

export function SiteArticle({ id }: { id: string }) {
  const site = useSite<Site>();
  const story = useSite<FullStory>('/articles/' + encodeURIComponent(id));
  if (!site.data) return <p>{site.error?.message ?? loading}</p>;
  const { Article } = looks[site.data.look] ?? look01;
  return <Article categories={site.data.categories} story={story.error ? undefined : story.data} note={story.error?.message ?? (story.isPending ? loading : undefined)} />;
}
