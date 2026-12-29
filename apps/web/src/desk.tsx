import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pause, Play, PenLine, Star, Trash2 } from 'lucide-react';
import { api, useNewsQuery, withQuery } from './api';
import { Button, datetime, Empty, Failure, Modal, number, Select, useWorkspace, Waiting } from './core';
import { newsSection, shortId } from './site-api';
import './desk.css';

const states: Record<string, string> = {
  visible: 'روی سایت', queued: 'در صف', working: 'در حال نگارش', published: 'انتشار خودکار', owned: 'در اختیار دبیر',
  held: 'در انتظار شواهد', rejected: 'ردشده', retry: 'تلاش مجدد', failed: 'ناموفق', withdrawn: 'لغو انتشار', deleted: 'حذف‌شده',
};
const actions: Record<string, string> = { ...states, unchanged: 'بدون تغییر', manual: 'انتشار دستی', edit: 'ویرایش', own: 'تحویل به دبیر',
  updated: 'تکمیل خبر', promote: 'تغییر اولویت', delete: 'حذف', withdraw: 'لغو انتشار', publish: 'بازنشر', duplicate: 'تکراری', quality: 'کنترل کیفیت' };
const sections: Record<string, string> = { iran: 'اقتصاد ایران', world: 'اقتصاد جهان' };
const formats: Record<string, string> = { flash: 'خبر کوتاه', article: 'خبر', developing: 'در حال تکمیل' };
const publisherNames: Record<string, string> = { irna: 'ایرنا', isna: 'ایسنا', tasnim: 'تسنیم' };
const failureLabels: Record<string, string> = { figures: 'اعداد', review: 'بازبینی', provider: 'ارائه‌دهنده',
  response: 'پاسخ مدل', evidence: 'شواهد', internal: 'پردازش', other: 'سایر' };
type Capacity = Record<'hourly' | 'daily' | 'calls', { remaining: number; availableAt: string | null }>;
interface Item {
  id: string; category: string; headline: string; format: string; state: string; reason: string; score: number;
  updatedAt: string; dueAt: string; articleId?: string;
  article?: { id: string; format: string; visible: boolean; promoted: boolean; owned: boolean; headline: string; auto: boolean };
  reports: { id: string; source: { name: string }; title: string; tier: string; url: string }[];
}
interface Desk {
  configured: boolean; automatic?: boolean; control?: { paused: boolean; problem?: string; checkedAt?: string; blockedUntil?: string };
  sections: { category: string; daily: number; hourly: number; calls: number; running?: boolean; capacity?: Capacity;
    used: { daily: number; hourly: number; updates: number; calls: number; failures: number; retries: number } }[];
  captures?: Record<string, number>; archive?: { photos: number; photoBytes: number };
  incoming: number; events: number; counts: Record<string, number>; items: Item[]; next?: string;
  nextEvaluationAt?: string | null;
  publishers?: { sourceId: string; incoming: number; complete: number; pending: number;
    incomplete: number; failed: number; successRate: number | null; lastCompleteAt: string | null }[];
  failures?: { counts: Record<string, number>; recent: { id: string; detail: string; createdAt: string }[] };
}
interface Revision {
  id: string; action: string; detail: string; createdAt: string; snapshot?: { headline?: string; lead?: string; body?: string; issues?: string[];
    bodyLength?: number; sourceLength?: number; sourceEvidence?: { reportId: string; quote: string }[] };
}

function History({ id }: { id: string }) {
  const history = useNewsQuery<Revision[]>('/desk/' + id + '/history');
  if (history.isPending) return <Waiting compact />;
  if (history.error) return <Failure error={history.error} retry={history.refetch} />;
  return <div className="desk-history">{history.data.map(item => <details key={item.id}>
    <summary>{datetime(item.createdAt)} · {actions[item.action] ?? item.action} {item.detail}</summary>
    {item.snapshot?.headline && <><strong>{item.snapshot.headline}</strong><p>{item.snapshot.lead}</p><p>{item.snapshot.body}</p></>}
    {item.snapshot?.sourceEvidence && <><p>{number(item.snapshot.bodyLength ?? 0)} نویسه در خبر · {number(item.snapshot.sourceLength ?? 0)} نویسه در منابع</p>
      {item.snapshot.issues?.map(issue => <p dir="auto" key={issue}>{issue}</p>)}
      {item.snapshot.sourceEvidence.map((source, index) => <blockquote dir="auto" key={index}>{source.quote}</blockquote>)}</>}
  </details>)}</div>;
}

export default function EditorialDesk() {
  const [category, setCategory] = useState('');
  const [state, setState] = useState('');
  const [captureHours, setCaptureHours] = useState('24');
  const [pages, setPages] = useState<string[]>([]);
  const [selected, setSelected] = useState<string>();
  const [deleting, setDeleting] = useState<Item>();
  const compose = useWorkspace(s => s.compose);
  const editing = useWorkspace(s => !!s.composition);
  const client = useQueryClient();
  const path = withQuery('/desk', { category, state, cursor: pages.at(-1), captureHours });
  const query = useNewsQuery<Desk>(path, path, true, 30_000);
  const desk = query.data;
  const paused = !!desk?.control?.paused;
  const mutation = useMutation({
    mutationFn: ({ item, action }: { item?: Item; action: string }) => api<{ draftId?: string }>(
      item ? '/desk/' + item.id + '/action' : '/desk/pause',
      { method: 'POST', body: item ? { action, updatedAt: item.updatedAt } : { paused: !paused } }),
    onSuccess: async (result, request) => {
      setDeleting(undefined);
      if (result.draftId && request.action === 'edit') compose([], result.draftId);
      await Promise.all(['news', 'site'].map(key => client.invalidateQueries({ queryKey: [key] })));
    },
    onError: () => { setDeleting(undefined); void query.refetch(); },
  });
  const busy = mutation.isPending;
  const act = (item: Item, action: string) => mutation.mutate({ item, action });
  if (query.isPending) return <Waiting />;
  if (!desk) return <Failure error={query.error!} retry={query.refetch} />;
  return <div className="page-scroll"><div className="wide-page desk">
    <header className="page-heading">
      <div><h1>پنل سردبیری</h1>
        <small>{desk.automatic === false ? 'تولید به درخواست دبیر' : paused ? 'انتشار متوقف است' : 'انتشار فعال است'} · {desk.configured ? 'هوش مصنوعی پیکربندی شده' : 'تنظیمات هوش مصنوعی ناقص است'}
          {desk.control?.checkedAt && ' · آخرین بررسی ' + datetime(desk.control.checkedAt)}</small>
        {desk.nextEvaluationAt && <p className="desk-next">بررسی بعدی حدود {datetime(desk.nextEvaluationAt)}</p>}
      </div>
      <Button disabled={busy || desk.automatic === false} onClick={() => mutation.mutate({ action: 'pause' })}>
        {paused ? <Play size={16} /> : <Pause size={16} />}{paused ? 'ادامه انتشار' : 'توقف انتشار خودکار'}
      </Button>
    </header>
    {desk.control?.problem && <p role="alert" className="error-text">{desk.control.problem} {desk.control.blockedUntil && 'بررسی مجدد ' + datetime(desk.control.blockedUntil)}</p>}
    <div className="desk-stats">
      <section><b>۲۴ ساعت گذشته</b><span>{number(desk.incoming)} گزارش ورودی</span><span>{number(desk.events)} موضوع جدید</span>
        {desk.captures && <small>{number(desk.captures.complete ?? 0)} متن کامل · {number((desk.captures.excerpt ?? 0) + (desk.captures.partial ?? 0))} ناقص · {number(desk.captures.blocked ?? 0)} مسدود</small>}
        {desk.archive && <small>{number(desk.archive.photos)} تصویر بایگانی · {number(Math.round(desk.archive.photoBytes / 1048576))} مگابایت</small>}
      </section>
      {desk.sections.map(lane => {
        const capacity = lane.capacity;
        const limited = capacity && Object.values(capacity).some(item => item.remaining === 0);
        const nextSlot = capacity && Object.values(capacity).map(item => item.availableAt)
          .filter((date): date is string => !!date).sort().at(-1);
        return <section key={lane.category}>
          <b>{sections[lane.category]}{lane.running ? ' · در حال بررسی' : ' · در انتظار چرخه بررسی'}</b>
          <span>انتشار {number(lane.used.daily)} از {number(lane.daily)} · این ساعت {number(lane.used.hourly)} از {number(lane.hourly)}</span>
          <span>درخواست هوش مصنوعی {number(lane.used.calls)} از {number(lane.calls)}</span>
          {capacity && <small>{number(capacity.hourly.remaining)} جای خالی ساعتی · {number(capacity.daily.remaining)} روزانه · {number(capacity.calls.remaining)} درخواست باقی‌مانده</small>}
          {limited && <small>{capacity?.calls.remaining === 0 ? 'سهمیه درخواست تکمیل است' : 'ظرفیت انتشار تکمیل است'}
            {nextSlot && ' · ظرفیت بعدی ' + datetime(nextSlot)}</small>}
          <small>{number(lane.used.updates)} تکمیل · {number(lane.used.failures)} خطا · {number(lane.used.retries)} تلاش مجدد</small>
        </section>;
      })}
    </div>
    {desk.publishers && <section className="card desk-monitor" aria-label="دریافت از رسانه‌ها">
      <div className="desk-filters"><b>دریافت از رسانه‌ها</b>
        <Select aria-label="بازه دریافت" value={captureHours} onChange={event => setCaptureHours(event.target.value)}>
          <option value="24">۲۴ ساعت</option><option value="1">۱ ساعت</option>
        </Select>
      </div>
      <div className="desk-monitor-table"><table>
        <thead><tr>{['رسانه', 'ورودی', 'متن کامل', 'در انتظار', 'ناقص', 'ناموفق', 'موفقیت', 'آخرین متن کامل'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{desk.publishers.map(source => <tr key={source.sourceId}>
          <th scope="row">{publisherNames[source.sourceId] ?? source.sourceId}</th>
          {[source.incoming, source.complete, source.pending, source.incomplete, source.failed].map((value, index) => <td key={index}>{number(value)}</td>)}
          <td>{source.successRate === null ? '—' : number(source.successRate) + '٪'}</td>
          <td>{source.lastCompleteAt ? datetime(source.lastCompleteAt) : '—'}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
    {desk.failures && desk.failures.recent.length > 0 && <details className="card desk-monitor">
      <summary>خطاهای تولید در ۲۴ ساعت گذشته</summary>
      <p>{Object.entries(desk.failures.counts).map(([kind, count]) => (failureLabels[kind] ?? kind) + ' ' + number(count)).join(' · ')}</p>
      <ul>{desk.failures.recent.map(item => <li key={item.id}>{datetime(item.createdAt)} · {item.detail}</li>)}</ul>
    </details>}
    <div className="desk-production-counts" aria-label="آمار وضعیت تولید">
      {['queued', 'working', 'published', 'held', 'rejected', 'failed', 'retry'].map(key =>
        <span key={key}>{states[key]} {number(desk.counts[key] ?? 0)}</span>)}
    </div>
    <div className="desk-filters">
      <Select aria-label="بخش خبری" value={category} onChange={e => { setCategory(e.target.value); setPages([]); }}>
        <option value="">همه بخش‌ها</option>{Object.entries(sections).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </Select>
      <Select aria-label="وضعیت انتشار" value={state} onChange={e => { setState(e.target.value); setPages([]); }}>
        <option value="">همه وضعیت‌ها</option>{Object.entries(states).map(([key, label]) => <option key={key} value={key}>{label} ({number(desk.counts[key] ?? 0)})</option>)}
      </Select>
    </div>
    {(mutation.error || query.error) && <p role="alert" className="error-text">{mutation.error?.message ?? query.error?.message}</p>}
    {!desk.items.length && <Empty title="خبری با این وضعیت وجود ندارد" />}
    <section className="card">{desk.items.map(item => {
      const story = item.article;
      const deleted = item.state === 'deleted';
      const expanded = selected === item.id;
      return <article key={item.id} className="desk-row">
        <div className="desk-meta"><b>{story?.visible ? 'روی سایت' : states[item.state]}</b> · {sections[item.category]} · {formats[story?.format ?? item.format]}
          {story?.visible && ' · ' + (story.owned ? 'در اختیار دبیر' : 'خودکار')}
          {item.score > 0 && ' · امتیاز ' + number(item.score)} · {datetime(item.updatedAt)}
          {story?.promoted && <Star size={14} fill="currentColor" />}
        </div>
        <button className="desk-headline" aria-expanded={expanded} onClick={() => setSelected(expanded ? undefined : item.id)}>
          <bdi dir="auto">{story?.headline ?? item.headline}</bdi>
        </button>
        <p>{story?.visible && !['owned', 'published'].includes(item.state) && 'بررسی تکمیلی · '}{item.reason}{item.state === 'retry' && ' · ' + datetime(item.dueAt)}</p>
        <div className="desk-actions">
          <Button onClick={() => setSelected(expanded ? undefined : item.id)}>{expanded ? 'بستن' : 'منابع و تاریخچه'}</Button>
          {story?.visible && <a href={'/' + newsSection + '/' + shortId(story.id)} target="_blank" rel="noreferrer">دیدن در سایت</a>}
          {!deleted && <>
            <Button disabled={busy || editing} onClick={() => act(item, 'edit')}><PenLine size={14} />{story ? 'ویرایش' : 'نگارش و انتشار دستی'}</Button>
            {story?.auto && !story.owned && <Button disabled={busy} onClick={() => act(item, 'own')}>تحویل به دبیر</Button>}
            {story && <Button disabled={busy} onClick={() => act(item, story.visible ? 'withdraw' : 'publish')}>{story.visible ? 'لغو انتشار' : 'بازنشر'}</Button>}
            {story?.visible && <Button disabled={busy} onClick={() => act(item, 'promote')}>{story.promoted ? 'حذف از صدر' : 'انتقال به صدر'}</Button>}
            {['held', 'retry', 'failed', 'rejected'].includes(item.state) && !story?.owned &&
              <Button disabled={busy} onClick={() => act(item, 'retry')}>بررسی مجدد</Button>}
            <Button disabled={busy || editing} variant="danger" onClick={() => setDeleting(item)}><Trash2 size={14} />حذف</Button>
          </>}
        </div>
        {expanded && <div className="desk-evidence">
          {item.reports.map(report => <a key={report.id} href={report.url} target="_blank" rel="noreferrer">
            {report.source.name} ({report.tier}) · <bdi dir="auto">{report.title}</bdi></a>)}
          <History id={item.id} />
        </div>}
      </article>;
    })}</section>
    <div className="desk-actions">
      {pages.length > 0 && <Button onClick={() => setPages(pages.slice(0, -1))}>صفحه قبل</Button>}
      {desk.next && <Button onClick={() => setPages([...pages, desk.next!])}>صفحه بعد</Button>}
    </div>
    <Modal title="حذف خبر" open={!!deleting} onOpenChange={() => setDeleting(undefined)}>
      <p>«{deleting?.headline}» حذف شود؟ این موضوع دوباره به‌صورت خودکار منتشر نخواهد شد.</p>
      <div className="dialog-actions"><Button onClick={() => setDeleting(undefined)}>انصراف</Button>
        <Button disabled={busy} variant="danger" onClick={() => deleting && act(deleting, 'delete')}>تأیید حذف</Button></div>
    </Modal>
  </div></div>;
}
