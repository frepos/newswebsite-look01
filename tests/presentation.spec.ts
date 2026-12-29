import { expect, test } from '@playwright/test';
import type { PresentationSettings } from '@newsroom/shared';

const endpoint = '/api/v1/news/presentation';

test('reviews independent settings before saving and keeps changes after a failed save', async ({ page, request }) => {
  const response = await request.get(endpoint);
  expect(response.ok()).toBeTruthy();
  const live = await response.json() as PresentationSettings;
  const nextFont = live.font === 'font-hamshahri' ? 'font-default' : 'font-hamshahri';
  const nextAutomatic = !live.automatic;
  const nextFormat = live.articleFormat === 'detailed' ? 'quick' : 'detailed';
  const archiveIran = (live.archiveIran ?? 40) + 1;
  let attempts = 0;
  let reported = live;

  // Exercise the live settings UI while keeping all test writes in the browser.
  await page.route('**' + endpoint, async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: reported });
    attempts++;
    const next = route.request().postDataJSON();
    const { generatedImagesAvailable, textModels, ...current } = live;
    expect(next).toEqual({ ...current, font: nextFont, automatic: nextAutomatic, articleFormat: nextFormat, archiveIran });
    if (attempts === 1) return route.fulfill({ status: 503, json: { message: 'ثبت تغییرات ممکن نشد.' } });
    reported = { ...next, generatedImagesAvailable, textModels };
    return route.fulfill({ json: reported });
  });

  await page.goto('/adminpanel/settings');
  const font = page.getByRole('combobox', { name: 'فونت وب‌سایت' });
  const automatic = page.getByRole('switch', { name: 'تولید خودکار خبر' });
  const openingCredit = page.getByRole('switch', { name: 'شروع خبر با «به نقل از»' });
  const format = page.getByRole('combobox', { name: 'قالب تولید خبر' });
  const save = page.getByRole('button', { name: 'ثبت تغییرات', exact: true });
  const confirm = page.getByRole('dialog', { name: 'تأیید تغییرات وب‌سایت' });
  await expect(save).toBeHidden();
  await expect(font).toHaveValue(live.font);
  await expect(font.locator('option')).toHaveText(['فونت پیش فرض', 'فونت همشهری', 'فونت ایسنا', 'فونت تسنیم']);
  await font.selectOption(nextFont);
  await expect(save).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.presentation-font-preview')).toHaveAttribute('data-site-font', nextFont);
  await automatic.click();
  await expect(openingCredit).toBeChecked({ checked: live.openingCredit });
  await format.selectOption(nextFormat);
  await page.getByRole('spinbutton', { name: /سقف روزانهٔ بایگانی ایران/ }).fill(String(archiveIran));
  await save.click();
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole('row')).toHaveCount(5);
  expect(attempts).toBe(0);
  await confirm.getByRole('button', { name: 'انصراف', exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(save).toBeFocused();
  expect(attempts).toBe(0);

  await save.click();
  const apply = confirm.getByRole('button', { name: 'تأیید و اعمال تغییرات' });
  await apply.click();
  await expect(confirm.getByRole('alert')).toHaveText('ثبت تغییرات ممکن نشد.');
  await apply.click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText('تغییرات ثبت شد.')).toBeVisible();
  await expect(save).toBeHidden();
  expect(attempts).toBe(2);

  await format.selectOption(live.articleFormat);
  await page.getByRole('button', { name: 'انصراف از تغییرات' }).click();
  await expect(format).toHaveValue(nextFormat);
  await expect(save).toBeHidden();
  expect(await (await request.get(endpoint)).json()).toEqual(live);
});

test('presentation controls fit a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/adminpanel/settings');
  const card = page.getByRole('region', { name: 'مجموعهٔ نمایش وب‌سایت' });
  await expect(card.getByRole('radiogroup')).toBeVisible();
  await card.locator('input[name="site-skin"]:not(:checked)').first().check();
  await expect(card.getByRole('button', { name: 'ثبت تغییرات', exact: true })).toBeInViewport({ ratio: 1 });
  await expect.poll(() => card.locator('.presentation-layout img').evaluateAll(images =>
    images.length === 3 && images.every(image => (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
  expect(await card.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});
