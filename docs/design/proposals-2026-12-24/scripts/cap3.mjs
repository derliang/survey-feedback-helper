// 現況截圖與實際輸出（全部虛構資料）。用法：node cap.mjs <repo> <out> [desktop|phone]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const [repo, out, only] = process.argv.slice(2);
const require = createRequire(join(repo, 'package.json'));
const { chromium } = require('@playwright/test');
const { strToU8, zipSync } = require('fflate');
mkdirSync(out, { recursive: true });

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const col = (i) => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26));
function makeXlsx(headers, rows) {
  const data = [headers, ...rows]
    .map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => typeof v === 'number' ? `<c r="${col(ci)}${ri + 1}"><v>${v}</v></c>` : `<c r="${col(ci)}${ri + 1}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`).join('')}</row>`)
    .join('');
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return Buffer.from(zipSync({
    '[Content_Types].xml': strToU8(`${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`),
    '_rels/.rels': strToU8(`${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="表單回應 1" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(`${X}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${data}</sheetData></worksheet>`),
  }));
}

// ── 虛構資料 ──
const F = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
const G = ['小明', '小華', '大文', '美玲'];
const names = Array.from({ length: 35 }, (_, i) => F[i % 10] + G[Math.floor(i / 10)]);
let seed = 7;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const COMMENTS = ['講得很清楚，例子很好懂', '投影片排版乾淨，重點一看就知道', '聲音可以再大一點', '跟台下有互動，不會想睡', '內容很充實，但時間有點超過', '眼神可以多看大家', '書的重點整理得很好', '結尾的提問很有意思', '', ''];
const LONG = '參考資料放在這裡 https://example.com/reading-notes/2026/autumn-semester/group-presentation-materials/final-version-with-appendix-and-references?from=classroom&lang=zh-TW 可以看看';
const FB_HEAD = ['時間戳記', '我的名字', '我的座號', '被回饋者姓名', '她的座號', '她的書名', '簡報內容（充實度）：', '表達清楚', '創意', '台風', '同學的具體回饋'];
const FB_ROWS = [];
for (let k = 1; k <= 4; k++)
  for (let i = 0; i < 35; i++) {
    const t = (i + k * 3) % 35;
    FB_ROWS.push([`2026-10-12 13:${String((FB_ROWS.length) % 60).padStart(2, '0')}:10`, names[i], i + 1, names[t], t + 1, pick(['小王子', '夢的解析', '被討厭的勇氣']), 6 + Math.floor(rnd() * 5), 5 + Math.floor(rnd() * 6), 5 + Math.floor(rnd() * 6), 6 + Math.floor(rnd() * 5), t === 0 && k === 1 ? LONG : pick(COMMENTS)]);
  }
const OP_HEAD = ['時間戳記', '課程滿意度', '喜歡的學習方式', '想參加的活動', '其他建議'];
const SUG = ['希望多做實驗', '作業可以少一點', '老師講解很清楚', '進度太快', '期待戶外教學', '分組討論很有趣', '謝謝老師', '', '', LONG];
const OP_ROWS = Array.from({ length: 34 }, (_, i) => [`2026-10-10 10:${String(i).padStart(2, '0')}:00`, pick([5, 5, 4, 4, 4, 3, 3, 2, 1]), pick(['實作', '實作', '討論', '講述']), pick(['籃球, 閱讀', '閱讀', '籃球', '手作', '籃球, 手作', '閱讀, 手作']), SUG[i % SUG.length]]);
const POSTS = ['班長', '副班長'];
const VOTE_HEAD = ['時間戳記', '你的座號', ...POSTS];
const VOTE_ROWS = Array.from({ length: 33 }, (_, i) => [`2026-09-02 08:${String(i).padStart(2, '0')}:00`, i + 1, pick([names[0], names[0], names[1], names[2]]), pick([names[3], names[4], names[4], names[5]])]);

const file = (name, head, rows) => ({ name, mimeType: 'application/octet-stream', buffer: makeXlsx(head, rows) });
const FILES = {
  fb: file('三年二班讀書報告回饋 (回覆).xlsx', FB_HEAD, FB_ROWS),
  op: file('期末課程意見調查 (回覆).xlsx', OP_HEAD, OP_ROWS),
  vote: file('班級幹部選舉 (回覆).xlsx', VOTE_HEAD, VOTE_ROWS),
};
for (const [k, f] of Object.entries(FILES)) writeFileSync(join(out, `input-${k}.xlsx`), f.buffer);

const PORT = 4631;
const srv = spawn(process.execPath, [join(repo, 'scripts/serve-dist.mjs')], { cwd: repo, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 900));
const URL0 = `http://localhost:${PORT}/survey-feedback-helper/`;
const browser = await chromium.launch();
const log = [];

const VIEWS = { desktop: { viewport: { width: 1280, height: 800 } }, phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } };

async function run(dev) {
  const shot = async (page, name) => {
    await page.waitForTimeout(350);
    const vp = VIEWS[dev].viewport;
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: vp.width, height: Math.max(vp.height, Math.min(h, 2400)) });
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(out, `${dev}-${name}.png`) });
    await page.setViewportSize(vp);
    log.push(`${dev}-${name}`);
  };
  const step = (page, n) => page.locator('.stepper').getByRole('button', { name: new RegExp(n) }).click();
  const rail = (page, n) => page.locator('.rail').getByRole('button', { name: new RegExp(String.raw`^\d?\s*` + n) }).click();
  const attempt = async (label, fn) => {
    try { await fn(); } catch (e) { log.push(`FAIL ${dev} ${label}: ${String(e.message).split('\n')[0]}`); }
  };
  const ctx = await browser.newContext({ ...VIEWS[dev], acceptDownloads: true, locale: 'zh-TW' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  const open = async (kind = 'fb') => {
    await page.goto(URL0);
    await page.reload();
    await page.waitForSelector('[data-testid="file-input"]', { state: 'attached' });
    await page.getByTestId('file-input').setInputFiles(FILES[kind]);
    await page.waitForTimeout(600);
  };
  const top = async (name) => page.getByRole('button', { name: new RegExp(name) }).first().click();
  const back = async () => { await page.goto(URL0); await page.reload(); await page.waitForTimeout(600); };
  await attempt('editor', async () => {
    await back(); await open('fb'); await page.getByRole('button', { name: /^範本/ }).first().click(); await page.waitForTimeout(900);
    await page.getByRole('button', { name: /⋯|更多/ }).nth(2).click(); await page.waitForTimeout(400);
    log.push('MENU ' + (await page.locator('button:visible,[role=menuitem]:visible').allInnerTexts()).join('|').replace(/\n/g,' '));
    await page.getByRole('button', { name: /^編輯|複製並編輯|開啟編輯/ }).first().click(); await page.waitForTimeout(2000); await shot(page, 'x-editor');
  });
  await attempt('course', async () => {
    await back();
    const head = ['時間戳記', '班級', '座號', '姓名', '第一志願', '第二志願', '第三志願'];
    const C = ['桌遊', '熱舞', '攝影', '烘焙', '羽球'];
    const rows = names.map((n, i) => { const a = i % 5 < 2 ? 0 : i % 5; return [`2026-09-01 08:${String(i).padStart(2, '0')}:00`, '302', i + 1, n, C[a], C[(a + 1) % 5], C[(a + 2) % 5]]; });
    await page.getByTestId('file-input').setInputFiles(file('社團志願 (回覆).xlsx', head, rows));
    await page.waitForTimeout(600);
    await rail(page, '問卷類型'); await page.getByRole('radio', { name: /選課/ }).click();
    await page.getByRole('button', { name: /確認，下一步/ }).click(); await shot(page, 'x-course-map');
    await page.getByRole('button', { name: /完成對應/ }).click(); await page.waitForTimeout(500);
    log.push('BTN ' + (await page.locator('button:visible').allInnerTexts()).join('|').replace(/\n/g,' '));
    await page.locator('.actbar .btn.primary').click(); await page.waitForTimeout(900); await shot(page, 'x-course');
    await step(page, '準備資料').catch(() => {});
    await page.locator('.stepper').getByRole('button', { name: /名額與分配/ }).click(); await page.waitForTimeout(600);
    const inputs = page.locator('main input[type="number"], main input[inputmode="numeric"]');
    const n = await inputs.count(); log.push('inputs ' + n);
    for (let i = 0; i < n; i += 2) await inputs.nth(i).fill('8');
    await page.locator('.actbar .btn.primary').click(); await page.waitForTimeout(900); await shot(page, 'x-course-result');
    await page.locator('.stepper').getByRole('button', { name: /輸出/ }).click(); await page.waitForTimeout(1200); await shot(page, 'x-course-out');
    log.push('OUT ' + (await page.locator('main button:visible').allInnerTexts()).join('|').replace(/\n/g,' '));
    if (dev === 'desktop') {
      const ds = [];
      page.on('download', (d) => ds.push(d));
      await page.locator('.actbar .btn.primary').click(); await page.waitForTimeout(5000);
      for (let i = 0; i < ds.length; i++) { const d = ds[i]; await d.saveAs(join(out, 'out-course-' + i + '.' + d.suggestedFilename().split('.').pop())); log.push('dl ' + d.suggestedFilename()); }
    }
  });
  await ctx.close();
}
try {
  for (const d of only ? [only] : ['desktop', 'phone']) await run(d);
} finally {
  await browser.close();
  srv.kill();
  console.log(log.join('\n'));
}
