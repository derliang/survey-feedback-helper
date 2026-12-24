import { expect, test } from '@playwright/test';
import { surveyFile } from './fixtures';

// 手機頂部提示合併（DESIGN 5.44 U6，取代 5.35 的資料夾細條）。資料皆為虛構。

test('手機：未保存的設定收成頂列一顆「尚未保存」，不佔版面、頂列一行；寬螢幕維持橫幅', async ({ page }, info) => {
  await page.goto('./');
  await page.getByTestId('file-input').setInputFiles(surveyFile());
  await page.locator('.rail').getByRole('button', { name: /^\d?\s*問卷類型/ }).click();
  await page.getByRole('button', { name: '確認，下一步：欄位對應' }).click();
  await expect(page.getByTestId('folder-strip')).toHaveCount(0);
  const pill = page.getByTestId('unsaved-pill');
  if (info.project.name !== 'phone') {
    await expect(pill).toHaveCount(0);
    return;
  }
  await page.getByRole('button', { name: /完成對應/ }).click().catch(() => undefined);
  await expect(pill).toBeVisible();
  await expect(page.getByTestId('banner-settings')).toHaveCount(0);
  const bar = (await page.locator('.appbar').boundingBox())!;
  const last = (await page.locator('.bar-actions .btn').last().boundingBox())!;
  expect(last.y).toBeLessThan(bar.y + 56);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await pill.click();
  await expect(page.getByRole('dialog').getByRole('button', { name: /儲存到|下載/ })).toBeVisible();
});
