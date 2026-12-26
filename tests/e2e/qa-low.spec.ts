// 低嚴重度版面與互動修正的回歸測試（#395 #421 #422 #391 #426 與提示浮層、PNG 校徽）。虛構資料。
import { expect, test, type Page } from '@playwright/test';
import { HEADERS, ROWS, makeXlsx, settingsTab, settledBox } from './fixtures';

const english = (page: Page) =>
  page.addInitScript(() => localStorage.setItem('sfh-prefs', JSON.stringify({ lang: 'en' })));
/** 模擬不支援資料夾存取的瀏覽器（手機、Safari、Firefox）。 */
const noFolders = (page: Page) =>
  page.addInitScript(() => {
    delete (window as unknown as Record<string, unknown>).showDirectoryPicker;
    delete (Window.prototype as unknown as Record<string, unknown>).showDirectoryPicker;
  });
const overflowX = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('英文 320 寬：首頁與準備資料不能左右捲（#421）', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', '手機寬度的版面');
  await english(page);
  await noFolders(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('./');
  await expect(page.getByTestId('file-input')).toBeAttached();
  expect(await overflowX(page)).toBeLessThanOrEqual(0);
  await page.getByTestId('file-input').setInputFiles({ name: '回覆.xlsx', mimeType: 'application/octet-stream', buffer: makeXlsx(HEADERS, ROWS) });
  const rail = page.locator('nav.rail');
  await expect(rail).toBeVisible();
  expect(await overflowX(page)).toBeLessThanOrEqual(0);
  const box = await settledBox(rail);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
});

for (const L of [
  { lang: 'zh', type: /問卷類型/, elect: /票選幹部/, ok: '確認，下一步：欄位對應', done: '完成對應，下一步', out: /輸出/ },
  { lang: 'en', type: /Survey type/i, elect: /Elect/i, ok: /^Confirm/, done: /Matching done/, out: /Output/ },
] as const)
  test(`320 寬票選輸出表（${L.lang}）：職位不斷成一字一行，備註不被切（#422）`, async ({ page }, info) => {
  if (L.lang === 'en') await english(page);
  test.skip(info.project.name !== 'phone', '手機寬度的版面');
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('./');
  const head = ['時間戳記', '座號', '姓名', '班長', '副班長', '風紀股長'];
  const rows = Array.from({ length: 12 }, (_, i) => [`2026-10-04 12:${10 + i}:00`, i + 1, `虛構${i + 1}`, i % 2 ? '甲小明' : '乙小華', '丙小美', i % 2 ? '丁小強' : '戊小芳']);
  await page.getByTestId('file-input').setInputFiles({ name: '票選 (回覆).xlsx', mimeType: 'application/octet-stream', buffer: makeXlsx(head, rows) });
  await page.locator('.rail').getByRole('button', { name: L.type }).click();
  await page.getByRole('radio', { name: L.elect }).click();
  await page.getByRole('button', { name: L.ok }).click();
  await page.getByRole('button', { name: L.done }).click();
  await page.locator('.stepper').getByRole('button', { name: L.out }).click();
  const wrap = page.getByTestId('vote-output').locator('.table-wrap').first();
  await expect(wrap).toBeVisible();
  expect(await wrap.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  const cell = wrap.locator('tbody td', { hasText: '風紀股長' });
  const lines = await cell.evaluate((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return r.getClientRects().length;
  });
  expect(lines).toBe(1);
});

test('桌機範本編輯器：選取中的區塊名稱看得到，條件標籤不蓋內文（#395）', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '桌機版面');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  await page.getByRole('button', { name: '範本與版面' }).click();
  await page.getByRole('button', { name: '編輯「個人回饋單（精緻版）」' }).click();
  const names = page.locator('.blk-list .blk-nm');
  for (let i = 0; i < 4; i++) {
    await page.locator('.blk-list .blk-name').nth(i).click();
    const cut = await names.nth(i).evaluate((el) => el.clientWidth < Math.min(el.scrollWidth, 60));
    expect(cut, `第 ${i + 1} 個區塊名稱`).toBe(false);
  }
  await page.mouse.move(0, 0);
  // 沒停留、沒選取的區塊不顯示條件標籤，不會蓋到內文
  await expect(page.locator('.pv-wrap .eb:not(.sel) > .eb-tag').filter({ visible: true })).toHaveCount(0);
});

test('備份與還原選到設定檔：說明要去首頁開啟（#391）', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await settingsTab(page, 'backup');
  await page.getByTestId('backup-input').setInputFiles({ name: '問卷小幫手設定.sfh', mimeType: 'application/json', buffer: Buffer.from('{"surveys":[]}') });
  await expect(page.getByText('這是設定檔（.sfh），不是備份檔')).toBeVisible();
});
test('手機底部面板開著時，「已可離線使用」與提示浮層不蓋住面板按鈕', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', '手機版面');
  await page.goto('./');
  const ready = page.getByTestId('banner-offline-ready');
  await expect(ready).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '範本與版面' }).click();
  await page.getByRole('button', { name: '放大看「個人回饋單（精緻版）」' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(ready).toBeHidden();
  // 一般提示浮層改停在上方，不蓋住底部的按鈕
  const top = await page.evaluate(() => {
    const t = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'toast', textContent: '虛構提示' }));
    const y = t.getBoundingClientRect().bottom;
    t.remove();
    return y;
  });
  expect(top).toBeLessThan(page.viewportSize()!.height / 2);
});

test('名單檔只有標題列：說明沒有學生（#426）', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('file-input').setInputFiles({ name: '回覆.xlsx', mimeType: 'application/octet-stream', buffer: makeXlsx(HEADERS, ROWS) });
  await expect(page.locator('.rail')).toBeVisible();
  await page.locator('.rail').getByRole('button', { name: /問卷類型/ }).click();
  await page.getByRole('button', { name: '確認，下一步：欄位對應' }).click();
  await page.getByRole('button', { name: '完成對應，下一步' }).click();
  await expect(page.getByRole('heading', { name: '學生名單' })).toBeVisible();
  await page.getByTestId('roster-input').setInputFiles({ name: '名單.csv', mimeType: 'text/csv', buffer: Buffer.from('座號,姓名\n') });
  await expect(page.getByText('名單檔裡沒有任何學生，只有欄位標題。')).toBeVisible();
});

test('英文介面：範本編輯器的顯示條件與內建範本名稱是英文（#389）', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '文字與版面無關');
  await english(page);
  await page.goto('./');
  await page.getByRole('button', { name: 'Templates and layout' }).click();
  await page.getByRole('button', { name: 'Edit “Personal feedback (refined)”' }).click();
  await page.locator('.blk-list .blk-name', { hasText: /Praise|優點/ }).first().click();
  await expect(page.locator('.pv-wrap .eb.sel > .eb-tag')).toHaveText(/^Shown when .* has content$/);
});
