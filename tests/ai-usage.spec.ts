import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import type { AiUsageReport } from '@newsroom/shared';

const endpoint = '/api/v1/news/ai-usage';

test('reports fixture usage, image retries, finished work and isolates demo activity', async ({ page, request }) => {
  const db = new PrismaClient();
  const operationId = randomUUID();
  const usage = async (path = endpoint): Promise<AiUsageReport> => {
    const response = await request.get(path);
    expect(response.ok()).toBeTruthy();
    return response.json();
  };
  const before = await usage();
  try {
    await db.newsAiAttempt.createMany({
      data: [
        ...Array.from({ length: 26 }, (_, index) => ({
          mode: 'demo', operationId, task: 'translation', protocol: 'chat',
          requestedModel: 'pagination-fixture', outcome: 'ok', startedAt: new Date(Date.now() - 10_000 - index),
        })),
        { mode: 'live', operationId, task: 'draft', protocol: 'chat', requestedModel: 'live-only', outcome: 'ok' },
        { mode: 'demo', operationId, task: 'draft', protocol: 'chat', requestedModel: 'old-only',
          outcome: 'ok', startedAt: new Date(Date.now() - 32 * 86_400_000) },
      ],
    });
    const created = await request.post('/api/v1/news/drafts/generate', {
      data: { sourceIds: ['demo-report-1'], tone: 'plain', length: 'short' },
    });
    expect(created.ok()).toBeTruthy();
    const { id } = await created.json();
    const imagePath = '/api/v1/news/drafts/' + id + '/image';
    const refs = await (await request.get('/api/v1/news/photo-references?ids=demo-report-1')).json();
    expect((await request.post(imagePath, {
      data: { prompt: 'reject-reference', imageModel: 'flare', referenceId: refs[0].id },
    })).ok()).toBeTruthy();
    const attempts = async () => (await usage()).activity.filter(row => row.target?.id === id);
    await expect.poll(async () => (await attempts()).filter(row => row.work === 'image').length).toBe(2);
    expect(await attempts()).toEqual(expect.arrayContaining([
      expect.objectContaining({ task: 'draft', totalTokens: 156, inputTokens: 120, outputTokens: 36,
        requestedModel: 'gpt-6.2-sol', estimatedUsd: 0.000264, pricing: 'estimated', work: 'draft' }),
      expect.objectContaining({ task: 'image-render', protocol: 'images', outcome: 'http', httpStatus: 400,
        imageModel: 'gpt-image-1-mini', totalTokens: null, pricing: 'unknown' }),
      expect.objectContaining({ task: 'image-render', protocol: 'images', outcome: 'ok', imageModel: 'gpt-image-1-mini', totalTokens: 46 }),
    ]));
    const report = await usage();
    expect(report.models.map(row => row.model)).not.toEqual(expect.arrayContaining(['live-only']));
    expect(report.models.map(row => row.model)).not.toContain('old-only');
    expect(report.totals.attempts - before.totals.attempts).toBe(29);
    const workCount = (data: AiUsageReport) => data.work.find(row => row.kind === 'image')?.count ?? 0;
    expect(workCount(report) - workCount(before)).toBe(1);

    await page.goto('/adminpanel/news');
    await page.getByRole('button', { name: 'مصرف هوش مصنوعی', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'مصرف هوش مصنوعی' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'فعالیت اخیر' }).getByRole('row')).toHaveCount(26);
    const second = await usage(endpoint + '?cursor=' + report.next);
    expect(second.activity.length).toBeGreaterThan(0);
    expect(second.activity.some(row => report.activity.some(first => first.id === row.id))).toBeFalsy();
    await page.getByRole('button', { name: 'صفحهٔ بعد' }).click();
    await expect(page.getByRole('button', { name: 'صفحهٔ قبل' })).toBeEnabled();
    await page.getByLabel('بازهٔ گزارش').selectOption('24h');
    await expect(page.getByRole('button', { name: 'صفحهٔ قبل' })).toBeDisabled();
  } finally {
    await db.newsAiAttempt.deleteMany({ where: { operationId } });
    await db.$disconnect();
  }
});
