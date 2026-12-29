import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import { Eye, RotateCcw } from 'lucide-react';
import { useId, useState } from 'react';
import { assemblePrompt, type NewsPrompt } from '@newsroom/shared';
import { api, useNewsQuery } from './api';
import { Button, Empty, Modal, Waiting } from './core';

const path = '/admin-reference/prompts';
const leaveMessage = 'تغییرات پرامپت ذخیره نشده‌اند. از ویرایش خارج می‌شوید؟';
const formatDate = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tehran' });
const sectionValues = (prompt: NewsPrompt) => Object.fromEntries(prompt.sections.map(section => [section.id, section.text]));

export function NewsAdminPrompts() {
  const query = useNewsQuery<NewsPrompt[]>(path);
  const [selected, setSelected] = useState<string>();
  const [dirty, setDirty] = useState(false);
  useBlocker({ shouldBlockFn: () => dirty && !window.confirm(leaveMessage), enableBeforeUnload: dirty });
  if (!query.data) return query.isError
    ? <Empty title="پرامپت‌ها بارگذاری نشدند" description={query.error.message} action={<Button onClick={() => void query.refetch()}>تلاش مجدد</Button>} />
    : <Waiting />;
  const prompt = query.data.find(item => item.id === selected) ?? query.data[0];
  if (!prompt) return <Empty title="پرامپتی ثبت نشده است" />;
  return <div className="reference-editor-layout">
    <nav className="reference-prompt-menu" aria-label="فهرست پرامپت‌ها">
      {([['text', 'تولید متن'], ['image', 'تولید تصویر']] as const).map(([kind, title]) =>
        <div key={kind}>
          <h2>{title}</h2>
          {query.data.filter(item => item.kind === kind).map(item => (
            <button key={item.id} type="button" aria-current={item.id === prompt.id ? 'true' : undefined}
              onClick={() => {
                if (item.id === prompt.id || (dirty && !window.confirm(leaveMessage))) return;
                setDirty(false);
                setSelected(item.id);
              }}>
              <span>{item.title}</span>{item.updatedAt && <small>ویرایش‌شده</small>}
            </button>
          ))}
        </div>,
      )}
    </nav>
    <PromptEditor key={prompt.id} prompt={prompt} onDirtyChange={setDirty}
      reload={async () => (await query.refetch({ throwOnError: true })).data?.find(item => item.id === prompt.id)} />
  </div>;
}

function PromptEditor({ prompt, onDirtyChange, reload }: {
  prompt: NewsPrompt;
  onDirtyChange: (dirty: boolean) => void;
  reload: () => Promise<NewsPrompt | undefined>;
}) {
  const formId = useId();
  const queryClient = useQueryClient();
  const [baseline, setBaseline] = useState(prompt);
  const [values, setValues] = useState(() => sectionValues(prompt));
  const [notice, setNotice] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [compare, setCompare] = useState(false);
  const [variantIndex, setVariantIndex] = useState(0);
  const dirty = baseline.sections.some(section => section.text !== values[section.id]);
  const stale = baseline.version !== prompt.version;
  const variant = baseline.variants[variantIndex];
  const defaultValues = Object.fromEntries(baseline.sections.map(section => [section.id, section.defaultText]));

  function accept(next: NewsPrompt) {
    setBaseline(next);
    setValues(sectionValues(next));
    onDirtyChange(false);
  }

  const write = useMutation({
    mutationFn: (reset: boolean) => api<NewsPrompt>(path + '/' + prompt.id + (reset ? '/reset' : ''), {
      method: reset ? 'POST' : 'PUT',
      body: reset ? { version: baseline.version } : { version: baseline.version, sections: values },
    }),
    onMutate: () => setNotice(''),
    onSuccess: (saved, reset) => {
      accept(saved);
      queryClient.setQueryData<NewsPrompt[]>(['news', path], current => current?.map(item => item.id === saved.id ? saved : item));
      void queryClient.invalidateQueries({ queryKey: ['news', path] });
      setNotice(reset ? 'پرامپت به پیش‌فرض بازگشت.' : 'پرامپت ذخیره شد و در درخواست‌های بعدی به کار می‌رود.');
    },
  });

  const refresh = useMutation({
    mutationFn: reload,
    onSuccess: next => {
      if (!next) return;
      accept(next);
      write.reset();
      setNotice('آخرین نسخه بارگذاری شد.');
    },
  });
  const busy = write.isPending || refresh.isPending;

  return <form className="reference-prompt" onSubmit={event => {
    event.preventDefault();
    if (dirty && !busy && !stale) write.mutate(false);
  }}>
    <header className="reference-panel reference-editor-header">
      <div className="reference-title-row">
        <h2>{baseline.title}</h2>
        <span className="reference-tag">{baseline.updatedAt ? 'سفارشی' : 'پیش‌فرض'}</span>
      </div>
      <p>{baseline.purpose}</p>
      <p className="reference-input-note"><strong>دادهٔ ورودی</strong> <span>{baseline.input}</span></p>
      {baseline.updatedAt && <small>آخرین تغییر در تهران · <time dateTime={baseline.updatedAt}>{formatDate.format(new Date(baseline.updatedAt))}</time></small>}
    </header>
    {baseline.sections.map(section => {
      const id = formId + '-' + section.id;
      const rows = section.defaultText.length > 240 ? 5 : section.defaultText.length > 90 ? 3 : 2;
      return <div className="reference-panel reference-prompt-box" key={section.id}>
        <div className="reference-box-label">
          <label htmlFor={id}>{section.title}</label>
          <p id={id + '-hint'}>{section.hint}</p>
        </div>
        <textarea id={id} dir="auto" rows={rows} maxLength={8000} aria-describedby={id + '-hint'} value={values[section.id]}
          disabled={busy} onChange={event => {
            const next = { ...values, [section.id]: event.currentTarget.value };
            setValues(next);
            onDirtyChange(baseline.sections.some(section => section.text !== next[section.id]));
            setNotice('');
          }} />
      </div>;
    })}
    <div className="reference-actions reference-panel">
      <div className="reference-action-buttons">
        <Button variant="primary" type="submit" disabled={!dirty || busy || stale}>ذخیرهٔ تغییرات</Button>
        <Button type="button" disabled={!dirty || busy} onClick={() => {
          accept(baseline);
          setNotice('');
          write.reset();
        }}>لغو تغییرات</Button>
        <Button type="button" onClick={() => setShowPreview(true)}><Eye size={16} /> پیش‌نمایش و مقایسه</Button>
        <Button type="button" variant="ghost" disabled={!baseline.updatedAt || busy || stale} onClick={() => {
          if (window.confirm('پرامپت ذخیره‌شده و تغییرات فعلی با پیش‌فرض جایگزین شوند؟')) write.mutate(true);
        }}><RotateCcw size={16} /> بازنشانی به پیش‌فرض</Button>
      </div>
      {dirty && <p className="reference-pending">تغییرات ذخیره نشده‌اند.</p>}
      {notice && <p role="status">{notice}</p>}
      {write.error && <p className="reference-error" role="alert">{write.error.message}</p>}
      {stale && !write.error && <p className="reference-error" role="alert">نسخهٔ تازه‌ای از این پرامپت در سرور ذخیره شده است.</p>}
      {(stale || write.isError) && <Button type="button" disabled={busy} onClick={() => {
        if (!dirty || window.confirm('تغییرات فعلی کنار گذاشته و آخرین نسخه بارگذاری شود؟')) refresh.mutate();
      }}>بارگذاری آخرین نسخه</Button>}
      {refresh.error && <p className="reference-error" role="alert">{refresh.error.message}</p>}
    </div>
    {showPreview && <Modal open onOpenChange={setShowPreview} title={'پیش‌نمایش ' + baseline.title}
      description="نسخهٔ فعلی ویرایشگر با داده‌های نمونه نمایش داده می‌شود.">
      <div className="reference-preview-controls">
        <label>حالت ارسال <select value={variantIndex} onChange={event => setVariantIndex(Number(event.target.value))}>
          {baseline.variants.map((item, index) => <option key={item.title} value={index}>{item.title}</option>)}
        </select></label>
        <label><input type="checkbox" checked={compare} onChange={event => setCompare(event.target.checked)} /> مقایسه با پیش‌فرض</label>
      </div>
      {variant.sampleVariables && <p className="reference-samples">
        {Object.entries(variant.sampleVariables).map(([key, value]) => <code key={key} dir="ltr">{'{{' + key + '}} = ' + value}</code>)}
      </p>}
      <div className={'reference-preview' + (compare ? ' is-comparing' : '')}>
        <div><h3>نسخهٔ فعلی</h3><pre dir="auto">{assemblePrompt(variant, values, variant.sampleVariables)}</pre></div>
        {compare && <div><h3>پیش‌فرض</h3><pre dir="auto">{assemblePrompt(variant, defaultValues, variant.sampleVariables)}</pre></div>}
      </div>
    </Modal>}
  </form>;
}
