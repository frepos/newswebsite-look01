import { expect, test } from '@playwright/test';

test('editorial controls, manual publication and pagination in every skin', async ({ page, request }) => {
  const news = '/api/v1/news';
  const site = '/api/v1/site';
  expect((await (await request.get(news + '/status')).json()).mode).toBe('demo');
  const initial = await (await request.get(site)).json();
  const desk = await (await request.get(news + '/desk')).json();
  const ids: string[] = [];
  const suffix = String(Date.now());
  try {
    for (let i = 0; i < 22; i++) {
      const draft = await request.post(news + '/drafts', { data: {
        headline: 'گزارش بازار ' + suffix + ' ' + i, lead: 'گزارش اقتصادی', body: 'متن گزارش آزمایشی بازار', citations: [], sourceIds: [],
      } });
      expect(draft.ok()).toBeTruthy();
      const { id } = await draft.json();
      ids.push(id);
      const publish = await request.put(site + '/publication/' + id, { data: { category: 'iran' } });
      expect(publish.ok()).toBeTruthy();
    }
    await page.goto('/adminpanel/news?view=desk');
    const pause = page.getByRole('button', { name: 'توقف انتشار خودکار' });
    await pause.click();
    await page.getByRole('button', { name: 'ادامه انتشار' }).click();
    await expect(pause).toBeVisible();
    const row = page.locator('.desk-row').filter({ hasText: suffix + ' 21' });
    await row.getByRole('button', { name: 'منابع و تاریخچه' }).click();
    await expect(row.locator('summary').first()).toContainText('انتشار دستی');
    await row.getByRole('button', { name: 'لغو انتشار' }).click();
    await expect(row.getByRole('button', { name: 'بازنشر' })).toBeVisible();
    expect((await request.get(site + '/articles/' + ids[21])).status()).toBe(404);
    await row.getByRole('button', { name: 'بازنشر' }).click();
    await expect(row.getByRole('button', { name: 'لغو انتشار' })).toBeVisible();
    await row.getByRole('button', { name: 'ویرایش' }).click();
    await expect(page.getByLabel('تیتر', { exact: true })).toHaveValue('گزارش بازار ' + suffix + ' 21');
    await page.getByRole('textbox', { name: 'متن خبر', exact: true }).fill('متن گزارش آزمایشی بازار پس از تکمیل');
    await page.getByRole('button', { name: 'ذخیره ویرایش' }).click();
    await expect(page.getByText('پیش‌نویس ذخیره شد')).toBeVisible();
    const before = await (await request.get(site + '/articles/' + ids[21])).json();
    expect(before.body).toBe('متن گزارش آزمایشی بازار');
    await page.getByRole('button', { name: 'به‌روزرسانی در سایت' }).click();
    await expect.poll(async () => (await (await request.get(site + '/articles/' + ids[21])).json()).body)
      .toBe('متن گزارش آزمایشی بازار پس از تکمیل');
    for (const skin of initial.skins) {
      expect((await request.put(site + '/skin', { data: { skin } })).ok()).toBeTruthy();
      await page.goto('/');
      const headlines = page.locator('main a').filter({ hasText: suffix });
      await expect(headlines).toHaveCount(20);
      await page.getByRole('button', { name: 'خبرهای بیشتر' }).click();
      await expect(headlines).toHaveCount(22);
      await headlines.first().click();
      await expect(page.locator('article')).toContainText('متن گزارش آزمایشی بازار');
      await expect(page.locator('.story-status time')).toBeVisible();
    }
  } finally {
    await request.put(site + '/skin', { data: { skin: initial.skin } });
    await request.post(news + '/desk/pause', { data: { paused: !!desk.control?.paused } });
    for (const id of ids) await request.delete(news + '/drafts/' + id);
  }
});
