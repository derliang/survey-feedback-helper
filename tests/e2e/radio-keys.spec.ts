import { expect, test } from '@playwright/test';

// #329：自製單選群組只有一個 Tab 停駐點，方向鍵在組內移動並選取。
test('外觀與語言單選群組：只停一次 Tab，方向鍵切換', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: '設定' })).toBeVisible(); // 設定頁是延遲載入的
  const group = page.getByRole('radiogroup', { name: '外觀' });
  // 手機要切到「進階與資訊」分頁；平板、桌機從左側清單點開
  const tab = page.getByRole('tab', { name: '進階與資訊' });
  if (await tab.isVisible()) await tab.click();
  else await page.getByRole('button', { name: /外觀與語言/ }).first().click();
  await expect(group.locator('[role="radio"][tabindex="0"]')).toHaveCount(1);
  await expect(group.locator('[role="radio"][tabindex="0"]')).toHaveAttribute('aria-checked', 'true');
  await group.locator('[aria-checked="true"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(group.getByRole('radio', { name: '淺色' })).toHaveAttribute('aria-checked', 'true');
  await expect(group.getByRole('radio', { name: '淺色' })).toBeFocused();
  await expect(group.getByRole('radio', { name: '淺色' })).toHaveAttribute('tabindex', '0');
  await page.keyboard.press('Tab');
  await expect(group.locator('[role="radio"]:focus')).toHaveCount(0);
});
