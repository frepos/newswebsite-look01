import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { siteApi, useSite, type Site } from './site-api';

export function PublishControls({ draftId, dirty }: { draftId: string; dirty: boolean }) {
  const client = useQueryClient();
  const site = useSite<Site>();
  const state = useSite<{ published: { category: string } | null }>('/publication/' + draftId);
  const [choice, setChoice] = useState('');
  const published = state.data?.published;
  const category = choice || published?.category || site.data?.categories[0]?.id || '';
  const change = useMutation({
    mutationFn: (method: 'PUT' | 'DELETE') => siteApi('/publication/' + draftId, method, method === 'PUT' ? { category } : undefined),
    onSuccess: () => client.invalidateQueries({ queryKey: ['site'] }),
  });
  return <div className="maker-actions">
    <span role="status">{change.error?.message ?? (dirty ? 'برای انتشار، ابتدا ذخیره کنید' : published ? 'منتشر شده' : 'منتشر نشده')}</span>
    <select aria-label="دسته‌بندی" value={category} onChange={event => setChoice(event.target.value)}>
      {site.data?.categories.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
    </select>
    <button type="button" disabled={dirty || change.isPending || !category} onClick={() => change.mutate('PUT')}>{published ? 'به‌روزرسانی در سایت' : 'انتشار'}</button>
    {published && <button type="button" disabled={change.isPending} onClick={() => change.mutate('DELETE')}>لغو انتشار</button>}
    {published && <a href={'/site/' + draftId} target="_blank" rel="noreferrer">دیدن در سایت</a>}
  </div>;
}

export function LookCard() {
  const client = useQueryClient();
  const site = useSite<Site>();
  const change = useMutation({
    mutationFn: (look: string) => siteApi('/look', 'PUT', { look }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['site'] }),
  });
  return <section className="settings-content">
    <label>ظاهر وب‌سایت<select value={site.data?.look ?? ''} onChange={event => change.mutate(event.target.value)}>
      {site.data?.looks.map((look, index) => <option key={look} value={look}>{'ظاهر ' + (index + 1).toLocaleString('fa-IR')}</option>)}
    </select></label>
    {change.error && <p className="error-text">{change.error.message}</p>}
    <a href="/site" target="_blank" rel="noreferrer">دیدن وب‌سایت</a>
  </section>;
}
