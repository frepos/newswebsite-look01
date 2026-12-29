import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { shortId, siteApi, useSite, type Site } from './site-api';

export function PublishControls({ draftId, dirty }: { draftId: string; dirty: boolean }) {
  const client = useQueryClient();
  const site = useSite<Site>();
  const state = useSite<{ published: { category: string } | null }>('/publication/' + draftId);
  const [choice, setChoice] = useState('');
  const published = state.data?.published;
  const category = choice || published?.category || site.data?.categories[0]?.id || '';
  const change = useMutation({
    mutationFn: (method: 'PUT' | 'DELETE') => siteApi('/publication/' + draftId, method, method === 'PUT' ? { category } : undefined),
    onSuccess: () => Promise.all(['site', 'news'].map(key => client.invalidateQueries({ queryKey: [key] }))),
  });
  return <div className="maker-actions">
    <span role="status">{change.error?.message ?? (dirty ? 'برای انتشار، ابتدا ذخیره کنید' : published ? 'منتشر شده' : 'منتشر نشده')}</span>
    <select aria-label="دسته‌بندی" value={category} onChange={event => setChoice(event.target.value)}>
      {site.data?.categories.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
    </select>
    <button type="button" disabled={dirty || change.isPending || !category} onClick={() => change.mutate('PUT')}>{published ? 'به‌روزرسانی در سایت' : 'انتشار'}</button>
    {published && <button type="button" disabled={change.isPending} onClick={() => change.mutate('DELETE')}>لغو انتشار</button>}
    {published && <a href={'/اخبار-اقتصادی/' + shortId(draftId)} target="_blank" rel="noreferrer">دیدن در سایت</a>}
  </div>;
}
