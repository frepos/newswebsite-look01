import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { PrismaClient } from '@prisma/client';

const prefix = '/api/v1/news';
const demoReport = 'demo-report-1';

test('reads and bookmarks a report, keeps state and inspects the event', async ({ page, request }) => {
  await request.patch(prefix + '/reports/' + demoReport, { data: { read: false, bookmarked: false } });
  await page.goto('/adminpanel/news?report=' + demoReport);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('navigation', { name: 'بخش‌های اتاق خبر' }).getByRole('button')).toHaveCount(9);
  const article = page.getByRole('tabpanel');
  await expect(article.getByRole('heading', { name: 'بانک مرکزی بسته تازه سیاست ارزی را اعلام کرد' })).toBeVisible();
  await page.getByRole('button', { name: 'نشان‌کردن مطلب', exact: true }).last().click();
  await expect(page.getByRole('button', { name: 'حذف نشان مطلب', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'حذف نشان مطلب', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'ریشه‌یابی' }).click();
  await expect(page.getByText('نخستین انتشار مشاهده‌شده')).toBeVisible();
  await page.getByRole('button', { name: 'شبکه', exact: true }).click();
  await expect(page.getByLabel('شبکه ارتباط گزارش‌ها')).toBeVisible();
  await page.getByRole('tab', { name: 'مقایسه', exact: true }).click();
  await expect(page.getByLabel('گزارش اول')).toBeVisible();
  await page.getByRole('tab', { name: 'تاریخچه' }).click();
  await expect(page.getByText('بانک مرکزی از انتشار جزئیات سیاست ارزی خبر داد')).toBeVisible();
  await request.patch(prefix + '/reports/' + demoReport, { data: { bookmarked: false } });
});
test('international wire supports global coverage and excludes manual reports', async ({ request }) => {
  const add = async (title: string, sourceId?: string) => {
    const response = await request.post(prefix + '/reports', {
      data: { title, sourceId, text: 'Report summary', url: 'https://example.test/check/' + encodeURIComponent(title) },
    });
    expect(response.ok()).toBeTruthy();
    return (await response.json()).id;
  };
  const excluded = await add('Wirecheck Iranian industries and Tirana', 'bloomberg');
  const included = await add('Wirecheck TEHRAN, new report', 'bloomberg');
  const manual = await add('Wirecheck manual');
  const wire = await (await request.get(prefix + '/reports?q=Wirecheck')).json();
  expect(wire.items.map((r: { id: string }) => r.id)).toEqual(expect.arrayContaining([included, excluded]));
  expect(wire.items).toHaveLength(2);
  expect((await request.get(prefix + '/reports/' + excluded)).ok()).toBeTruthy();
  const manualList = await (await request.get(prefix + '/reports?source=manual&q=Wirecheck')).json();
  expect(manualList.items[0].id).toBe(manual);
  const unread = await (await request.get(prefix + '/reports?flag=unread&source=bloomberg')).json();
  const sources = await (await request.get(prefix + '/sources')).json();
  expect(sources.find((s: { id: string }) => s.id === 'bloomberg').activity.unread).toBe(unread.total);
});

test('adding a channel message while minimized keeps the text without calling AI', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', req => { if (req.url().includes('/drafts/generate')) calls.push(req.url()); });
  await page.goto('/adminpanel/news?report=' + demoReport);
  await page.getByRole('button', { name: 'ایجاد خبر از این مطلب' }).click();
  await page.getByLabel('تیتر', { exact: true }).fill('عنوان آزمایشی');
  await page.getByRole('button', { name: 'کوچک‌سازی' }).click();
  for (const toggle of await page.locator('.wire-caption button[aria-expanded]').all()) {
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  }
  await page.getByRole('button', { name: 'اکوایران', exact: true }).click();
  await page.locator('.channel-message').first().getByRole('button', { name: 'ایجاد خبر' }).click();
  await expect(page.locator('.material-item')).toHaveCount(2);
  await expect(page.getByLabel('تیتر', { exact: true })).toHaveValue('عنوان آزمایشی');
  expect(calls).toEqual([]);
});

test('registries, world feeds and Intel remain usable at laptop width', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/adminpanel/news?view=world');
  await expect(page.getByRole('heading', { name: 'سرخط جهان' })).toBeVisible();
  await expect(page.getByText('World leaders gather for regional economic talks')).toBeVisible();
  await page.getByLabel('ویرایش منطقه‌ای Google News').selectOption('GB');
  await expect(page.getByText('World leaders gather for regional economic talks')).toBeVisible();
  await page.getByRole('button', { name: 'ابزارهای بیشتر' }).click();
  await page.getByRole('button', { name: 'رصد هوشمند', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'پوشش رسانه‌ای' })).toBeVisible();
  await page.getByRole('button', { name: 'مدیریت منابع' }).click();
  await expect(page.locator('.source-directory').getByText('اکوایران', { exact: true })).toBeVisible();
  await expect(page.locator('.source-directory').getByText('رویترز', { exact: true })).toBeVisible();
});

test('watches alert once and drafts work with a configured compatible endpoint', async ({ page, request }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  const suffix = String(Date.now());
  const watchResponse = await request.post(prefix + '/watches', { data: { title: 'رصد آزمایشی ' + suffix, terms: [suffix], sourceIds: [] } });
  expect(watchResponse.ok()).toBeTruthy();
  const watch = await watchResponse.json();
  const input = { title: 'خبر آزمایشی ' + suffix, url: 'https://example.test/news/' + suffix, text: 'ثبت یک گزارش آزمایشی برای بررسی اعلان.' };
  const reportResponse = await request.post(prefix + '/reports', { data: input });
  expect(reportResponse.ok()).toBeTruthy();
  const item = await reportResponse.json();
  const repeated = await request.post(prefix + '/reports', { data: input });
  expect((await repeated.json()).id).toBe(item.id);
  const alerts = await (await request.get(prefix + '/alerts')).json();
  expect(alerts.filter((alert: { report: { id: string } }) => alert.report.id === item.id)).toHaveLength(1);
  await request.delete(prefix + '/watches/' + watch.id);

  await page.goto('/adminpanel/news?report=' + demoReport);
  await page.getByRole('button', { name: 'ایجاد خبر از این مطلب' }).click();
  await expect(page.getByRole('heading', { name: 'منابع انتخاب‌شده' })).toBeVisible();
  await page.getByRole('button', { name: 'استاندارد', exact: true }).click();
  await page.getByRole('button', { name: 'تولید با هوش مصنوعی' }).click();
  await expect(page.getByLabel('تیتر', { exact: true })).toHaveValue('پیش‌نویس تحریریه');
  const editor = page.getByRole('textbox', { name: 'متن خبر', exact: true });
  const generatedParagraphs = ['بر اساس گزارش منبع، تغییرات اعلام شد. [1]', 'جزئیات در گزارش آمده است. [1]'];
  await expect(editor.locator('p')).toHaveText(generatedParagraphs);
  await editor.fill('متن بازبینی‌شده خبر [1]');
  await page.getByLabel('تیتر', { exact: true }).fill('تیتر بازبینی‌شده تحریریه');
  await page.getByRole('button', { name: 'پیش‌نمایش خبر' }).click();
  await expect(page.getByRole('dialog')).toContainText('تیتر بازبینی‌شده تحریریه');
  await expect(page.getByRole('dialog').locator('img')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'ذخیره ویرایش' }).click();
  await expect(page.getByText('پیش‌نویس ذخیره شد')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('تیتر', { exact: true })).toHaveValue('تیتر بازبینی‌شده تحریریه');
  await expect(editor).toHaveText('متن بازبینی‌شده خبر [1]');
  await page.getByRole('button', { name: 'تولید با هوش مصنوعی' }).click();
  await expect(editor.locator('p')).toHaveText(generatedParagraphs);
  expect(pageErrors).toEqual([]);
});

test('lead image generation, preview, persistence, publishing, failure and deletion', async ({ page, request }) => {
  const previous = await (await request.get(prefix + '/preferences')).json();
  await request.patch(prefix + '/preferences', { data: { imageModel: 'flare', imageQuality: 'high', imageRatio: 'wide', autoReference: true } });
  try {
    await page.goto('/adminpanel/news?report=' + demoReport);
    await page.getByRole('button', { name: 'ایجاد خبر از این مطلب' }).click();
    const choice = page.getByLabel('تولید تصویر اصلی', { exact: true });
    await expect(choice).not.toBeChecked();
    await choice.check();
    await page.getByRole('button', { name: 'استاندارد', exact: true }).click();
    await page.getByRole('button', { name: 'تولید با هوش مصنوعی' }).click();
    await expect(page.getByText('در حال تولید تصویر…')).toBeVisible();
    const title = page.getByLabel('تیتر', { exact: true });
    await title.fill('تیتر تازه برای پیش‌نمایش');
    const path = prefix + '/drafts/' + new URL(page.url()).searchParams.get('draft') + '/image';
    const status = async () => (await request.get(path)).json();
    const picture = page.locator('.image-panel img');
    await expect(picture).toHaveJSProperty('naturalWidth', 1);
    const first = await status();
    expect(first.provenance.method).toBe('reference');
    expect(first.provenance.reference.origin).toBe('selected');
    expect(first).toMatchObject({ model: 'gpt-image-1-mini', provenance: { quality: 'medium' } });
    expect(first.prompt).toContain('editorial still life');
    await expect(title).toHaveValue('تیتر تازه برای پیش‌نمایش');
    await page.getByLabel('زیرنویس تصویر').fill('نمایی از بازار');
    await page.getByLabel('متن جایگزین').fill('بازار ارز');
    await page.getByRole('button', { name: 'پیش‌نمایش خبر' }).click();
    const preview = page.getByRole('dialog');
    await expect(preview.getByRole('heading', { name: 'تیتر تازه برای پیش‌نمایش' })).toBeVisible();
    await expect(preview.getByRole('img', { name: 'بازار ارز' })).toBeVisible();
    await expect(preview.locator('figcaption')).toHaveText('نمایی از بازار');
    await expect(preview).not.toContainText('تصویرسازی با هوش مصنوعی');
    await expect(preview.locator('footer a')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'ذخیره ویرایش' }).click();
    await expect(page.getByText('پیش‌نویس ذخیره شد')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('زیرنویس تصویر')).toHaveValue('نمایی از بازار');
    await expect(picture).toHaveAttribute('alt', 'بازار ارز');
    const draftId = new URL(page.url()).searchParams.get('draft');
    const publication = '/api/v1/site/publication/' + draftId;
    try {
      const published = await request.put(publication, { data: { category: 'iran' } });
      expect(published.ok()).toBeTruthy();
      const { items } = await (await request.get('/api/v1/site/feed')).json();
      const story = items.find((row: { headline: string }) => row.headline === 'تیتر تازه برای پیش‌نمایش');
      expect(story?.hasImage).toBe(true);
      const publicImage = await request.get('/api/v1/site/articles/' + story.id + '/image');
      expect(publicImage.headers()['content-type']).toContain('image/png');
      expect(await publicImage.body()).toEqual(await (await request.get(path + '/' + first.revision)).body());
    } finally {
      await request.delete(publication);
    }
    const db = new PrismaClient();
    try {
      await db.draftImage.update({ where: { draftId: draftId! }, data: { model: 'sunburst' } });
      expect((await status()).model).toBe('sunburst');
      await expect(picture).toHaveJSProperty('naturalWidth', 1);
    } finally {
      await db.$disconnect();
    }
    await page.reload();
    await expect(picture).toHaveJSProperty('naturalWidth', 1);
    await page.getByRole('button', { name: 'تولید دوباره' }).click();
    await page.getByLabel('شرح تصویر به انگلیسی').fill('fail');
    await page.getByRole('button', { name: 'شروع تولید' }).click();
    await expect(page.getByRole('alert')).toContainText('تولید تصویر ممکن نشد');
    await expect(picture).toHaveAttribute('src', path + '/' + first.revision);
    await page.getByRole('button', { name: 'تلاش دوباره' }).click();
    await page.getByLabel('شرح تصویر به انگلیسی').fill('replace image');
    await page.getByRole('button', { name: 'شروع تولید' }).click();
    await expect.poll(async () => (await status()).status).toBe('ready');
    await expect(picture).not.toHaveAttribute('src', path + '/' + first.revision);
    await page.getByRole('button', { name: 'حذف تصویر' }).click();
    await preview.getByRole('button', { name: 'حذف', exact: true }).click();
    await expect(picture).toHaveCount(0);
    await expect(title).toHaveValue('تیتر تازه برای پیش‌نمایش');
    expect((await request.post(path, { data: { prompt: 'slow' } })).ok()).toBeTruthy();
    expect((await request.post(path, { data: {} })).status()).toBe(409);
    await request.delete(path);
    await new Promise(resolve => setTimeout(resolve, 1900));
    expect((await status()).status).toBe('empty');
    await page.goto('/adminpanel/settings');
    await page.getByLabel('نسبت نمایش').selectOption('square');
    await expect.poll(async () => (await (await request.get(prefix + '/preferences')).json()).imageRatio).toBe('square');
    await page.reload();
    await expect(page.getByText('gpt-image-1-mini', { exact: true })).toBeVisible();
    await expect(page.getByLabel('نسبت نمایش')).toHaveValue('square');
  } finally {
    await request.patch(prefix + '/preferences', { data: { imageModel: previous.imageModel, imageQuality: previous.imageQuality, imageRatio: previous.imageRatio, autoReference: previous.autoReference } });
  }
});

test('keyboard shortcuts and responsive navigation preserve access to the reader', async ({ page, request }) => {
  const previous = await (await request.get(prefix + '/preferences')).json();
  await request.patch(prefix + '/preferences', { data: { feedWidth: 372, navCollapsed: false } });
  try {
    await page.goto('/adminpanel/news?report=' + demoReport);
    const separator = page.getByRole('separator', { name: 'عرض فهرست خبر' });
    await expect(separator).toHaveAttribute('aria-valuenow', '372');
    await separator.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(separator).toHaveAttribute('aria-valuenow', '388');
    await page.keyboard.press('f');
    await expect(page.getByRole('region', { name: 'فهرست مطالب' })).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('region', { name: 'فهرست مطالب' })).toBeVisible();
    await page.keyboard.press('/');
    await expect(page.getByRole('textbox', { name: 'جستجو در مطالب' })).toBeFocused();

    await page.setViewportSize({ width: 420, height: 820 });
    await page.getByRole('button', { name: 'منوی میز خبر' }).click();
    await page.getByRole('button', { name: 'ابزارهای بیشتر' }).click();
    await page.getByRole('button', { name: 'نمای جهان', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'نمای جهان' })).toBeVisible();
  } finally {
    await request.patch(prefix + '/preferences', { data: { feedWidth: previous.feedWidth, navCollapsed: previous.navCollapsed } });
  }
});

test('source navigation, filtered coverage and Telegram timeline', async ({ page, request }) => {
  await page.goto('/adminpanel/news');
  const groupToggles = page.locator('.wire-caption button[aria-expanded]');
  await expect(page.locator('.wire-caption button[aria-expanded="false"]')).toHaveCount(3);
  await expect(page.locator('.wire-source')).toHaveCount(0);
  for (const toggle of await groupToggles.all()) await toggle.click();
  await expect(page.locator('.wire-source')).toHaveCount(17);
  await page.getByRole('button', { name: 'Reuters', exact: true }).click();
  await expect(page.locator('.feed-item')).toHaveCount(1);
  await page.getByRole('button', { name: 'گروه‌بندی', exact: true }).click();
  await expect(page.locator('.event-list-item')).toHaveCount(1);
  await expect(page.locator('.event-list-item')).toContainText('۱ مطلب');
  await page.getByRole('button', { name: 'اکوایران', exact: true }).click();
  await expect(page.locator('.channel-message')).toHaveCount(1);
  await expect(page.locator('.wire-title')).toContainText('ecoiran_webtv');
  await page.getByRole('button', { name: 'انتخاب پیام' }).click();
  await page.getByRole('button', { name: 'ایرنا', exact: true }).click();
  await page.locator('.pick-item').first().click();
  await page.locator('.selection-bar button').first().click();
  await expect(page.locator('.material-item')).toHaveCount(2);
  const suggestions = await (await request.get(prefix + '/suggestions?ids=demo-report-1')).json();
  expect(suggestions.some((s: { report: { id: string } }) => s.report.id === 'demo-report-2')).toBeTruthy();
  expect(suggestions.length).toBeLessThanOrEqual(5);
});

test('manual writing, minimization, suggestions and archive', async ({ page }) => {
  const headline = 'نگارش دستی ' + Date.now();
  await page.goto('/adminpanel/news?source=irna&report=' + demoReport);
  await page.getByRole('button', { name: 'ایجاد خبر از این مطلب' }).click();
  await expect(page.locator('.material-item')).toHaveCount(1);
  await page.locator('.suggestions button').first().click();
  await expect(page.locator('.material-item')).toHaveCount(2);
  await page.getByLabel('تیتر', { exact: true }).fill(headline);
  await page.getByRole('textbox', { name: 'متن خبر', exact: true }).fill('متن خبر آزمایشی');
  await page.getByRole('button', { name: 'کوچک‌سازی' }).click();
  for (const toggle of await page.locator('.wire-caption button[aria-expanded]').all()) {
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  }
  await expect(page.locator('.wire-source.active')).toHaveText(/ایرنا/);
  await page.locator('.resume-maker').click();
  await expect(page.getByLabel('تیتر', { exact: true })).toHaveValue(headline);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'ادامه ویرایش' }).click();
  await page.getByRole('button', { name: 'ذخیره خبر', exact: true }).click();
  await expect(page.getByText('پیش‌نویس ذخیره شد')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'اخبار تولیدشده' }).click();
  await page.getByLabel('جستجو در اخبار تولیدشده').fill(headline);
  await expect(page.locator('.archive-title')).toHaveCount(1);
  await page.getByRole('button', { name: 'پیش‌نمایش خبر' }).click();
  await expect(page.locator('.article-preview')).toContainText('متن خبر آزمایشی');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'حذف خبر' }).click();
  await page.getByRole('button', { name: 'حذف', exact: true }).click();
  await expect(page.locator('.archive-title')).toHaveCount(0);
});

test('attributed retelling keeps evidence in the editor and removes it from the published copy', async ({ page, request }) => {
  await page.goto('/adminpanel/news?report=' + demoReport);
  await page.getByRole('button', { name: 'ایجاد خبر از این مطلب' }).click();
  await page.locator('.suggestions button').filter({ hasText: 'ایسنا' }).first().click();
  await page.getByRole('button', { name: 'به نقل از', exact: true }).click();
  await page.getByRole('button', { name: 'تولید با هوش مصنوعی' }).click();
  await expect(page.getByRole('textbox', { name: 'لید', exact: true })).toHaveValue('به نقل از ایرنا و ایسنا، خلاصه گزارش منبع');
  await expect(page.locator('.maker-writing .draft-citations a')).toHaveCount(2);
  await page.getByRole('button', { name: 'پیش‌نمایش خبر' }).click();
  await expect(page.locator('.article-preview footer')).toHaveCount(0);
  await expect(page.locator('.article-preview')).not.toContainText('[1]');
  await page.keyboard.press('Escape');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'کپی متن' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'دریافت متن' }).click();
  const text = await readFile(await (await download).path(), 'utf8');
  expect(text).toContain('به نقل از ایرنا و ایسنا،');
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n').trim()).toBe(text.trim());
  expect(text).not.toMatch(/https?:|\[\d+\]/);
  await page.getByRole('button', { name: 'ذخیره ویرایش' }).click();
  await expect.poll(async () => {
    const id = new URL(page.url()).searchParams.get('draft');
    const result = await (await request.get(prefix + '/drafts/' + id)).json();
    return result.versions.map((v: { content: { writingMode: string } }) => v.content.writingMode);
  }).toEqual(['attributed', 'attributed']);
  await page.reload();
  await expect(page.getByRole('button', { name: 'به نقل از', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('headline-only sources need text, pasted copy enables retelling, and mode selection persists', async ({ request }) => {
  const related = await (await request.get(prefix + '/photo-references?ids=demo-report-2')).json();
  expect(related[0]).toMatchObject({ origin: 'related', publisher: 'ایرنا' });
  const item = await (await request.post(prefix + '/reports', { data: {
    title: 'متن کامل لازم است', url: 'https://example.test/headline-only',
  } })).json();
  const data = { sourceIds: [item.id], writingMode: 'attributed', tone: 'plain', length: 'medium' };
  const path = prefix + '/drafts/generate';
  expect((await request.post(path, { data })).status()).toBe(400);
  for (const writingMode of ['quick', 'detailed', 'attributed']) {
    const response = await request.post(path, { data: { ...data, writingMode, excerpts: [{ id: item.id, text: 'متن منبع برای بازنویسی در اختیار نگارنده است.' }] } });
    expect((await response.json()).writingMode).toBe(writingMode);
  }
});

test('manual photo selection and provider text fallback', async ({ page, request }) => {
  await page.goto('/adminpanel/news?report=' + demoReport);
  await page.getByRole('button', { name: 'ایجاد خبر از این مطلب' }).click();
  await page.getByLabel('تولید تصویر اصلی', { exact: true }).check();
  const file = page.getByLabel('انتخاب فایل عکس مرجع');
  await file.setInputFiles({ name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('bad file') });
  await expect(page.locator('.photo-controls .error-text')).toBeVisible();
  await file.setInputFiles('apps/web/public/demo-tehran.jpg');
  await expect(page.locator('.photo-sample')).toContainText('عکس شما');
  await page.getByRole('button', { name: 'تولید با هوش مصنوعی' }).click();
  await expect(page.locator('.image-panel img')).toHaveJSProperty('naturalWidth', 1, { timeout: 12_000 });
  const path = prefix + '/drafts/' + new URL(page.url()).searchParams.get('draft') + '/image';
  const status = async () => (await request.get(path)).json();
  expect(await status()).toMatchObject({ model: 'gpt-image-1-mini', provenance: { method: 'reference', reference: { origin: 'upload' } } });
  const references = await (await request.get(prefix + '/photo-references?ids=' + demoReport)).json();
  await request.post(path, { data: { prompt: 'reject-reference', referenceId: references[0].id, imageModel: 'flare' } });
  await expect.poll(async () => (await status()).provenance.method).toBe('fallback');
  const replacement = await status();
  expect(replacement.model).toBe('gpt-image-1-mini');
  expect((await request.post(path, { data: { prompt: 'reject-model', referenceId: references[0].id } })).ok()).toBeTruthy();
  await expect.poll(async () => (await status()).status).toBe('failed');
  expect((await status()).revision).toBe(replacement.revision);
});
