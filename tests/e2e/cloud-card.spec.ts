// #180：雲端備份卡。建置時沒有 Google 設定（預設的 npm run build）卡片不出現，這支測試會略過；
// 要跑請用假的 Google 設定建置：VITE_GOOGLE_CLIENT_ID=x VITE_GOOGLE_API_KEY=y VITE_GOOGLE_APP_ID=z npm run build。
import { expect, test } from '@playwright/test';
import { settingsTab } from './fixtures';

test.beforeEach(async ({ page }, info) => {
  if (info.project.name === 'desktop') await page.addInitScript(() => Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 0 }));
});

async function openCard(page: import('@playwright/test').Page) {
  await page.goto('./');
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await settingsTab(page, 'backup');
  const card = page.getByTestId('cloud-card');
  test.skip((await card.count()) === 0, '這個建置沒有 Google 設定');
  return card;
}

test('未登入就打開開關：先出現登入視窗，不是確認卡；取消後開關仍是關', async ({ page }) => {
  const card = await openCard(page);
  await card.getByTestId('cloud-switch').click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toBeVisible();
  await expect(page.getByTestId('cloud-confirm-on')).toHaveCount(0);
  await dlg.getByRole('button', { name: '取消' }).click();
  await expect(dlg).toBeHidden();
  await expect(card.getByTestId('cloud-switch')).not.toBeChecked();
});

test('「存到哪裡？先後順序」面板：四種情境與還原說明，可關閉', async ({ page }) => {
  const card = await openCard(page);
  await card.getByTestId('cloud-where').click();
  const dlg = page.getByRole('dialog', { name: '存到哪裡？先後順序' });
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('資料夾（主要）');
  await expect(dlg).toContainText('從 Google 雲端硬碟讀回');
  await dlg.getByRole('button', { name: '知道了' }).click();
  await expect(dlg).toBeHidden();
});

test('P8：登入前卡示意圖——手機／平板收成一列點開才展開，桌機直接展開；卡寬 420／680', async ({ page }) => {
  const card = await openCard(page);
  await card.getByTestId('cloud-switch').click();
  const dlg = page.getByRole('dialog');
  const w = page.viewportSize()!.width;
  const fold = dlg.getByTestId('g-fold');
  if (w >= 1024) {
    await expect(fold).toHaveCount(0);
    await expect(dlg.locator('.g-chooser')).toBeVisible();
    expect((await dlg.boundingBox())!.width).toBeCloseTo(680, 0);
  } else {
    await expect(dlg.locator('.g-chooser')).toBeHidden();
    await fold.locator('summary').click();
    await expect(dlg.locator('.g-chooser')).toBeVisible();
    if (w >= 600) expect((await dlg.boundingBox())!.width).toBeCloseTo(420, 0);
  }
});

// ── 開始備份前的覆蓋保護（DESIGN 5.49）：假的 Google 登入與雲端硬碟，不連真的 Google；資料虛構 ──
const SFH = (ids: string[]) =>
  JSON.stringify({
    version: 1,
    surveys: ids.map((id) => ({ id, name: `虛構問卷 ${id}`, kind: 'opinion', headers: ['題目'], mapping: {}, labels: {}, scale: { min: 1, max: 5 }, lastUsed: '2026-12-01', rowCount: 1, rosterId: null })),
    rosters: [],
  });

async function fakeDrive(page: import('@playwright/test').Page, text: string) {
  const drive = { text, uploads: 0 };
  await page.context().route('https://accounts.google.com/gsi/client', (r) =>
    r.fulfill({
      contentType: 'text/javascript',
      body: `window.google={accounts:{oauth2:{initTokenClient:(c)=>({requestAccessToken:()=>c.callback({access_token:'fake'})}),revoke:(_t,d)=>d()}}}`,
    }),
  );
  await page.context().route('https://www.googleapis.com/**', (r) => {
    const req = r.request();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'PATCH') {
      drive.uploads++;
      drive.text = req.postData() ?? '';
      return r.fulfill({ headers, json: { id: 'f1' } });
    }
    if (req.url().includes('alt=media')) return r.fulfill({ headers, body: drive.text });
    return r.fulfill({ headers, json: { files: [{ id: 'f1', modifiedTime: '2026-12-24T09:40:00Z' }] } });
  });
  return drive;
}

/** 先載入這台的設定，再打開備份開關、登入、按「開啟自動存檔」。 */
async function turnOnBackup(page: import('@playwright/test').Page, local: string[] | null) {
  if (local) {
    await page.goto('./');
    await page.getByTestId('config-input').setInputFiles({ name: '問卷小幫手設定.sfh', mimeType: 'application/json', buffer: Buffer.from(SFH(local)) });
    await expect(page.getByTestId('toast')).toBeVisible();
    await page.getByRole('button', { name: /^設定/ }).click();
    await settingsTab(page, 'backup');
  }
  const card = local ? page.getByTestId('cloud-card') : await openCard(page);
  test.skip((await card.count()) === 0, '這個建置沒有 Google 設定');
  await card.getByTestId('cloud-switch').click();
  await page.getByTestId('google-go').click();
  await page.getByTestId('cloud-confirm-on').click();
  return card;
}

test('雲端有這台沒有的資料：先問；先不要備份→設定頁暫停提示→處理→先讀回來，兩邊都在', async ({ page }) => {
  const drive = await fakeDrive(page, SFH(['b', 'c']));
  const card = await turnOnBackup(page, ['a']);
  const dlg = page.getByRole('dialog', { name: '雲端已經有一份備份' });
  await expect(dlg).toContainText('12 月 24 日 17:40 存的，有 2 份問卷設定');
  for (const id of ['merge', 'overwrite', 'later']) expect((await dlg.getByTestId(`cloud-guard-${id}`).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  if (page.viewportSize()!.width >= 600) expect((await dlg.boundingBox())!.width).toBeCloseTo(520, 0);
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await expect(card).toContainText('Google 雲端備份已暫停');
  await expect(card.getByTestId('cloud-switch')).toBeChecked();
  expect(drive.uploads).toBe(0);
  await card.getByTestId('cloud-guard-handle').click();
  await dlg.getByTestId('cloud-guard-merge').click();
  await expect(page.getByTestId('toast')).toContainText('已讀回 2 份問卷設定、0 份名單');
  await expect(card).not.toContainText('Google 雲端備份已暫停');
  expect((JSON.parse(drive.text) as { surveys: { id: string }[] }).surveys.map((s) => s.id).sort()).toEqual(['a', 'b', 'c']);
});

test('雲端檔讀不出來：只能先不要備份或蓋掉；選蓋掉才上傳', async ({ page }) => {
  const drive = await fakeDrive(page, '{壞掉');
  await turnOnBackup(page, ['a']);
  const dlg = page.getByRole('dialog', { name: '雲端的備份檔讀不出來' });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByTestId('cloud-guard-merge')).toHaveCount(0);
  expect(drive.uploads).toBe(0);
  await dlg.getByTestId('cloud-guard-overwrite').click();
  await expect.poll(() => drive.uploads).toBe(1);
  expect(drive.text).toContain('虛構問卷 a');
});

test('這台還是空的：詢問裡沒有「用這台的資料蓋掉」', async ({ page }) => {
  await fakeDrive(page, SFH(['b']));
  await turnOnBackup(page, null);
  const dlg = page.getByRole('dialog', { name: '雲端已經有一份備份' });
  await expect(dlg.getByTestId('cloud-guard-merge')).toBeVisible();
  await expect(dlg.getByTestId('cloud-guard-overwrite')).toHaveCount(0);
});
