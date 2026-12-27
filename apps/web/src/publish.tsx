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

export function SkinCard() {
  const client = useQueryClient();
  const site = useSite<Site>();
  const change = useMutation({
    mutationFn: (skin: string) => siteApi('/skin', 'PUT', { skin }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['site'] }),
  });
  return <section className="settings-content">
    <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
      <legend>پوسته وب‌سایت</legend>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', marginBlock: '.5rem' }}>
        {[...site.data?.skins ?? []].sort().map(skin => <label key={skin} style={{ display: 'grid', gap: '.35rem', width: '13rem', padding: '.5rem', borderRadius: '.5rem', cursor: 'pointer', border: '2px solid ' + (site.data?.skin === skin ? '#2f55d4' : '#d5dbe3') }}>
          <img src={'/skins/' + skin + '.png'} alt="" onError={event => { if (!event.currentTarget.src.endsWith('.svg')) event.currentTarget.src = '/skins/' + skin + '.svg'; }} style={{ width: '100%', height: '8rem', objectFit: 'cover', objectPosition: 'top' }} />
          <span><input type="radio" name="site-skin" checked={site.data?.skin === skin} disabled={change.isPending} onChange={() => change.mutate(skin)} /> <bdi dir="ltr">{skin}</bdi></span>
        </label>)}
      </div>
    </fieldset>
    {change.error && <p className="error-text">{change.error.message}</p>}
    <a href="/" target="_blank" rel="noreferrer">دیدن وب‌سایت</a>
  </section>;
}
