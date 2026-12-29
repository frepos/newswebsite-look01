import { Link } from '@tanstack/react-router';
import { ArrowRight, ExternalLink, Search } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { PolicyItem, PublisherRules, PublisherSummary } from '@newsroom/shared';
import { useNewsQuery } from './api';
import { Button, Empty, Waiting } from './core';
import type { WorkspaceSearch } from './main';
import { NewsAdminPrompts } from './news-admin-prompts';
import './news-admin-reference.css';

const base = '/admin-reference';
const tabs = [['prompts', 'پرامپت‌ها'], ['shared', 'قوانین مشترک'], ['publishers', 'قوانین منابع']] as const;
const kinds: Record<string, string> = {
  LOCAL: 'رسانه‌های ایرانی', INTERNATIONAL: 'رسانه‌های بین‌المللی', SOCIAL: 'کانال‌های اجتماعی',
  DISCOVERY: 'جستجوی ایران', WORLD: 'جستجوی جهان', MANUAL: 'ثبت دستی',
};
const adapters: Record<string, string> = { rss: 'RSS / Atom', google: 'Google News', telegram: 'Telegram' };

function ReferenceLink({ reference, publisher, policy, children, current }: {
  reference: string;
  publisher?: string;
  policy?: string;
  children: ReactNode;
  current?: boolean;
}) {
  return <Link to="/adminpanel/$module" params={{ module: 'news' }}
    search={{ view: 'admin-reference', reference, publisher, policy }} aria-current={current ? 'page' : undefined}>{children}</Link>;
}

function External({ url }: { url: string }) {
  if (!/^https?:\/\//i.test(url)) return null;
  return <a className="reference-external" href={url} dir="ltr" target="_blank" rel="noreferrer">
    <ExternalLink size={13} aria-hidden="true" /><bdi>{url}</bdi>
  </a>;
}

function Loading({ error, retry }: { error: Error | null; retry: () => void }) {
  return error ? <Empty title="اطلاعات بارگذاری نشد" description={error.message}
    action={<Button onClick={retry}>تلاش مجدد</Button>} /> : <Waiting />;
}

function RuleText({ rule }: { rule: PolicyItem }) {
  return <>
    <p>{rule.description}</p>
    {rule.details?.length && <ul>{rule.details.map(detail =>
      <li key={detail} dir="auto">{/^https?:\/\//i.test(detail) ? <External url={detail} /> : detail}</li>,
    )}</ul>}
  </>;
}

function SharedPolicies({ selected }: { selected?: string }) {
  const query = useNewsQuery<PolicyItem[]>(base + '/policies');
  useEffect(() => {
    if (selected && query.data?.some(rule => rule.id === selected)) document.getElementById('news-policy-' + selected)?.scrollIntoView({ block: 'start' });
  }, [selected, query.data]);
  if (!query.data) return <Loading error={query.error} retry={() => void query.refetch()} />;
  return <section className="reference-stack" aria-label="قوانین مشترک">
    {query.data.map(rule => <details key={rule.id + (selected === rule.id ? ':open' : '')} id={'news-policy-' + rule.id}
      open={!selected ? rule.id === 'collection' : rule.id === selected} className="reference-panel reference-policy">
      <summary>{rule.title}</summary>
      <RuleText rule={rule} />
    </details>)}
  </section>;
}

function PublisherDirectory() {
  const query = useNewsQuery<PublisherSummary[]>(base + '/publishers');
  const [term, setTerm] = useState('');
  if (!query.data) return <Loading error={query.error} retry={() => void query.refetch()} />;
  const normalized = term.trim().toLocaleLowerCase();
  const items = query.data.filter(item => [item.name, item.site, item.id].some(value => value.toLocaleLowerCase().includes(normalized)));
  const groups = items.reduce((result, item) => {
    const group = item.id.startsWith('publisher:') ? 'discovered' : item.kind;
    result.set(group, [...(result.get(group) ?? []), item]);
    return result;
  }, new Map<string, PublisherSummary[]>());
  return <section className="reference-stack">
    <label className="reference-directory-search">
      <Search size={17} aria-hidden="true" />
      <input aria-label="جستجوی نام یا دامنهٔ منبع" placeholder="جستجوی نام یا دامنهٔ منبع" type="search" value={term}
        onChange={event => setTerm(event.currentTarget.value)} />
    </label>
    {!items.length && <Empty title="منبعی پیدا نشد" />}
    {['LOCAL', 'INTERNATIONAL', 'SOCIAL', 'DISCOVERY', 'WORLD', 'discovered', 'MANUAL'].filter(group => groups.has(group)).map(group =>
      <section className="reference-panel reference-directory-group" key={group}>
        <h2>{group === 'discovered' ? 'رسانه‌های کشف‌شده' : kinds[group]}</h2>
        <ul>{groups.get(group)!.map(item => <li key={item.id}>
          <ReferenceLink reference="publishers" publisher={item.id}><bdi>{item.name}</bdi></ReferenceLink>
          {!item.enabled && <small>غیرفعال</small>}
        </li>)}</ul>
      </section>,
    )}
  </section>;
}

function PublisherPage({ id }: { id: string }) {
  const query = useNewsQuery<PublisherRules>(base + '/publishers/' + encodeURIComponent(id));
  const shared = useNewsQuery<PolicyItem[]>(base + '/policies');
  const item = query.data;
  return <article className="reference-stack">
    <div className="reference-back"><ReferenceLink reference="publishers"><ArrowRight size={15} /> فهرست منابع</ReferenceLink></div>
    {!item ? <Loading error={query.error} retry={() => void query.refetch()} /> : <>
      <header className="reference-panel reference-publisher-heading">
        <h2><bdi>{item.name}</bdi></h2>
        <p>{kinds[item.kind] ?? item.kind} · {item.enabled ? 'فعال' : 'غیرفعال'}</p>
        <External url={item.site} />
        {!!item.acceptedSites.length && <dl>
          <dt>{item.kind === 'SOCIAL' ? 'مسیر قابل پذیرش کانال' : 'دامنه‌های قابل پذیرش'}</dt>
          <dd>{item.acceptedSites.map(site => <External key={site} url={site} />)}</dd>
        </dl>}
      </header>
      <section className="reference-panel">
        <h3>مسیرهای دریافت</h3>
        {item.endpoints.length ? <ul className="reference-endpoints">
          {item.endpoints.map(endpoint => <li key={endpoint.id}>
            <strong>{endpoint.label}</strong><span dir="auto">{adapters[endpoint.adapter] ?? endpoint.adapter}</span>
            <span dir="auto">{endpoint.section ?? endpoint.collection}</span>
            <span>{endpoint.enabled ? 'فعال' : 'غیرفعال'}</span>
            <External url={endpoint.url} />
          </li>)}
        </ul> : <p>خوراک مستقلی برای این منبع تعریف نشده است.</p>}
      </section>
      {item.rules.map(rule => <section key={rule.id} className="reference-panel">
        <h3>{rule.title}</h3><RuleText rule={rule} />
      </section>)}
      {!!item.inherited.length && <section className="reference-panel">
        <h3>قوانین مشترک قابل اعمال</h3>
        {shared.data ? <ul className="reference-policy-links">{item.inherited.map(key => {
          const rule = shared.data.find(rule => rule.id === key);
          return rule && <li key={key}><ReferenceLink reference="shared" policy={key}>{rule.title}</ReferenceLink></li>;
        })}</ul> : <Loading error={shared.error} retry={() => void shared.refetch()} />}
      </section>}
      {!!item.unavailable.length && <section className="reference-panel">
        <h3>برای این منبع اعمال نمی‌شود</h3><ul>{item.unavailable.map(text => <li key={text}>{text}</li>)}</ul>
      </section>}
    </>}
  </article>;
}

export default function NewsAdminReference({ search }: { search: WorkspaceSearch }) {
  const current = search.reference === 'shared' || search.reference === 'publishers' ? search.reference : 'prompts';
  return <div className="news-admin-reference" dir="rtl">
    <header className="reference-heading"><h1>پرامپت‌ها و قوانین</h1></header>
    <nav className="reference-tabs" aria-label="بخش‌های پرامپت‌ها و قوانین">
      {tabs.map(([key, title]) => <ReferenceLink key={key} reference={key} current={key === current}>{title}</ReferenceLink>)}
    </nav>
    {current === 'prompts' ? <NewsAdminPrompts /> : current === 'shared' ? <SharedPolicies selected={search.policy} />
      : search.publisher ? <PublisherPage key={search.publisher} id={search.publisher} /> : <PublisherDirectory />}
  </div>;
}
