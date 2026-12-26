import type { ComponentType } from 'react';
import { skin00 } from './skin00';
import { skin01 } from './skin01';
import { skin02 } from './skin02';
import { useSite, type Category, type FullStory, type Site, type Story } from './site-api';

// Every skin provides these two pages from the same data. Add a new one here and in the API's `skins`.
export interface Skin {
  Home: ComponentType<{ categories: Category[]; category?: string; stories: Story[]; note?: string }>;
  Article: ComponentType<{ categories: Category[]; story?: FullStory; note?: string }>;
}
const skins: Record<string, Skin> = { skin00, skin01, skin02 };
const loading = 'در حال دریافت…';

export function SiteHome({ category }: { category?: string }) {
  const site = useSite<Site>();
  const stories = useSite<Story[]>('/articles' + (category ? '?category=' + encodeURIComponent(category) : ''));
  if (!site.data) return <p>{site.error?.message ?? loading}</p>;
  const { Home } = skins[site.data.skin] ?? skin01;
  return <Home categories={site.data.categories} category={category} stories={stories.data ?? []}
    note={stories.data?.length ? undefined : stories.error?.message ?? (stories.isPending ? loading : 'هنوز خبری منتشر نشده است.')} />;
}

export function SiteArticle({ id }: { id: string }) {
  const site = useSite<Site>();
  const story = useSite<FullStory>('/articles/' + encodeURIComponent(id));
  if (!site.data) return <p>{site.error?.message ?? loading}</p>;
  const { Article } = skins[site.data.skin] ?? skin01;
  return <Article categories={site.data.categories} story={story.error ? undefined : story.data} note={story.error?.message ?? (story.isPending ? loading : undefined)} />;
}
