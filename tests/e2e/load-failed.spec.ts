import { expect, test } from '@playwright/test';
import { settledBox, surveyFile } from './fixtures';

// 載入失敗共用元件（DESIGN 5.34 C）：擋掉延遲載入的 chunk 模擬斷網。資料皆為虛構。
// 必須封鎖 Service Worker：它會預先快取全部 JS 並接管頁面，一旦啟用（機器忙時啟用時間點不固定），
// 畫面程式檔就由它直接回應，page.route 攔不到，「載入失敗」就不會出現（原本偶發失敗的根因）。
test.use({ serviceWorkers: 'block' });

test('載入失敗：按鈕不跑版、無橫向溢出；「回上一步」不會停在原地', async ({ page }) => {
  await page.route(/assets\/Prepare-.*\.js/, (r) => r.abort());
  await page.goto('./');
  await page.getByTestId('file-input').setInputFiles(surveyFile());
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('這個畫面沒有載入成功');
  await expect(alert).toContainText('你的資料還在');
  const retry = alert.getByRole('button', { name: '重新載入' });
  const back = alert.getByRole('button', { name: '回上一步' });
  for (const b of [retry, back]) expect((await settledBox(b)).height).toBeGreaterThanOrEqual(44);
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  // 目前就是「準備資料」失敗，回上一步要回首頁而不是停在原地
  await back.click();
  await expect(alert).toBeHidden();
  await expect(page.getByTestId('file-input')).toBeAttached();
});

test('載入失敗：網路恢復後按「重新載入」可進入畫面', async ({ page }) => {
  let block = true;
  await page.route(/assets\/Prepare-.*\.js/, (r) => (block ? r.abort() : r.continue()));
  await page.goto('./');
  await page.getByTestId('file-input').setInputFiles(surveyFile());
  await expect(page.getByRole('alert')).toBeVisible();
  block = false;
  await page.getByRole('button', { name: '重新載入' }).click();
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('載入失敗：重試過仍失敗時，說明開新分頁（#450） @smoke', async ({ page, context }) => {
  await page.route(/assets\/Prepare-.*\.js/, (r) => r.abort());
  await page.goto('./');
  await page.getByTestId('file-input').setInputFiles(surveyFile());
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('這個畫面沒有載入成功');
  await expect(alert).not.toContainText('開新分頁');
  await alert.getByRole('button', { name: '重新載入' }).click();
  await expect(alert).toContainText('關掉這個分頁，再開新分頁打開本網站');
  await expect(alert).toContainText('已載入的問卷資料要重新選檔');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  // 照說明做：新分頁（沒有攔截）重新選檔就進得去
  const next = await context.newPage();
  await next.goto('./');
  await next.getByTestId('file-input').setInputFiles(surveyFile());
  await expect(next.getByRole('heading', { level: 1, name: /讀書報告回饋/ })).toBeVisible();
});
