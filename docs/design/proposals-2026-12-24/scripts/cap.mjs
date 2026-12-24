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
  for (const kind of ['fb', 'op', 'vote']) {
    const ctx = await browser.newContext({ ...VIEWS[dev], acceptDownloads: true, locale: 'zh-TW' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    await attempt(kind, async () => {
      await page.goto(URL0);
      await page.waitForSelector('[data-testid="file-input"]', { state: 'attached' });
      if (kind === 'fb') await shot(page, 'home');
      await page.getByTestId('file-input').setInputFiles(FILES[kind]);
      await page.waitForTimeout(700);
      await shot(page, `${kind}-1prep`);
      await attempt('type', async () => {
        await rail(page, '問卷類型');
        await shot(page, `${kind}-2type`);
        await page.getByRole('radio', { name: kind === 'fb' ? /回饋/ : kind === 'op' ? /意見調查/ : /票選/ }).first().click();
        await page.getByRole('button', { name: /確認，下一步/ }).click();
        await shot(page, `${kind}-3map`);
        await page.getByRole('button', { name: /完成對應/ }).click();
        await shot(page, `${kind}-4after`);
      });
      if (kind === 'fb' && dev === 'desktop') {
        await attempt('roster', async () => { await step(page, '準備資料'); await rail(page, '學生名單'); await shot(page, 'fb-roster'); });
      }
      await attempt('stats', async () => {
        await step(page, '統計');
        await page.waitForTimeout(900);
        await shot(page, `${kind}-5stats`);
        if (kind === 'op' && dev === 'desktop') await attempt('chartimg', async () => {
          const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByRole('button', { name: /下載這張圖表/ }).first().click()]);
          await d.saveAs(join(out, 'out-op-chart.' + d.suggestedFilename().split('.').pop()));
          log.push('chart <= ' + d.suggestedFilename());
        });
      });
      await attempt('output', async () => {
        await step(page, '輸出');
        await page.waitForTimeout(1500);
        await shot(page, `${kind}-6out`);
      });
      if (dev === 'desktop') {
        const dl = async (label, loc) => attempt(label, async () => {
          const [d] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), loc.click()]);
          const ext = d.suggestedFilename().split('.').pop();
          await d.saveAs(join(out, `out-${kind}-${label}.${ext}`));
          log.push(`out-${kind}-${label}.${ext} <= ${d.suggestedFilename()}`);
          await page.waitForTimeout(600);
        });
        const card = page.locator('.out-dl, main');
        if (kind === 'fb') {
          const eq = page.locator('.out-eq button');
          await dl('class-xlsx', eq.nth(0));
          await dl('class-docx', eq.nth(1));
          await dl('class-pdf', eq.nth(2));
          await dl('one-docx', page.locator('.out-pers button').nth(0));
          await dl('one-pdf', page.locator('.out-pers button').nth(1));
          await attempt('adv', async () => {
            await page.getByRole('radio', { name: '個人回饋單（進階版）' }).click({ force: true });
            await page.waitForTimeout(800);
            await dl('adv-pdf', page.locator('.out-pers button').nth(1));
            await page.getByRole('radio', { name: '個人回饋單', exact: true }).click({ force: true });
            await page.waitForTimeout(500);
          });
          await attempt('print', async () => {
            await page.evaluate(() => {
              window.__print = null;
              const o = new MutationObserver(() => {
                const f = document.querySelector('iframe[aria-hidden="true"]');
                if (f && f.srcdoc) window.__print = f.srcdoc;
              });
              o.observe(document.body, { childList: true, subtree: true });
            });
            await page.locator('.out-more > button').click();
            await page.getByRole('menuitem').click();
            await page.waitForFunction(() => window.__print, null, { timeout: 60000 });
            writeFileSync(join(out, 'out-fb-print.html'), await page.evaluate(() => window.__print));
          });
        } else {
          for (const f of ['Excel', 'Word', 'PDF']) await dl(f.toLowerCase(), card.getByRole('button', { name: new RegExp(f) }).first());
        }
      }
    });
    await ctx.close();
  }
}
try {
  for (const d of only ? [only] : ['desktop', 'phone']) await run(d);
} finally {
  await browser.close();
  srv.kill();
  console.log(log.join('\n'));
}
