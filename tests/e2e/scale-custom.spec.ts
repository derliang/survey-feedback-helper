import { expect, test } from '@playwright/test';

/** 欄位對應頁的自訂量表上下限（Issue #246）。 */
test('自訂量表：填錯擋下，套用後分段鈕出現該範圍', async ({ page }) => {
  const rows = ['時間戳記,課程滿意度', ...Array.from({ length: 8 }, (_, i) => `2026-10-10 10:00:0${i},${i + 1}`)];
  await page.goto('./');
  await page.getByTestId('file-input').setInputFiles({ name: '自訂量表.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.join('\n'), 'utf-8') });
  await page.getByRole('navigation').getByRole('button', { name: /問卷類型/ }).first().click();
  await page.getByRole('radio', { name: /意見調查/ }).click();
  await page.getByRole('button', { name: '確認，下一步：欄位對應' }).click();
  await page.getByRole('radio', { name: '自訂' }).click();
  await page.getByLabel('最低分').fill('9');
  await page.getByLabel('最高分').fill('8');
  await expect(page.getByRole('button', { name: '套用' })).toBeDisabled();
  await page.getByLabel('最低分').fill('1');
  await page.getByLabel('最高分').fill('20');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${test.info().project.name}.png`, fullPage: true });
  await page.getByRole('button', { name: '套用' }).click();
  await expect(page.getByRole('radio', { name: '1～20 分' })).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
