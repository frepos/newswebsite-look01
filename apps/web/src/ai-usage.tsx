import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Activity, RefreshCw } from 'lucide-react';
import type { AiActivity, AiOutcome, AiTask, AiUsageReport, AiUsageTotals, AiUsageWindow, AiWorkKind } from '@newsroom/shared';
import { useNewsQuery, withQuery } from './api';
import { Button, Empty, Failure, number, Select, useWorkspace, Waiting } from './core';
import { newsSection, shortId } from './site-api';
import './ai-usage.css';

const tasks: Record<AiTask, string> = {
  'desk-review': 'بازبینی تحریریه', 'desk-correction': 'بازنویسی تحریریه',
  translation: 'ترجمهٔ تیتر', draft: 'نگارش به درخواست دبیر', desk: 'نگارش خودکار',
  'image-brief': 'آماده‌سازی توضیح تصویر', 'image-render': 'ساخت تصویر',
};
const work: Record<AiWorkKind, string> = {
  translation: 'ترجمهٔ ذخیره‌شده', draft: 'نسخهٔ پیش‌نویس ذخیره‌شده', image: 'تصویر ذخیره‌شده',
  publication: 'انتشار خودکار', update: 'به‌روزرسانی خبر خودکار',
};
const outcomes: Record<AiOutcome, string> = {
  ok: 'موفق', http: 'خطای HTTP', timeout: 'پایان مهلت', transport: 'خطای ارتباط',
  response: 'پاسخ نامعتبر یا ناقص', pending: 'در جریان', interrupted: 'نتیجه ثبت نشده',
};
const money = new Intl.NumberFormat('fa-IR', {
  style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 8,
});
const calendar = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'short', timeZone: 'Asia/Tehran' });
const dateTime = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Tehran' });
const count = (value: number | null) => value === null ? '—' : number(value);
const usd = (value: number | null) => value === null ? '—' : money.format(value);

function Model({ model, imageModel }: { model: string; imageModel: string | null }) {
  return <span className="ai-usage-model" dir="ltr"><bdi>{model}</bdi>{imageModel && imageModel !== model && <bdi>{imageModel}</bdi>}</span>;
}

function Cost({ totals }: { totals: AiUsageTotals }) {
  return <><bdi>{usd(totals.estimatedUsd)}</bdi>
    {totals.unpriced > 0 && <small>{number(totals.unpriced)} درخواست بدون برآورد</small>}
    {totals.partial > 0 && <small>{number(totals.partial)} برآورد ناقص</small>}</>;
}

function Breakdown({ title, rows }: { title: string; rows: { key: string; label: React.ReactNode; totals: AiUsageTotals }[] }) {
  return <section className="ai-usage-panel">
    <h2>{title}</h2>
    <div className="ai-usage-scroll"><table className="ai-usage-table" aria-label={title}>
      <thead><tr><th scope="col">نام</th><th scope="col">درخواست</th><th scope="col">توکن ورودی</th>
        <th scope="col">توکن خروجی</th><th scope="col">کلِ گزارش‌شده</th><th scope="col">برآورد هزینه</th></tr></thead>
      <tbody>{rows.map(({ key, label, totals }) => <tr key={key}>
        <th scope="row">{label}</th><td>{number(totals.attempts)}</td><td>{count(totals.inputTokens)}</td>
        <td>{count(totals.outputTokens)}</td><td>{count(totals.totalTokens)}</td><td><Cost totals={totals} /></td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}

function DailyUsage({ days }: { days: AiUsageReport['days'] }) {
  const [metric, setMetric] = useState<'attempts' | 'totalTokens'>('attempts');
  const max = Math.max(1, ...days.map(day => day[metric] ?? 0));
  return <section className="ai-usage-panel">
    <div className="ai-usage-heading">
      <h2>مصرف روزانه</h2>
      <Select aria-label="معیار نمودار" value={metric}
        onChange={event => setMetric(event.currentTarget.value === 'totalTokens' ? 'totalTokens' : 'attempts')}>
        <option value="attempts">درخواست‌ها</option><option value="totalTokens">توکن‌های گزارش‌شده</option>
      </Select>
    </div>
    <div className="ai-usage-scroll"><ul className="ai-usage-chart">
      {days.map(day => <li key={day.day}>
        <span>{count(day[metric])}</span>
        <div aria-hidden="true"><i style={{ height: ((day[metric] ?? 0) / max * 100) + '%' }} /></div>
        <time dateTime={day.day}>{calendar.format(new Date(day.day + 'T12:00:00Z'))}</time>
      </li>)}
    </ul></div>
  </section>;
}

function ActivityTarget({ item }: { item: AiActivity }) {
  const compose = useWorkspace(state => state.compose);
  const active = useWorkspace(state => Boolean(state.composition));
  const target = item.target;
  return <>
    {item.work && <small>{work[item.work]}</small>}
    {target?.kind === 'report' && <Link to="/adminpanel/$module" params={{ module: 'news' }}
      search={{ report: target.id }}>باز کردن مطلب</Link>}
    {target?.kind === 'draft' && <button type="button" disabled={active} onClick={() => compose([], target.id)}>باز کردن پیش‌نویس</button>}
    {target?.kind === 'article' && <Link to="/$section/$slug"
      params={{ section: newsSection, slug: shortId(target.id) }}>دیدن خبر</Link>}
    {!target && !item.work && '—'}
  </>;
}

export default function AiUsage() {
  const [window, setWindow] = useState<AiUsageWindow>('7d');
  const [pages, setPages] = useState<string[]>([]);
  const query = useNewsQuery<AiUsageReport>(withQuery('/ai-usage', { window, cursor: pages.at(-1) }));
  const report = query.data;
  const totals = report?.totals;
  const completed = report?.work.reduce((sum, item) => sum + item.count, 0) ?? 0;

  return <div className="ai-usage" dir="rtl">
    <header className="ai-usage-heading">
      <div><h1>مصرف هوش مصنوعی</h1><p>درخواست‌ها، توکن‌ها، هزینهٔ برآوردی و کارهای انجام‌شده در بخش اخبار</p></div>
      <div className="ai-usage-actions">
        <Select aria-label="بازهٔ گزارش" value={window} onChange={event => {
          setWindow(event.currentTarget.value as AiUsageWindow);
          setPages([]);
        }}>
          <option value="24h">۲۴ ساعت گذشته</option><option value="7d">۷ روز گذشته</option><option value="30d">۳۰ روز گذشته</option>
        </Select>
        <Button onClick={() => void query.refetch()} disabled={query.isFetching}><RefreshCw size={16} />به‌روزرسانی</Button>
      </div>
    </header>
    {query.isPending && <Waiting />}
    {query.error && <Failure error={query.error} retry={query.refetch} />}
    {report && totals && <>
      <div className="ai-usage-overview">
        <section className="ai-usage-panel"><h2>درخواست‌ها</h2><strong>{number(totals.attempts)}</strong>
          <small>{number(totals.succeeded)} موفق · {number(totals.failed)} ناموفق</small>
          {totals.pending > 0 && <small>{number(totals.pending)} در جریان</small>}
          {totals.interrupted > 0 && <small>{number(totals.interrupted)} بدون نتیجهٔ ثبت‌شده</small>}
        </section>
        <section className="ai-usage-panel"><h2>توکن‌های گزارش‌شده</h2><strong>{count(totals.totalTokens)}</strong>
          <small>ورودی {count(totals.inputTokens)} · خروجی {count(totals.outputTokens)}</small>
          {totals.missingTokenBreakdown > 0 && <small>{number(totals.missingTokenBreakdown)} درخواست بدون تفکیک کامل</small>}
        </section>
        <section className="ai-usage-panel"><h2>برآورد هزینه به دلار</h2>
          <strong><Cost totals={totals} /></strong>
        </section>
        <section className="ai-usage-panel"><h2>کارهای انجام‌شده</h2><strong>{number(completed)}</strong>
          {report.work.map(item => <small key={item.kind}>{number(item.count)} {work[item.kind]}</small>)}
        </section>
      </div>
      {!totals.attempts && !completed && <Empty title="در این بازه فعالیتی ثبت نشده است." icon={<Activity size={23} />} />}
      {totals.attempts > 0 && <>
        <DailyUsage days={report.days} />
        <div className="ai-usage-breakdowns">
          <Breakdown title="مصرف بر اساس نوع کار" rows={report.tasks.map(row =>
            ({ key: row.task, label: tasks[row.task], totals: row }))} />
          <Breakdown title="مصرف بر اساس مدل" rows={report.models.map(row =>
            ({ key: JSON.stringify([row.model, row.imageModel]), label: <Model {...row} />, totals: row }))} />
        </div>
        <section className="ai-usage-panel">
          <h2>فعالیت اخیر</h2>
          <div className="ai-usage-scroll"><table className="ai-usage-table" aria-label="فعالیت اخیر">
            <thead><tr><th scope="col">زمان تهران</th><th scope="col">نوع کار</th><th scope="col">مدل</th>
              <th scope="col">وضعیت درخواست</th><th scope="col">توکن ورودی</th><th scope="col">توکن خروجی</th>
              <th scope="col">کلِ گزارش‌شده</th><th scope="col">برآورد هزینه</th><th scope="col">کار مرتبط</th></tr></thead>
            <tbody>{report.activity.map(item => <tr key={item.id}>
              <td><time dateTime={item.startedAt}>{dateTime.format(new Date(item.startedAt))}</time></td>
              <th scope="row">{tasks[item.task]}</th>
              <td><Model model={item.reportedModel ?? item.requestedModel} imageModel={item.imageModel} />
                {item.reportedModel && item.reportedModel !== item.requestedModel && <small>مدل درخواستی <bdi>{item.requestedModel}</bdi></small>}</td>
              <td>{outcomes[item.outcome]}{item.outcome === 'http' && item.httpStatus !== null && ' ' + number(item.httpStatus)}
                <small dir="ltr">{item.protocol === 'images' ? 'Images API' : item.protocol === 'chat' ? 'Chat Completions' : 'Responses'}</small></td>
              <td>{count(item.inputTokens)}</td><td>{count(item.outputTokens)}</td><td>{count(item.totalTokens)}</td>
              <td><bdi>{usd(item.estimatedUsd)}</bdi>
                {item.pricing !== 'estimated' && <small>{item.pricing === 'partial' ? 'ناقص' : 'نامشخص'}</small>}</td>
              <td><ActivityTarget item={item} /></td>
            </tr>)}</tbody>
          </table></div>
          {(pages.length > 0 || report.next) && <div className="ai-usage-actions ai-usage-pagination">
            <Button disabled={!pages.length} onClick={() => setPages(pages.slice(0, -1))}>صفحهٔ قبل</Button>
            <Button disabled={!report.next} onClick={() => report.next && setPages([...pages, report.next])}>صفحهٔ بعد</Button>
          </div>}
        </section>
      </>}
    </>}
  </div>;
}
