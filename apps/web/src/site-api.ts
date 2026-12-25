import { useQuery } from '@tanstack/react-query';

export interface Category { id: string; title: string }
export interface Site { look: string; looks: string[]; categories: Category[] }
export interface Story { id: string; category: string; headline: string; lead: string; alt: string; caption: string; publishedAt: string; hasImage: boolean; imageUrl?: string | null; sources?: { name: string; url: string }[] }
export interface FullStory extends Story { body: string; updatedAt: string }

export async function siteApi<T>(path = '', method = 'GET', body?: object): Promise<T> {
  const response = await fetch('/api/v1/site' + path, {
    method, body: body && JSON.stringify(body), headers: body && { 'Content-Type': 'application/json' },
  });
  if (!response.ok) throw new Error(response.status === 404 ? 'این خبر پیدا نشد.' : 'ارتباط با سرور برقرار نشد. دوباره تلاش کنید.');
  return response.json();
}
export const useSite = <T,>(path = '') => useQuery({ queryKey: ['site', path], queryFn: () => siteApi<T>(path), refetchInterval: 30_000 });
export const imageUrl = (story: Story) => story.imageUrl || '/api/v1/site/articles/' + story.id + '/image?v=' + encodeURIComponent((story as FullStory).updatedAt ?? story.publishedAt);
