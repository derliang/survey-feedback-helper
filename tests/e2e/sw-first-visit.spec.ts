import { expect, test } from '@playwright/test';
import { surveyFile } from './fixtures';

// #447：第一次開站（沒有舊版 Service Worker）不該跳「有新版本」。
// 開頁後立刻匯入問卷（Service Worker 還沒裝好），裝好並接管頁面後再等一下。
test('第一次開站匯入問卷，Service Worker 裝好後不跳「有新版本」 @smoke', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('file-input').setInputFiles(surveyFile());
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 30_000 });
  await page.waitForTimeout(2000);
  await expect(page.getByText('有新版本')).toHaveCount(0);
});
