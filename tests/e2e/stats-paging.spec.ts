// 全班總覽超過 200 人分頁（#338）；資料在測試時產生、全部虛構。
import { expect, test } from '@playwright/test';
import { HEADERS, makeXlsx } from './fixtures';

const N = 250;
const rows: (string | number)[][] = Array.from({ length: N }, (_, i) => {
  const target = ((i + 1) % N) + 1;
  return ['2026-10-12 13:00:00', `虛構${i + 1}`, i + 1, `虛構${target}`, target, '虛構書名', 5 + (i % 5), 6 + (i % 4), '講得很清楚'];
});

test('超過 200 人：一頁 100 列，可換頁，搜尋回到第一頁', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('file-input').setInputFiles({ name: '虛構回饋.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: makeXlsx(HEADERS, rows) });
  await expect(page.getByRole('heading', { level: 1, name: '虛構回饋' })).toBeVisible({ timeout: 20_000 });
  const stats = page.getByRole('navigation', { name: /步驟/ }).getByRole('button', { name: /統計/ });
  for (let i = 0; i < 8 && (await stats.isDisabled()); i++) {
    await page.locator('main').getByRole('button', { name: /下一步|完成|確認|略過/ }).last().click();
    await page.waitForTimeout(800);
  }
  await stats.click();
  const body = page.locator('.class-list tbody tr');
  await expect(body).toHaveCount(101); // 100 人＋班級平均
  const pager = page.getByTestId('class-pager');
  await expect(pager).toContainText('第 1～100 列，共 250 列');
  await pager.getByRole('button').last().click();
  await pager.getByRole('button').last().click();
  await expect(body).toHaveCount(51);
  await page.locator('.class-list input[type=search]').fill('虛構7');
  await expect(pager).toHaveCount(0);
  expect(await body.count()).toBeGreaterThan(1);
});
