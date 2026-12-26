// 完整驗收中不需要真機與 Google 登入的部分（todo〈完整實機驗收〉〈端到端驗收〉）：
// 四種問卷類型 × 繁中／英文 × 桌機／平板／手機的逐頁巡檢，以及重複填答取捨、改寫留言、英文介面輸出。全部虛構資料。
import { readFile } from 'node:fs/promises';
import { type Page, expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { makeXlsx, settingsTab, surveyFile } from './fixtures';

const step = (page: Page, name: string) => page.locator('.stepper').getByRole('button', { name: new RegExp(name) });
const rail = (page: Page, name: string) => page.locator('.rail').getByRole('button', { name: new RegExp(String.raw`^\d?\s*` + name) });
const xlsx = (name: string, headers: string[], rows: (string | number)[][]) => ({ name, mimeType: 'application/octet-stream', buffer: makeXlsx(headers, rows) });
const zipText = async (path: string) =>
  Object.entries(unzipSync(new Uint8Array(await readFile(path))))
    .filter(([n]) => n.endsWith('.xml'))
    .map(([, v]) => strFromU8(v))
    .join('\n');

/** 這一頁：不橫向捲動、看得到的可操作元件都有名稱（螢幕閱讀器唸得出來）。 */
// 這個檔的測試要走很多頁，單獨跑只要幾秒，但同一台機器有別的工作在跑時曾超過預設的 30 秒（單獨重跑全過）。
test.describe.configure({ timeout: 90_000 });

async function healthy(page: Page, where: string) {
  await expect(page.locator('main')).toBeVisible();
  // 延遲載入的頁面先顯示載入中；等主內容有標題後再量
  await expect(page.locator('main h1, main h2').first(), where).toBeVisible();
  const report = await page.evaluate(() => {
    const overflow = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth;
    const nameless: string[] = [];
    const sel = 'button, a[href], input:not([type=hidden]):not([type=file]), select, textarea, [role=button], [role=radio], [role=checkbox], [role=tab], [role=switch]';
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const box = el.getBoundingClientRect();
      // checkVisibility 會排除收合中的 <details> 內容（量得到框、但使用者看不到）
      if (!box.width || !box.height || !el.checkVisibility({ checkVisibilityCSS: true })) continue;
      const labelled = (el.getAttribute('aria-labelledby') ?? '')
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join('');
      const labels = [...((el as HTMLInputElement).labels ?? [])].map((l) => l.textContent ?? '').join('');
      const name = el.getAttribute('aria-label') || labelled || labels || el.innerText || el.getAttribute('title') || el.getAttribute('placeholder') || el.querySelector('svg title, img[alt]')?.textContent || '';
      if (!name.trim()) nameless.push(el.outerHTML.slice(0, 160));
    }
    return { overflow, nameless };
  });
  expect(report.overflow, `${where}：橫向溢出`).toBeLessThanOrEqual(0);
  expect(report.nameless, `${where}：沒有名稱的元件`).toEqual([]);
}

async function toEnglish(page: Page) {
  await page.getByRole('button', { name: /^設定/ }).click();
  await settingsTab(page, 'look');
  await page.getByRole('radio', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
}

const TYPES: { name: string; radio?: RegExp; file: () => { name: string; mimeType: string; buffer: Buffer } }[] = [
  { name: '報告回饋', file: () => surveyFile() },
  {
    name: '意見調查',
    radio: /意見調查/,
    file: () =>
      xlsx('意見 (回覆).xlsx', ['時間戳記', '課程滿意度', '想參加的活動', '其他建議'], [
        ['2026-10-01 10:00:00', 5, '籃球, 閱讀', '希望多做實驗'],
        ['2026-10-01 10:01:00', 4, '閱讀', ''],
        ['2026-10-01 10:02:00', 3, '籃球', '進度太快'],
      ]),
  },
  {
    name: '票選幹部',
    radio: /票選幹部/,
    file: () =>
      xlsx('票選 (回覆).xlsx', ['時間戳記', '你的名字', '你推薦誰當班長？'], [
        ['2026-10-04 12:00:00', '王大明', '甲小明'],
        ['2026-10-04 12:01:00', '林雅婷', '乙小華'],
        ['2026-10-04 12:02:00', '陳家豪', '甲小明'],
      ]),
  },
  {
    name: '選課分組志願',
    file: () =>
      xlsx('選課志願 (回覆).xlsx', ['時間戳記', '座號', '姓名', '第一志願', '第二志願', '第三志願'], [
        ['2026-11-01 10:00:00', 1, '王一', '微積分', '生物實驗', '地球探索'],
        ['2026-11-01 10:00:01', 2, '王二', '生物實驗', '微積分', '地球探索'],
        ['2026-11-01 10:00:02', 3, '王三', '地球探索', '微積分', '生物實驗'],
      ]),
  },
];

for (const type of TYPES) {
  for (const lang of ['zh', 'en'] as const) {
    test(`逐頁巡檢：${type.name}（${lang === 'zh' ? '繁中' : '英文'}）準備資料各子頁、統計、輸出`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => void (m.type() === 'error' && errors.push(m.text())));
      await page.goto('./');
      await healthy(page, '首頁');
      await page.getByTestId('file-input').setInputFiles(type.file());
      await rail(page, '問卷類型').click();
      if (type.radio) await page.getByRole('radio', { name: type.radio }).click();
      await healthy(page, '問卷類型');
      await page.getByRole('button', { name: '確認，下一步：欄位對應' }).click();
      await healthy(page, '欄位對應');
      await page.getByRole('button', { name: '完成對應，下一步' }).click();
      if (lang === 'en') await toEnglish(page);

      const prepare = page.locator('.stepper button').nth(1);
      await prepare.click();
      const items = page.locator('.rail button:enabled');
      await expect(items.first()).toBeVisible();
      const count = await items.count();
      for (let i = 0; i < count; i++) {
        await prepare.click();
        const item = items.nth(i);
        const label = (await item.innerText()).replace(/\s+/g, ' ');
        await item.click();
        await healthy(page, `準備資料 › ${label}`);
      }
      for (const [i, label] of [[2, '統計'], [3, '輸出']] as const) {
        const button = page.locator('.stepper button').nth(i);
        if (await button.isDisabled()) continue;
        await button.click();
        await healthy(page, label);
      }
      expect(errors, '瀏覽器 console 錯誤').toEqual([]);
    });
  }
}

/* ───────── 報告回饋：重複填答取捨、改寫留言、英文介面輸出 ───────── */

const FB_HEAD = ['時間戳記', '我的名字', '我的座號', '被回饋者姓名', '她的座號', '她的書名', '簡報內容（充實度）：', '台風', '同學的具體回饋'];

async function openFeedback(page: Page, rows: (string | number)[][]) {
  await page.goto('./');
  await page.getByTestId('file-input').setInputFiles(xlsx('報告回饋 (回覆).xlsx', FB_HEAD, rows));
  await rail(page, '問卷類型').click();
  await page.getByRole('button', { name: '確認，下一步：欄位對應' }).click();
  await page.getByRole('button', { name: /^台風：/ }).click();
  await page.getByRole('radio', { name: '評分' }).click();
  await page.getByRole('button', { name: '套用' }).click();
  await page.getByRole('button', { name: '完成對應，下一步' }).click();
}

const DUP_ROWS: (string | number)[][] = [
  ['2026-10-12 13:00:00', '陳家豪', 3, '林雅婷', 2, '小王子', 9, 9, '第一次寫的留言'],
  ['2026-10-12 13:30:00', '陳家豪', 3, '林雅婷', 2, '小王子', 5, 5, '後來改寫的留言'],
  ['2026-10-12 13:10:00', '張小美', 4, '林雅婷', 2, '小王子', 7, 7, '另一位同學的留言'],
];

for (const [choice, kept, dropped] of [
  ['採用最後提交的回覆', '後來改寫的留言', '第一次寫的留言'],
  ['採用最早提交的回覆', '第一次寫的留言', '後來改寫的留言'],
] as const) {
  test(`重複填答：${choice}後，統計只算留下的那一份`, async ({ page }) => {
    await openFeedback(page, DUP_ROWS);
    await step(page, '準備資料').click();
    await rail(page, '資料檢查').click();
    await page.getByRole('button', { name: choice }).click();
    await expect(page.getByText('已排除 1 筆回覆')).toBeVisible();
    await step(page, '統計').click();
    await page.locator('.class-list').getByRole('button', { name: /林雅婷/ }).click();
    await expect(page.getByTestId('comment').filter({ hasText: kept })).toHaveCount(1);
    await expect(page.getByTestId('comment').filter({ hasText: dropped })).toHaveCount(0);
  });
}

test('改寫留言：學生版預覽與 Word 用改寫後的內容，不出現原文', async ({ page }) => {
  test.setTimeout(120_000);
  await openFeedback(page, DUP_ROWS.slice(2));
  await step(page, '統計').click();
  await page.locator('.class-list').getByRole('button', { name: /林雅婷/ }).click();
  const comment = page.getByTestId('comment');
  await comment.getByRole('button', { name: '改寫', exact: true }).click();
  await comment.getByRole('textbox', { name: '改寫' }).fill('老師潤飾過的說法');
  await comment.getByRole('button', { name: '儲存改寫內容' }).click();
  await expect(comment).toContainText('已改寫');

  await step(page, '輸出').click();
  await page.getByRole('radio', { name: '學生版' }).click();
  await page.getByRole('button', { name: '先預覽學生版' }).click();
  await expect(page.getByTestId('preview')).toContainText('老師潤飾過的說法');
  await expect(page.getByTestId('preview')).not.toContainText('另一位同學的留言');
  await page.getByRole('checkbox', { name: /我已逐則看過預覽/ }).check();
  await page.getByRole('button', { name: '預覽過了' }).click();
  const [one] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByRole('button', { name: '這一位 Word' }).click()]);
  const text = await zipText(await one.path());
  expect(text).toContain('老師潤飾過的說法');
  expect(text).not.toContain('另一位同學的留言');
});

test('英文介面輸出：班級總表可下載，文件內容維持中文（2026-11-14 裁示）', async ({ page }) => {
  test.setTimeout(120_000);
  await openFeedback(page, DUP_ROWS.slice(2));
  await toEnglish(page);
  await page.locator('.stepper button').nth(3).click();
  await expect(page.getByRole('heading', { name: 'Output', level: 1 })).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByRole('button', { name: /^Excel/ }).first().click()]);
  const text = await zipText(await file.path());
  expect(text).toContain('林雅婷');
  expect(text).toContain('座號');
});
