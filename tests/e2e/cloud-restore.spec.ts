// 從雲端硬碟讀回設定（DESIGN 5.51）：假的 Google 登入與雲端硬碟，不連真的 Google；資料虛構。
// 建置時沒有 Google 設定（預設的 npm run build）入口不出現，這支測試會略過；
// 要跑請用假的 Google 設定建置：VITE_GOOGLE_CLIENT_ID=x VITE_GOOGLE_API_KEY=y VITE_GOOGLE_APP_ID=z npm run build。
import { expect, test, type Page } from '@playwright/test';
import { settingsTab } from './fixtures';

test.beforeEach(async ({ page }, info) => {
  if (info.project.name === 'desktop') await page.addInitScript(() => Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 0 }));
});

const SFH = (ids: string[]) =>
  JSON.stringify({
    version: 1,
    surveys: ids.map((id) => ({ id, name: `虛構問卷 ${id}`, kind: 'opinion', headers: ['題目'], mapping: {}, labels: {}, scale: { min: 1, max: 5 }, lastUsed: '2026-12-01', rowCount: 1, rosterId: null })),
    rosters: [],
  });

/** text 為 null＝帳號裡沒有備份檔；status 非 200＝讀取失敗。 */
async function fakeDrive(page: Page, text: string | null, status = 200) {
  const drive = { text, status, uploads: 0, consents: [] as string[] };
  await page.exposeFunction('__consent', (p: string) => void drive.consents.push(p));
  await page.context().route('https://accounts.google.com/gsi/client', (r) =>
    r.fulfill({
      contentType: 'text/javascript',
      body: `window.google={accounts:{oauth2:{initTokenClient:(c)=>({requestAccessToken:(o)=>{window.__consent(JSON.stringify(o||{}));c.callback({access_token:'fake'})}}),revoke:(_t,d)=>d()}}}`,
    }),
  );
  await page.context().route('https://www.googleapis.com/**', (r) => {
    const req = r.request();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
    if (req.method() !== 'GET') {
      drive.uploads++;
      return r.fulfill({ headers, json: { id: 'f1' } });
    }
    if (drive.status !== 200) return r.fulfill({ status: drive.status, headers, json: { error: { code: drive.status } } });
    if (req.url().includes('alt=media')) return r.fulfill({ headers, body: drive.text ?? '' });
    return r.fulfill({ headers, json: { files: drive.text === null ? [] : [{ id: 'f1', modifiedTime: '2026-12-24T09:40:00Z' }] } });
  });
  return drive;
}

async function openFromHome(page: Page) {
  await page.goto('./');
  const entry = page.getByTestId('home-cloud-restore');
  test.skip((await entry.count()) === 0, '這個建置沒有 Google 設定');
  await entry.click();
  return page.getByRole('dialog');
}

async function signIn(page: Page) {
  await page.getByTestId('cloud-restore-go').click();
  await page.getByTestId('google-go').click();
}

test('首頁讀回：先說明→登入→看內容→確認才合併；不會上傳', async ({ page }) => {
  const drive = await fakeDrive(page, SFH(['b', 'c']));
  const dlg = await openFromHome(page);
  await expect(dlg).toContainText('你按確認前不會改任何東西');
  await signIn(page);
  await expect(page.getByTestId('cloud-restore-summary')).toContainText('2 份');
  await expect(dlg).toContainText('雲端最後更新 12 月 24 日 17:40');
  await expect(dlg).not.toContainText('這台電腦已經有');
  await expect(dlg).not.toContainText('@');
  await page.getByTestId('cloud-restore-apply').click();
  await expect(page.getByTestId('toast')).toContainText('已讀回 2 份問卷設定、0 份名單');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('main')).toContainText('虛構問卷 b');
  expect(drive.uploads).toBe(0);
});

test('設定頁讀回：這台已有資料時寫明合併規則；取消不改資料', async ({ page }) => {
  await fakeDrive(page, SFH(['b']));
  await page.goto('./');
  await page.getByTestId('config-input').setInputFiles({ name: '問卷小幫手設定.sfh', mimeType: 'application/json', buffer: Buffer.from(SFH(['a'])) });
  await expect(page.getByTestId('toast')).toBeVisible();
  await page.getByRole('button', { name: /^設定/ }).click();
  await settingsTab(page, 'backup');
  const card = page.getByTestId('cloud-restore-card');
  test.skip((await card.count()) === 0, '這個建置沒有 Google 設定');
  await card.getByTestId('cloud-restore-open').click();
  await signIn(page);
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('這台電腦已經有 1 份問卷設定、0 份名單');
  await expect(dlg).toContainText('兩邊的學生都留');
  await dlg.getByRole('button', { name: '取消' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('帳號裡沒有備份：可換帳號（重新挑帳號）或改開設定檔', async ({ page }) => {
  const drive = await fakeDrive(page, null);
  const dlg = await openFromHome(page);
  await signIn(page);
  await expect(dlg).toContainText('這個帳號裡沒有找到備份檔');
  await page.getByTestId('cloud-restore-switch').click();
  await page.getByTestId('google-go').click();
  await expect(page.getByRole('dialog')).toContainText('這個帳號裡沒有找到備份檔');
  expect(drive.consents.at(-1)).toContain('select_account');
  await page.getByTestId('cloud-restore-input').setInputFiles({ name: '問卷小幫手設定.sfh', mimeType: 'application/json', buffer: Buffer.from(SFH(['z'])) });
  await expect(page.locator('main')).toContainText('虛構問卷 z');
});

test('雲端檔讀不出／連不上：各自說明，這台資料不動', async ({ page }) => {
  const drive = await fakeDrive(page, '{壞掉');
  const dlg = await openFromHome(page);
  await signIn(page);
  await expect(dlg).toContainText('雲端的檔案讀不出設定');
  await dlg.getByRole('button', { name: '取消' }).click();
  drive.status = 500;
  await page.getByTestId('home-cloud-restore').click();
  await page.getByTestId('cloud-restore-go').click();
  await expect(page.getByRole('dialog')).toContainText('連不上 Google，沒有讀到');
  drive.status = 200;
  drive.text = SFH(['b']);
  await page.getByTestId('cloud-restore-retry').click();
  await expect(page.getByTestId('cloud-restore-summary')).toBeVisible();
  expect(drive.uploads).toBe(0);
});
