// #347：正式建置有 CSP，走一般流程不會觸發違規；欄名裡的 HTML 不會被執行。資料為虛構。
import { expect, test } from '@playwright/test';
import { makeXlsx, surveyFile } from './fixtures';

test('CSP：首頁、上傳、欄位對應都沒有違規，欄名中的 HTML 不會執行', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __cspViolations: string[] };
    w.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => w.__cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await page.goto('./');
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1);
  const buffer = makeXlsx(['時間戳記', '姓名', '<img src=x onerror="window.__x=1">喜歡這堂課嗎'], [['2026/11/16 10:00:00', '王大明', '5']]);
  await page.getByTestId('file-input').setInputFiles({ name: 'm.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
  await page.locator('.rail').getByRole('button', { name: /^\d?\s*問卷類型/ }).click();
  await page.getByRole('button', { name: '確認，下一步：欄位對應' }).click();
  await expect(page.getByRole('heading', { name: '欄位對應' }).first()).toBeVisible();
  await page.getByRole('button', { name: '設定', exact: true }).click();
  expect(await page.evaluate(() => (window as unknown as { __x?: number }).__x)).toBeUndefined();
  expect(await page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations)).toEqual([]);
});

// PDF 用到的字型解壓會用 eval（在 Worker 裡跑，見 src/fonts/woff2.worker.ts）；這裡確認頁面本身沒有違規、檔案真的下得來。
test('CSP：輸出 PDF 沒有違規、也沒有頁面錯誤', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const w = window as unknown as { __cspViolations: string[] };
    w.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => w.__cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await page.goto('./');
  await page.getByTestId('file-input').setInputFiles(surveyFile());
  await page.locator('.rail').getByRole('button', { name: /^\d?\s*問卷類型/ }).click();
  await page.getByRole('button', { name: '確認，下一步：欄位對應' }).click();
  await page.getByRole('button', { name: '完成對應，下一步' }).click();
  await page.locator('.stepper').getByRole('button', { name: /輸出/ }).click();
  const [pdf] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByRole('button', { name: 'PDF', exact: true }).last().click()]);
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  expect(errors).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations)).toEqual([]);
});
