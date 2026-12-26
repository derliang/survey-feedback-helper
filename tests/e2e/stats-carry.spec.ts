// 重開同一份問卷時沿用上次的統計設定（DESIGN 5.50，F1）。全部虛構資料。
import { type Page, expect, test } from '@playwright/test';
import { makeXlsx } from './fixtures';

const noOverflow = async (page: Page) => {
  const width = page.viewportSize()!.width;
  const over = await page.evaluate((w) => Math.max(document.documentElement.scrollWidth, window.innerWidth) - w, width);
  expect(over).toBeLessThanOrEqual(0);
};
const step = (page: Page, name: string) => page.locator('.stepper').getByRole('button', { name: new RegExp(name) });
const rail = (page: Page, name: string) => page.locator('.rail').getByRole('button', { name: new RegExp(String.raw`^\d?\s*` + name) });
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}-${page.viewportSize()!.width}.png` }) : null);

const HEAD = ['時間戳記', '你的名字', '你推薦誰當班長？'];
const ROWS = [
  ['2026-10-04 12:00:00', '王大明', '甲小明'],
  ['2026-10-04 12:01:00', '林雅婷', '乙小華'],
  ['2026-10-04 12:02:00', '陳家豪', '陳家豪'],
  ['2026-10-04 12:03:00', '張小美', '甲小明'],
  ['2026-10-04 12:04:00', '李小龍', '乙小華'],
];
const pick = (page: Page, head: string[], rows: string[][], name = '票選 (回覆).xlsx') =>
  page.getByTestId('file-input').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: makeXlsx(head, rows) });

async function firstTime(page: Page, kind: RegExp, head: string[], rows: string[][]) {
  await page.goto('./');
  await pick(page, head, rows);
  await rail(page, '問卷類型').click();
  await page.getByRole('radio', { name: kind }).click();
  await page.getByRole('button', { name: '確認，下一步：欄位對應' }).click();
  await page.getByRole('button', { name: '完成對應，下一步' }).click();
  await step(page, '統計').click();
}
async function reopen(page: Page, head: string[], rows: string[][]) {
  await page.getByRole('button', { name: '重新開始' }).click();
  await page.getByRole('button', { name: '清除並重新開始' }).click();
  await pick(page, head, rows);
  await page.getByRole('button', { name: '是，用之前的設定' }).click();
  await step(page, '統計').click();
}
const carry = (page: Page) => page.getByTestId('stats-carry');
const winner = (page: Page) => page.getByTestId('vote-result').locator('.tile').nth(1);

/** 自投那張改成不計入，並確認自投這一類。 */
async function decideSelf(page: Page) {
  const row = page.getByTestId('guard-self');
  await row.getByRole('button').first().click();
  await row.getByLabel('計入').first().uncheck();
  await row.getByRole('button', { name: '確認這樣處理' }).click();
}

test('票選：重開同一份，防弊確認、逐張決定與抽籤結果都照舊；可看明細、改回預設值', async ({ page }) => {
  await firstTime(page, /票選幹部/, HEAD, ROWS);
  await expect(carry(page)).toHaveCount(0);
  await decideSelf(page);
  // 換到抽中乙小華為止：重開後若抽籤編號沒存，很可能抽到別人
  const again = page.getByRole('button', { name: '更換抽籤編號並重新抽籤' });
  await expect(async () => {
    if (!(await winner(page).innerText()).includes('乙小華')) await again.click();
    await expect(winner(page)).toContainText('乙小華', { timeout: 50 });
  }).toPass();
  await expect(page.getByTestId('vote-result')).toContainText('儲存設定後，抽籤編號會跟這份問卷一起存起來');

  await reopen(page, HEAD, ROWS);
  await expect(carry(page)).toContainText('已沿用上次的統計設定');
  await expect(carry(page)).toContainText(/抽籤編號、防弊確認、逐張決定都跟 \d+ 月 \d+ 日存的一樣。/);
  await expect(winner(page)).toContainText('乙小華');
  await expect(page.getByTestId('guard-self')).toContainText('已決定');
  await noOverflow(page);
  await shot(page, 'carry-info');

  await carry(page).getByRole('button', { name: '看沿用了什麼' }).click();
  const sheet = page.getByRole('dialog', { name: '沿用了什麼' });
  await expect(sheet).toContainText('1 張不計入');
  await expect(sheet).toContainText('自己投自己');
  await expect(sheet).toContainText(/draw-\w+/);
  if (process.env.SHOTS) await page.waitForTimeout(400);
  await shot(page, 'carry-sheet');
  await sheet.getByRole('button', { name: '好' }).click();
  await expect(sheet).toHaveCount(0);

  await page.getByRole('button', { name: '增加當選名額' }).click();
  await expect(carry(page)).toContainText('你這次又改過');
  await carry(page).getByRole('button', { name: '改回預設值' }).click();
  await expect(carry(page)).toHaveCount(0);
  await expect(page.getByTestId('guard-self')).toContainText('待決定');
  await expect(page.getByTestId('vote-gate')).toBeVisible();
});

test('票選：資料變了，對不到的決定改回整類規則、沒看過的可疑票要重新確認，只出警示框', async ({ page }) => {
  await firstTime(page, /票選幹部/, HEAD, ROWS);
  await decideSelf(page);
  await expect(page.getByTestId('vote-result')).toBeVisible();
  // 原本那張自投票被改過，另外多一張自投
  await reopen(page, HEAD, [...ROWS.filter((r) => r[1] !== '陳家豪'), ['2026-10-04 12:06:00', '陳家豪', '陳家豪'], ['2026-10-04 12:07:00', '黃阿花', '黃阿花']]);
  await expect(carry(page)).toContainText('資料和上次不同，有些設定沒有沿用');
  await expect(carry(page)).toContainText('1 張逐張決定對不到原本那張票，已改回照整類規則。');
  await expect(carry(page)).toContainText('「自己投自己」有上次沒看過的票，請重新確認。');
  await expect(carry(page)).not.toContainText('已沿用上次的統計設定');
  await expect(carry(page)).not.toContainText('抽籤'); // 還沒確認完，不先透露有同票
  await expect(page.getByTestId('vote-gate')).toBeVisible();
  await noOverflow(page);
  await shot(page, 'carry-warn');
  await carry(page).getByRole('button', { name: '重新檢查投票紀錄' }).click();
  await expect(page.getByTestId('guard-self').getByRole('button').first()).toBeFocused();
  // 直接到輸出頁也一樣擋著
  await step(page, '輸出').click();
  await expect(page.locator('main')).toContainText('還有 1 項防弊檢查要決定');
  await step(page, '統計').click();
  await page.getByTestId('guard-self').getByRole('button').first().click();
  await page.getByTestId('guard-self').getByRole('button', { name: '確認這樣處理' }).click();
  await expect(carry(page)).toContainText('抽籤編號有沿用，但資料變了，抽籤結果可能和上次不同。');
});

test('意見調查：反向題重開後照樣勾著；沒改過任何選項就不出提示', async ({ page }) => {
  const head = ['時間戳記', '課程內容清楚', '作業負擔太重'];
  const rows = [['2026-10-04 12:00:00', '5', '2'], ['2026-10-04 12:01:00', '4', '1'], ['2026-10-04 12:02:00', '3', '5']];
  await firstTime(page, /意見調查/, head, rows);
  await reopen(page, head, rows);
  await expect(page.locator('.wb-list')).toBeVisible();
  await expect(carry(page)).toHaveCount(0);
  await page.getByTestId('advanced').locator('summary').click();
  await page.getByTestId('opinion-settings').getByLabel('作業負擔太重').check();
  await reopen(page, head, rows);
  await expect(carry(page)).toContainText('反向計分 1 題');
  await page.getByTestId('advanced').locator('summary').click();
  await expect(page.getByTestId('opinion-settings').getByLabel('作業負擔太重')).toBeChecked();
});
