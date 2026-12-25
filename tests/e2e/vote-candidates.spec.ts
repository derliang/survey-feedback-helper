// 票選每一題指定候選人（DESIGN 5.48，F2）。全部虛構資料。
import { type Page, expect, test } from '@playwright/test';
import { makeXlsx } from './fixtures';

const noOverflow = async (page: Page) => {
  const width = page.viewportSize()!.width;
  const over = await page.evaluate((w) => Math.max(document.documentElement.scrollWidth, window.innerWidth) - w, width);
  expect(over).toBeLessThanOrEqual(0);
};
const step = (page: Page, name: string) => page.locator('.stepper').getByRole('button', { name: new RegExp(name) });
const rail = (page: Page, name: string) => page.locator('.rail').getByRole('button', { name: new RegExp(String.raw`^\d?\s*` + name) });
const isDesktop = (page: Page) => page.viewportSize()!.width >= 1024;

const HEAD = ['時間戳記', '你推薦誰當班長？', '班遊地點'];
const PLACES = ['海邊', '海邊', '海邊', '山上', '山上', '海编', '都可以'];

async function toStats(page: Page, roster: boolean) {
  await page.goto('./');
  const rows = PLACES.map((p, i) => [`2026-10-04 12:0${i}:00`, i < 5 ? '甲小明' : '乙小華', p]);
  await page.getByTestId('file-input').setInputFiles({ name: '票選 (回覆).xlsx', mimeType: 'application/octet-stream', buffer: makeXlsx(HEAD, rows) });
  await rail(page, '問卷類型').click();
  await page.getByRole('radio', { name: /票選幹部/ }).click();
  await page.getByRole('button', { name: '確認，下一步：欄位對應' }).click();
  await page.getByRole('button', { name: '完成對應，下一步' }).click();
  if (roster) {
    await page.getByRole('textbox', { name: '貼上名單' }).fill(['1 甲小明', '2 乙小華', '3 丙小美'].join('\n'));
    await page.getByRole('button', { name: /^加入 \d+ 人$/ }).click();
  }
  await step(page, '統計').click();
}
const question = (page: Page, name: RegExp) => page.locator('.wb-list').getByRole('button', { name }).click();

test('自己打候選人：用出現過的答案列好，移掉錯字後寫出哪些算無效票，匯出也用同一套用字', async ({ page }) => {
  await toStats(page, true);
  const card = page.getByTestId('vote-result');
  await expect(card.getByRole('button', { name: '候選人：全班名單' })).toBeVisible();
  await expect(card.locator('.tile').nth(1)).toHaveText('當選甲小明');

  await question(page, /班遊地點/);
  const open = card.getByRole('button', { name: '候選人：不是人名' });
  await expect(open).toBeVisible();
  expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await expect(card).toContainText('程式依作答判斷，可改');
  await expect(card.locator('.tile').nth(1)).toHaveText('最多票海邊');
  await open.click();
  const panel = page.getByRole('dialog', { name: '「班遊地點」的候選人' });
  await expect(panel).toBeVisible();
  // 手機、平板是共用面板（有遮罩）；桌機在原地展開
  await expect(page.locator('.scrim')).toHaveCount(isDesktop(page) ? 0 : 1);
  await expect(panel.getByRole('radio', { name: /不是人名/ })).toHaveAttribute('aria-checked', 'true');
  await panel.getByRole('radio', { name: /自己打候選人/ }).click();
  await expect(panel.getByRole('listitem')).toHaveText([/海邊3 票/, /山上2 票/, /海编1 票|都可以1 票/, /海编1 票|都可以1 票/]);
  await panel.getByRole('button', { name: '移除 海编' }).click();
  await panel.getByRole('button', { name: '移除 都可以' }).click();
  const input = panel.getByRole('textbox', { name: '新增候選人' });
  await input.fill('山 上');
  await panel.getByRole('button', { name: '加入' }).click();
  await expect(panel).toContainText('「山 上」已經在清單上。');
  await input.fill('遊樂園');
  await input.press('Enter');
  await expect(panel.getByRole('listitem')).toHaveCount(3);
  await noOverflow(page);
  await panel.getByRole('button', { name: '套用' }).click();
  await expect(panel).toHaveCount(0);

  await expect(card.getByRole('button', { name: '候選人：自己打候選人' })).toBeVisible();
  await expect(card).not.toContainText('程式依作答判斷，可改');
  await expect(card.locator('.notice-warn')).toContainText(/2 張票的作答不在清單上，算無效票：「(海编|都可以)」1 張、「(海编|都可以)」1 張。/);
  await expect(card.locator('.tile').first()).toHaveText('計入票數5');
  await expect(card).toContainText('3 票 · 60%');
  await noOverflow(page);

  // 再打開：清單還在；按「取消」不改
  await card.getByRole('button', { name: '候選人：自己打候選人' }).click();
  await expect(panel.getByRole('listitem')).toHaveCount(3);
  await panel.getByRole('radio', { name: /不是人名/ }).click();
  await panel.getByRole('button', { name: '取消' }).click();
  await expect(card.getByRole('button', { name: '候選人：自己打候選人' })).toBeVisible();

  await step(page, '輸出').click();
  await expect(page.getByTestId('vote-output').getByRole('columnheader', { name: '當選／最多票' })).toBeVisible();
  await noOverflow(page);
});

test('沒匯入名單：「全班名單」停用並寫原因；Esc 關閉後焦點回到按鈕；清單清空時不能套用', async ({ page }) => {
  await toStats(page, false);
  const card = page.getByTestId('vote-result');
  const btn = card.getByRole('button', { name: '候選人：不是人名' });
  await btn.click();
  const panel = page.getByRole('dialog', { name: /的候選人$/ });
  await expect(panel.getByRole('radio', { name: /全班名單/ })).toBeDisabled();
  await expect(panel).toContainText('還沒匯入學生名單，匯入後才能選。');
  await panel.getByRole('radio', { name: /自己打候選人/ }).click();
  for (const n of ['甲小明', '乙小華']) await panel.getByRole('button', { name: `移除 ${n}` }).click();
  await expect(panel.getByRole('button', { name: '套用' })).toBeDisabled();
  await expect(panel).toContainText('清單上至少要有一個候選人才能套用。');
  // 打好字沒按「加入」也算
  await panel.getByRole('textbox', { name: '新增候選人' }).fill('甲小明');
  await expect(panel.getByRole('button', { name: '套用' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(btn).toBeFocused();
});
