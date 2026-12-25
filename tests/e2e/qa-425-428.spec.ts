import { type Page, expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { surveyFile } from './fixtures';

// Issue #425、#428。資料全是虛構。

async function toRoster(page: Page) {
  await page.goto('./');
  await page.getByTestId('file-input').setInputFiles(surveyFile());
  await expect(page.getByRole('heading', { level: 1, name: '讀書報告回饋 (回覆)' })).toBeVisible();
  await page.locator('.rail').getByRole('button', { name: /^\d?\s*問卷類型/ }).click();
  await page.getByRole('button', { name: '確認，下一步：欄位對應' }).click();
  await page.getByRole('button', { name: /^台風：/ }).click();
  await page.getByRole('radio', { name: '評分' }).click();
  await page.getByRole('button', { name: '套用' }).click();
  await page.getByRole('button', { name: '完成對應，下一步' }).click();
}

// #425：有「請確認」備註時，姓名與座號仍要整個看得到
test('名單預覽：有備註的列，姓名與座號不被擠掉（#425）', async ({ page }) => {
  await toRoster(page);
  await page.getByRole('textbox', { name: '貼上名單' }).fill(['1 王大明', '2 林雅婷', '2 陳家豪', '3 張小美'].join('\n'));
  await page.getByRole('button', { name: /^加入 \d+ 人$/ }).click();
  await expect(page.locator('.roster-table tr.flag')).not.toHaveCount(0);
  for (const width of [page.viewportSize()!.width, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const clipped = await page.$$eval('.roster-table input', (els) =>
      (els as HTMLInputElement[]).filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${e.getAttribute('aria-label')}：${e.value}`),
    );
    expect(clipped, `寬 ${width}`).toEqual([]);
    const hidden = await page.locator('.table-wrap', { has: page.locator('.roster-table') }).evaluate((e) => e.scrollWidth - e.clientWidth);
    expect(hidden, `寬 ${width} 表格不用左右捲`).toBeLessThanOrEqual(0);
  }
});

// #428：JPEG 校徽要進 PDF；內容不是圖片的檔上傳時就擋下
test('範本：JPEG 校徽進得了試印 PDF，壞圖上傳時提示（#428）', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '與版面寬度無關，桌機跑一次');
  // 不開新分頁，走下載
  await page.addInitScript(() => {
    window.open = () => null;
  });
  await page.goto('./');
  await page.getByRole('button', { name: '範本與版面' }).click();
  await page.getByRole('button', { name: '編輯「個人回饋單（精緻版）」' }).click();
  await page.getByRole('button', { name: '頁面設定' }).click();

  await page.getByRole('dialog', { name: '頁面設定' }).getByTestId('logo-input').setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
  await expect(page.getByText('請選 PNG 或 JPG 圖片檔。')).toBeVisible();

  const jpeg = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = 200;
    c.getContext('2d')!.fillRect(0, 0, 600, 200);
    return c.toDataURL('image/jpeg').split(',')[1]!;
  });
  await page.getByRole('dialog', { name: '頁面設定' }).getByTestId('logo-input').setInputFiles({ name: 'logo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
  await expect(page.getByRole('dialog', { name: '頁面設定' }).getByRole('button', { name: '移除' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.keyboard.press('Escape');
await page.getByRole('button', { name: '試印 PDF' }).click();
  expect(readFileSync((await (await download).path())!).toString('latin1')).toContain('/DCTDecode');
});
