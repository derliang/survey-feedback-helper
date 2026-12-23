// #356：主程式載入失敗時有下一步；關掉 JavaScript 時看得到說明。不含任何資料。
import { expect, test } from '@playwright/test';

test('主程式檔案 404：靜態畫面換成說明與「重新整理」', async ({ page }) => {
  await page.route('**/assets/index-*.js', (r) => r.fulfill({ status: 404, body: '' }));
  await page.goto('./');
  await expect(page.getByText('載入比預期久')).toBeVisible({ timeout: 16_000 });
  await expect(page.getByRole('button', { name: '重新整理' })).toBeVisible();
});

test.describe('關閉 JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('看得到需要開啟 JavaScript 的說明', async ({ page }) => {
    await page.goto('./');
    // 文字選擇器會略過 <noscript> 的內容，所以直接用元素定位
    await expect(page.locator('noscript p')).toBeVisible();
    await expect(page.locator('noscript p')).toContainText('需要開啟 JavaScript');
  });
});
