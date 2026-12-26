// 輸出頁改版（DESIGN.md 5.42 D）：給誰看與版型｜成品預覽｜下載、產生中提示（Issue #93）。三種寬度都跑。
import { type Page, expect, test } from '@playwright/test';
import { surveyFile } from './fixtures';

// 桌機專案不能被主機環境影響：舊版 isTouchDevice() 看 navigator.maxTouchPoints，接了觸控螢幕的電腦會回 10。
// #344 起改看主要指標（pointer: coarse），這段覆寫已非必要，保留作為保險；平板、手機專案用 hasTouch 模擬，不動。
test.beforeEach(async ({ page }, info) => {
  if (info.project.name === 'desktop') await page.addInitScript(() => Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 0 }));
});

async function toOutput(page: Page) {
  await page.goto('./');
  await page.getByTestId('file-input').setInputFiles(surveyFile());
  await page.locator('.rail').getByRole('button', { name: /^\d?\s*問卷類型/ }).click();
  await page.getByRole('button', { name: '確認，下一步：欄位對應' }).click();
  await page.getByRole('button', { name: /^台風：/ }).click();
  await page.getByRole('radio', { name: '評分' }).click();
  await page.getByRole('button', { name: '套用' }).click();
  await page.getByRole('button', { name: '完成對應，下一步' }).click();
  await page.locator('.stepper').getByRole('button', { name: /輸出/ }).click();
  await expect(page.getByRole('heading', { name: '輸出', level: 1 })).toBeVisible();
  await expect(page.getByTestId('output-template').first()).toBeVisible();
}

test('輸出頁：三段標題、版面不橫向溢出、主按鈕是下載全班（桌機三欄、手機與平板固定在底部）', async ({ page }, info) => {
  await toOutput(page);
  for (const h of ['① 給誰看', '② 版型', '③ 下載']) await expect(page.getByRole('heading', { name: h })).toBeVisible();
  const w = page.viewportSize()!.width;
  expect(await page.evaluate((x) => Math.max(document.documentElement.scrollWidth, innerWidth) - x, w)).toBeLessThanOrEqual(0);
  const primary = page.getByRole('button', { name: /^下載全班 \d+ 份（PDF）$/ });
  await expect(primary).toBeVisible();
  await expect(primary).toBeInViewport();
  if (info.project.name === 'desktop') {
    const who = (await page.locator('.out-who').boundingBox())!;
    const prev = (await page.locator('.out-prev').boundingBox())!;
    const dl = (await page.locator('.out-dl').boundingBox())!;
    expect(prev.x).toBeGreaterThan(who.x + who.width - 1);
    expect(dl.x).toBeGreaterThan(prev.x + prev.width - 1);
  }
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/output-${info.project.name}.png`, fullPage: true });
});

test('成品預覽是目前這位學生的回饋單，上一位／下一位切換，點一下放大（5.42 D）', async ({ page }) => {
  await toOutput(page);
  const select = page.getByTestId('out-student');
  const names = await select.locator('option').allTextContents();
  const frame = page.locator('.out-prev iframe');
  const seat = (fileName: string) => fileName.split(/[_ ]/).filter((p) => /[\u4e00-\u9fff]/.test(p)).pop()!;
  await expect(frame.contentFrame().locator('body')).toContainText(seat(names[0]!));
  await page.getByRole('button', { name: '下一位' }).click();
  await expect(select).toHaveValue((await select.locator('option').nth(1).getAttribute('value'))!);
  await expect(frame.contentFrame().locator('body')).toContainText(seat(names[1]!));
  await page.getByRole('button', { name: '點一下放大檢查' }).click();
  await expect(page.getByTestId('out-zoomed').locator('iframe')).toBeVisible();
});

test('「列印這一位」只在非觸控裝置出現', async ({ page }, info) => {
  await toOutput(page);
  await expect(page.getByRole('button', { name: '列印這一位' })).toHaveCount(info.project.name === 'desktop' ? 1 : 0);
});

test('輸出頁可改問卷名稱，回饋單頁首用它而不是檔名（#214）', async ({ page }) => {
  await toOutput(page);
  const input = page.getByTestId('topic-name');
  await expect(input).toBeVisible();
  await input.fill('國文課心得');
  await input.blur();
  await expect(page.locator('.prep-head .meta')).toHaveText('國文課心得');
  // 成品預覽的頁首列跟著改
  await expect(page.locator('.out-prev iframe').contentFrame().locator('.hd.run')).toContainText('國文課心得回饋');
});

test('產生中：按鈕立刻改字（狀態提示在面板內），完成後還原（#93）', async ({ page }) => {
  test.setTimeout(90_000);
  await toOutput(page);
  const pdf = page.getByRole('button', { name: '這一位 PDF' });
  // 單欄版面的預覽在下載區上方，載入完才會把按鈕推到定位；量位置前先等它
  await expect.poll(async () => (await page.locator('.out-paper').boundingBox())?.height ?? 0).toBeGreaterThan(100);
  const y0 =(await pdf.boundingBox())!.y + (await page.evaluate(() => scrollY));
  const done = page.waitForEvent('download', { timeout: 60_000 });
  await pdf.click();
  await expect(page.locator('.out-dl').getByRole('button', { name: '產生中⋯' })).toBeVisible();
  await done;
  await expect(page.getByRole('button', { name: '這一位 PDF' })).toBeEnabled();
  // #146：成功提示浮在畫面上，不推擠版面，按鈕位置不變
  await expect(page.getByTestId('out-status')).toBeVisible();
  expect(await page.getByTestId('out-status').evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
  const y1 = (await page.getByRole('button', { name: '這一位 PDF' }).boundingBox())!.y + (await page.evaluate(() => scrollY));
  expect(Math.abs(y1 - y0)).toBeLessThan(2);
});

test('範本庫縮圖同樣修正：頁尾文字在縮圖框內（G4）', async ({ page }, info) => {
  await toOutput(page);
  await page.getByRole('button', { name: '編輯範本' }).click();
  const thumb = page.locator('.lib-thumb').first();
  await expect(thumb).toBeVisible();
  const t = (await thumb.boundingBox())!;
  const foot = (await thumb.locator('.pv-foot').boundingBox())!;
  expect(foot.x).toBeGreaterThanOrEqual(t.x - 1);
  expect(foot.x + foot.width).toBeLessThanOrEqual(t.x + t.width + 1);
  // 5.47 U11：縮圖放滿卡片寬度、下緣裁掉（頁尾可能在裁切範圍外），只驗左右不超出與字級
  expect(foot.height).toBeLessThan(20);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/lib-${info.project.name}.png` });
});

test('全班可合併成一個 PDF：雙面預設勾選、選擇記住、檔名加「全班」、完成提示寫人數頁數（5.52）', async ({ page }, info) => {
  test.setTimeout(120_000);
  await toOutput(page);
  const n = await page.getByTestId('out-student').locator('option').count();
  await page.getByRole('radio', { name: '合併成一個 PDF' }).click();
  const duplex = page.getByTestId('out-duplex');
  await expect(duplex).toBeChecked();
  const primary = page.getByRole('button', { name: `下載全班合併 PDF（${n} 人）` });
  await expect(primary).toBeInViewport();
  const w = page.viewportSize()!.width;
  expect(await page.evaluate((x) => Math.max(document.documentElement.scrollWidth, innerWidth) - x, w)).toBeLessThanOrEqual(0);
  // 捲到底時，底部列不蓋住最後一段內容
  if (info.project.name !== 'desktop') {
    await expect
      .poll(async () => {
        await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
        const last = (await page.locator('main .hint').last().boundingBox())!;
        const bar = (await page.locator('.actbar').boundingBox())!;
        return last.y + last.height - bar.y;
      })
      .toBeLessThanOrEqual(1);
    await page.evaluate(() => scrollTo(0, 0));
  }
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/merged-${info.project.name}.png` });
  const done = page.waitForEvent('download', { timeout: 90_000 });
  await primary.click();
  expect((await done).suggestedFilename()).toMatch(/ 全班\.pdf$/);
  await expect(page.getByTestId('out-status')).toContainText(new RegExp(`${n} 人，共 \\d+ 頁`));
  await duplex.uncheck();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sfh-prefs')!))).toMatchObject({ batchMode: 'merged', duplex: false });
});

test('學生版還沒看過預覽：合併下載停用並寫原因（5.52）', async ({ page }) => {
  await toOutput(page);
  await page.getByRole('radio', { name: '學生版', exact: true }).click();
  await page.getByRole('radio', { name: '合併成一個 PDF' }).click();
  await expect(page.getByRole('button', { name: /^下載全班合併 PDF/ })).toBeDisabled();
  await expect(page.getByText('要先逐則看過預覽才能產生')).toBeVisible();
});
