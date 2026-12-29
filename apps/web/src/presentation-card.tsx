import { useRef, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowUpLeft, CircleAlert, Image, LayoutTemplate, Newspaper, Sparkles, Type } from 'lucide-react';
import { articleFormats, defaultPresentation, siteFonts, siteLayouts, type Presentation, type PresentationSettings } from '@newsroom/shared';
import { api, useNewsQuery } from './api';
import { Button, Failure, Modal, Select, useWorkspace, Waiting } from './core';
import { useSiteFont } from './site-typography';
import './presentation-card.css';

const fontLabels: Record<Presentation['font'], string> = {
  'font-default': 'فونت پیش فرض',
  'font-hamshahri': 'فونت همشهری',
  'font-isna': 'فونت ایسنا',
  'font-tasnim': 'فونت تسنیم',
};
const layoutLabels: Record<Presentation['skin'], string> = {
  skin01: 'چیدمان ۰۱', skin00: 'چیدمان ۰۰', skin02: 'چیدمان ۰۲',
};
const formatLabels: Record<Presentation['articleFormat'], string> = {
  evidence: 'انتخاب هوشمند بر اساس شواهد', quick: 'خبر کوتاه', standard: 'گزارش استاندارد', detailed: 'گزارش مفصل',
};
const labels: Record<keyof Presentation, string> = {
  skin: 'چیدمان وب‌سایت', font: 'فونت وب‌سایت', automatic: 'تولید خودکار خبر',
  openingCredit: 'شروع خبر با «به نقل از»', articleFormat: 'قالب تولید خبر', sourceImage: 'استفاده از تصویر منبع',
  archiveIran: 'سقف روزانهٔ بایگانی ایران', archiveWorld: 'سقف روزانهٔ بایگانی جهان', reviewSample: 'درصد نمونهٔ بازبینی',
  generatedImage: 'تولید تصویر با هوش مصنوعی', writingModel: 'مدل تولید خبر', translationModel: 'مدل ترجمه',
};
const settingKeys = Object.keys(labels) as (keyof Presentation)[];

function labelValue(settings: Presentation, key: keyof Presentation) {
  if (key === 'skin') return layoutLabels[settings.skin];
  if (key === 'font') return fontLabels[settings.font];
  if (key === 'articleFormat') return formatLabels[settings.articleFormat];
  const value = settings[key];
  return typeof value === 'boolean' ? (value ? 'روشن' : 'خاموش') : value;
}

function SettingRow({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <label className="presentation-setting">
    <span className="presentation-setting-copy"><strong>{title}</strong><small>{description}</small></span>
    {children}
  </label>;
}

export function PresentationCard() {
  const client = useQueryClient();
  const settings = useNewsQuery<PresentationSettings>('/presentation');
  const [edits, setEdits] = useState<Partial<Presentation>>({});
  const [confirm, setConfirm] = useState(false);
  const notify = useWorkspace(state => state.notify);
  const lastEdited = useRef<HTMLElement | null>(null);
  const actions = useRef<HTMLDivElement>(null);
  const current = settings.data ?? defaultPresentation;
  const selected: Presentation = { ...current, ...edits };
  const fontAvailable = useSiteFont(selected.font);
  const changed = settingKeys.filter(key => selected[key] !== current[key]);
  const canSave = Boolean(settings.data && changed.length);
  const imageAvailable = Boolean(settings.data?.generatedImagesAvailable);

  const save = useMutation({
    mutationFn: (body: Presentation) => api<PresentationSettings>('/presentation', { method: 'PUT', body }),
    onSuccess: data => {
      client.setQueryData(['news', '/presentation'], data);
      setEdits({});
      notify('تغییرات ثبت شد.');
      setConfirm(false);
      requestAnimationFrame(() => lastEdited.current?.focus({ preventScroll: true }));
      void client.invalidateQueries({ queryKey: ['site'] });
      void client.invalidateQueries({ queryKey: ['news'] });
    },
  });

  function set<K extends keyof Presentation>(key: K, value: Presentation[K]) {
    setEdits(previous => {
      const next = { ...previous };
      if (value === current[key]) delete next[key];
      else next[key] = value;
      return next;
    });
  }

  function closeConfirmation() {
    if (save.isPending) return;
    setConfirm(false);
    requestAnimationFrame(() => actions.current?.querySelector('button')?.focus());
  }

  if (settings.isPending) return <Waiting compact />;
  if (settings.isError && !settings.data) return <Failure error={settings.error} retry={settings.refetch} />;

  function toggle(key: 'automatic' | 'openingCredit' | 'sourceImage' | 'generatedImage', description: string, disabled = false) {
    return <SettingRow title={labels[key]} description={description}>
      <input className="presentation-switch" type="checkbox" role="switch" aria-label={labels[key]}
        checked={selected[key]} disabled={disabled} onChange={event => set(key, event.currentTarget.checked)} />
    </SettingRow>;
  }

  function modelSelect(key: 'writingModel' | 'translationModel', description: string) {
    return <SettingRow title={labels[key]} description={description}>
      <Select dir="ltr" aria-label={labels[key]} value={selected[key]} onChange={event => set(key, event.currentTarget.value)}>
        {settings.data?.textModels?.map(model => <option key={model} value={model}>{model}</option>)}
      </Select>
    </SettingRow>;
  }

  return <section className="card presentation-card" aria-labelledby="site-presentation-title">
    <header className="presentation-header">
      <div>
        <span className="presentation-context">وب‌سایت و تحریریه</span>
        <h2 id="site-presentation-title">مجموعهٔ نمایش وب‌سایت</h2>
        <p>چیدمان و فونت سایت را انتخاب کنید و روند تولید خبرهای بعدی را تنظیم کنید.</p>
      </div>
      <a className="presentation-site-link" href="/" target="_blank" rel="noreferrer">دیدن وب‌سایت <ArrowUpLeft size={16} /></a>
    </header>

    <fieldset className="presentation-body" disabled={save.isPending}
      onChangeCapture={event => { lastEdited.current = event.target as HTMLElement; }}>
      <section className="presentation-section" aria-labelledby="layout-title">
        <header className="presentation-section-heading">
          <LayoutTemplate size={21} />
          <div><h3 id="layout-title">چیدمان وب‌سایت</h3><p>نمای صفحهٔ اصلی را انتخاب کنید.</p></div>
        </header>
        <div className="presentation-layouts" role="radiogroup" aria-labelledby="layout-title">
          {siteLayouts.map(skin => <label key={skin} className="presentation-layout">
            <img src={'/skins/' + skin + '.png'} alt="" onError={event => {
              if (!event.currentTarget.src.endsWith('.svg')) event.currentTarget.src = '/skins/' + skin + '.svg';
            }} />
            <span className="presentation-layout-caption">
              <input type="radio" name="site-skin" aria-label={layoutLabels[skin]} checked={selected.skin === skin}
                onChange={() => set('skin', skin)} />
              <strong>{layoutLabels[skin]}</strong>
              {current.skin === skin && <span className="presentation-live">فعال در سایت</span>}
            </span>
          </label>)}
        </div>
      </section>

      <section className="presentation-section presentation-font" aria-labelledby="font-title">
        <div>
          <header className="presentation-section-heading">
            <Type size={21} />
            <div><h3 id="font-title">فونت وب‌سایت</h3><p>نمونهٔ تیتر و متن با انتخاب فونت تغییر می‌کند.</p></div>
          </header>
          <Select aria-labelledby="font-title" value={selected.font}
            onChange={event => set('font', event.currentTarget.value as Presentation['font'])}>
            {siteFonts.map(font => <option value={font} key={font}>{fontLabels[font]}</option>)}
          </Select>
        </div>
        <div className="presentation-font-preview" data-site-font={selected.font}>
          <span className="presentation-preview-label">پیش‌نمایش خبر</span>
          <div className="presentation-type-sample">
            <p data-site-type="headline">تازه‌ترین خبرهای اقتصاد ایران</p>
            <p data-site-type="lead">مروری بر رویدادهای هفته در بازارهای داخلی</p>
            <p data-site-type="copy">گزارش امروز تحریریه، تغییرات بازار و تصمیم‌های تازهٔ اقتصادی را مرور می‌کند.</p>
          </div>
          {fontAvailable === false && <p className="presentation-font-note" role="status">تا زمان افزودن فایل این فونت، متن با وزیرمتن نمایش داده می‌شود.</p>}
        </div>
      </section>

      <section className="presentation-section" aria-labelledby="production-title">
        <header className="presentation-section-heading">
          <Sparkles size={21} />
          <div><h3 id="production-title">تنظیمات تولید محتوا و هوش مصنوعی</h3><p>هر گزینه را به‌طور مستقل برای خبرهای بعدی تنظیم کنید.</p></div>
        </header>
        <div className="presentation-production">
          <section className="presentation-group" aria-labelledby="writing-title">
            <h4 id="writing-title"><Newspaper size={17} /> تولید خبر</h4>
            {toggle('automatic', 'میز خبر می‌تواند گزارش‌های واجد شرایط را خودکار تولید و منتشر کند.')}
            {toggle('openingCredit', 'نام رسانه در ابتدای متن می‌آید. ارجاع به منابع در هر حالت حفظ می‌شود.')}
            <SettingRow title={labels.articleFormat} description="گزارش کامل به شواهد کافی نیاز دارد.">
              <Select aria-label={labels.articleFormat} value={selected.articleFormat}
                onChange={event => set('articleFormat', event.currentTarget.value as Presentation['articleFormat'])}>
                {articleFormats.map(format => <option key={format} value={format}>{formatLabels[format]}</option>)}
              </Select>
            </SettingRow>
          </section>
          <section className="presentation-group" aria-labelledby="image-title">
            <h4 id="image-title"><Image size={17} /> تصاویر خبر</h4>
            {toggle('sourceImage', 'در صورت وجود عکس معتبر، خبر می‌تواند از تصویر منبع استفاده کند.')}
            {toggle('generatedImage', 'در فرم نگارش دبیر، تولید تصویر به‌صورت پیش‌فرض انتخاب می‌شود.',
              !imageAvailable && !selected.generatedImage)}
            {!imageAvailable && <p className="presentation-note"><CircleAlert size={16} />
              ارائه‌دهندهٔ تولید تصویر برای این تنظیم فعال نیست.</p>}
          </section>
          <section className="presentation-group presentation-models" aria-labelledby="models-title">
            <h4 id="models-title"><Sparkles size={17} /> مدل‌های هوش مصنوعی</h4>
            <div>
              {modelSelect('writingModel', 'برای نگارش خودکار و پیش‌نویس‌های دبیر')}
              {modelSelect('translationModel', 'برای ترجمهٔ تیترهای تازه')}
            </div>
          </section>
        </div>
      </section>
      <section className="presentation-section" aria-labelledby="archive-title">
        <h3 id="archive-title">بایگانی و بازبینی</h3>
        {(['archiveIran', 'archiveWorld', 'reviewSample'] as const).map(key => <SettingRow key={key} title={labels[key]}
          description={key === 'reviewSample' ? 'نمونه از گزارش‌های عادی' : 'تعداد رویداد در هر روز تهران'}>
          <input type="number" min={0} max={key === 'reviewSample' ? 100 : 500} step={1}
            value={selected[key] ?? defaultPresentation[key]}
            onChange={event => set(key, Math.max(0, Math.min(key === 'reviewSample' ? 100 : 500, Math.trunc(Number(event.target.value)))))} />
        </SettingRow>)}
      </section>
    </fieldset>

    {canSave && <div className="presentation-footer" ref={actions}>
      <div className="presentation-actions">
        <Button variant="primary" disabled={save.isPending} onClick={() => { save.reset(); setConfirm(true); }}>ثبت تغییرات</Button>
        <Button disabled={save.isPending} onClick={() => {
          setEdits({});
          save.reset();
          lastEdited.current?.focus({ preventScroll: true });
        }}>انصراف از تغییرات</Button>
      </div>
      <p role="status">تغییرات ثبت‌نشده دارید.</p>
    </div>}

    <Modal open={confirm} onOpenChange={open => { if (!open) closeConfirmation(); }}
      title="تأیید تغییرات وب‌سایت"
      description="این تنظیمات می‌توانند بر وب‌سایت اصلی، تولید خبرهای بعدی و هزینهٔ هوش مصنوعی اثر بگذارند. پیش از تأیید، تغییرات را بررسی کنید.">
      <div className="presentation-confirmation">
        <table>
          <thead><tr><th scope="col">تنظیمات</th><th scope="col">وضعیت فعلی</th><th scope="col">وضعیت جدید</th></tr></thead>
          <tbody>{changed.map(key => <tr key={key}><th scope="row">{labels[key]}</th>
            <td><bdi>{labelValue(current, key)}</bdi></td><td><bdi>{labelValue(selected, key)}</bdi></td></tr>)}</tbody>
        </table>
        {save.error && <p className="error-text" role="alert">{save.error.message}</p>}
        <div className="dialog-actions">
          <Button disabled={save.isPending} onClick={closeConfirmation}>انصراف</Button>
          <Button variant="primary" disabled={!canSave || save.isPending} onClick={() => {
            const { skin, font, automatic, openingCredit, articleFormat, sourceImage, generatedImage, writingModel, translationModel,
              archiveIran, archiveWorld, reviewSample } = selected;
            save.mutate({ skin, font, automatic, openingCredit, articleFormat, sourceImage, generatedImage, writingModel, translationModel,
              archiveIran, archiveWorld, reviewSample });
          }}>{save.isPending ? 'در حال ثبت…' : 'تأیید و اعمال تغییرات'}</Button>
        </div>
      </div>
    </Modal>
  </section>;
}
