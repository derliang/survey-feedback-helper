// 產生「建議稿」HTML 並截成圖。全部虛構資料。用法：node build.mjs <repo> <outDir> [名稱過濾]
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { names, FB_ROWS } from './data.mjs';

const [repo, out, filter] = process.argv.slice(2);
const require = createRequire(join(repo, 'package.json'));
const { chromium } = require('@playwright/test');
mkdirSync(join(out, 'src'), { recursive: true });

const tokens = readFileSync(join(repo, 'docs/design/tokens.css'), 'utf8');

// ── 由虛構資料算出的數字（與現況截圖一致） ──
const ITEMS = ['簡報內容（充實度）', '表達清楚', '創意', '台風'];
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const f1 = (n) => n.toFixed(1);
const students = names.map((name, i) => {
  const rows = FB_ROWS.filter((r) => r[4] === i + 1);
  const vals = [6, 7, 8, 9].map((c) => avg(rows.map((r) => r[c])));
  return { seat: i + 1, name, vals, mean: avg(vals), n: rows.length, comments: rows.map((r) => r[10]).filter(Boolean) };
});
const classMeans = [0, 1, 2, 3].map((k) => avg(students.map((s) => s.vals[k])));
const classOverall = avg(students.map((s) => s.mean));
const ranked = [...students].sort((a, b) => b.mean - a.mean);
ranked.forEach((s) => (s.rank = 1 + ranked.filter((o) => +f1(o.mean) > +f1(s.mean)).length));
const me = students[0];
const signed = (d) => (Math.abs(d) < 0.05 ? '±0.0' : (d > 0 ? '+' : '') + f1(d));

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const pin = (n, style = '') => `<i class="pin" style="${style}">${n}</i>`;

/* ═══════════ UI 共用 ═══════════ */
const uiCss = `${tokens}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font-family:var(--font);font-size:14px;line-height:1.55}
.pin{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:999px;background:#e0007a;color:#fff;font:700 13px/1 var(--font);font-style:normal;flex:none;box-shadow:0 0 0 2px #fff;position:relative;z-index:5;vertical-align:middle;margin-left:6px}
.bar{height:56px;background:var(--card);border-bottom:1px solid var(--line-soft);display:flex;align-items:center;gap:14px;padding:0 24px;white-space:nowrap}
.logo{width:28px;height:28px;border-radius:7px;background:var(--accent);display:grid;place-items:center;color:#fff;font-weight:700;font-size:15px}
.brand{font-weight:700;font-size:16px}
.steps{display:flex;gap:4px;margin:0 auto}
.stp{padding:0 16px;height:40px;display:flex;align-items:center;gap:7px;border-bottom:3px solid var(--line);color:var(--ink3);font-weight:600;font-size:13px}
.stp.on{border-color:var(--accent);color:var(--accent-ink)}
.stp.done{border-color:var(--accent);color:var(--ink2)}
.stp b{width:20px;height:20px;border-radius:999px;border:2px solid currentColor;display:grid;place-items:center;font-size:11px}
.stp.done b{background:var(--accent);border-color:var(--accent);color:#fff}
.status{display:flex;align-items:center;gap:8px;height:36px;border:1px solid var(--warn-bar);background:var(--warn-soft);color:var(--warn);border-radius:999px;padding:0 14px;font-size:13px;font-weight:600}
.lnk{color:var(--accent-ink);font-weight:600}
.wrap{max-width:1240px;margin:0 auto;padding:24px}
h1{font-size:24px;margin:0;line-height:1.3}
h2{font-size:17px;margin:0;line-height:1.35}
.meta{color:var(--ink3);font-size:13px}
.card{background:var(--card);border:1px solid var(--line-soft);border-radius:12px;box-shadow:0 1px 2px var(--shadow-sm);padding:18px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:48px;padding:0 20px;border-radius:8px;border:1px solid var(--ink3);background:var(--card);color:var(--ink);font-weight:600;font-size:15px;white-space:nowrap}
.btn.p{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.btn.g{border-color:transparent;background:transparent;color:var(--accent-ink);padding:0 8px}
.btn.sm{height:44px;font-size:14px;padding:0 14px}
.tag{display:inline-flex;align-items:center;height:24px;padding:0 8px;border-radius:6px;background:var(--sunk);color:var(--ink2);font-size:12px;font-weight:600}
.tag.w{background:var(--warn-soft);color:var(--warn)} .tag.ok{background:var(--ok-soft);color:var(--ok)} .tag.a{background:var(--accent-soft);color:var(--accent-ink)}
.seg{display:flex;background:var(--sunk);border-radius:8px;padding:3px;gap:3px}
.seg span{flex:1;height:38px;display:grid;place-items:center;border-radius:6px;font-weight:600;color:var(--ink2);padding:0 14px;white-space:nowrap}
.seg span.on{background:var(--card);color:var(--accent-ink);box-shadow:0 1px 3px var(--shadow)}
.inp{height:44px;border:1px solid var(--ink3);border-radius:8px;background:var(--card);display:flex;align-items:center;justify-content:space-between;padding:0 12px;color:var(--ink);font-size:14px}
.row{display:flex;align-items:center;gap:12px} .col{display:flex;flex-direction:column;gap:12px}
.sp{flex:1}
.act{height:72px;border-top:1px solid var(--line-soft);background:var(--card);display:flex;align-items:center;justify-content:flex-end;gap:10px;padding:0 24px}
/* 手機 */
.ph{width:390px;background:var(--paper)}
.ph .top{height:52px;background:var(--card);display:flex;align-items:center;gap:10px;padding:0 16px;border-bottom:1px solid var(--line-soft)}
.ph .psteps{display:flex;gap:6px;background:var(--card);padding:6px 16px 8px;border-bottom:1px solid var(--line-soft)}
.ph .psteps span{flex:1;border-top:4px solid var(--line);padding-top:4px;text-align:center;font-size:11px;color:var(--ink3);font-weight:600}
.ph .psteps span.on{border-color:var(--accent);color:var(--accent-ink)} .ph .psteps span.done{border-color:var(--accent)}
.ph .body{padding:16px;display:flex;flex-direction:column;gap:12px}
.ph .pact{border-top:1px solid var(--line-soft);background:var(--card);display:flex;gap:10px;padding:10px 16px 14px}
.ph .pact .btn{flex:1}
.ph .pact.one .btn{flex:none;height:52px}
.ph h1{font-size:21px}
`;

const appbar = (step, file, extra = '') => `<div class="bar"><span class="logo">✓</span><span class="brand">問卷回饋小幫手</span><span class="meta">${file}</span>
<div class="steps">${['開啟問卷', '準備資料', '統計', '輸出'].map((s, i) => `<div class="stp ${i + 1 === step ? 'on' : i + 1 < step ? 'done' : ''}"><b>${i + 1 < step ? '✓' : i + 1}</b>${s}</div>`).join('')}</div>${extra}<span class="btn g sm">重新開始</span><span class="btn sm">設定</span></div>`;
const phoneTop = (step) => `<div class="top"><span class="logo">✓</span><span class="brand">問卷回饋小幫手</span><span class="sp"></span><span class="status" style="height:30px;padding:0 10px;font-size:12px">● 尚未保存</span></div>
<div class="psteps">${['開啟', '準備', '統計', '輸出'].map((s, i) => `<span class="${i + 1 === step ? 'on' : i + 1 < step ? 'done' : ''}">${s}</span>`).join('')}</div>`;

const UI = {};

/* ── 首頁 ── */
const homeSteps = [['1', '從 Google 表單下載回覆', '試算表 → 檔案 → 下載 → Excel'], ['2', '把檔案放進來', '欄位自動辨識，你只需要確認'], ['3', '拿到報表與回饋單', 'PDF、Word、Excel 都能下載']];
const thumbs = ['個人回饋單', '班級總表', '意見調查報告'];
const thumb = (t, k) => `<div style="flex:1"><div style="aspect-ratio:${k === 1 ? '1.41' : '.71'};background:#fffdf9;border:1px solid var(--line);border-radius:6px;padding:8px;overflow:hidden">
<div style="height:6px;width:55%;background:#a84f00;border-radius:3px"></div><div style="display:flex;gap:4px;margin:7px 0"><i style="flex:1;height:18px;background:#ffecd2;border-radius:3px"></i><i style="flex:1;height:18px;background:#f4eee4;border-radius:3px"></i><i style="flex:1;height:18px;background:#f4eee4;border-radius:3px"></i></div>
${[82, 66, 91, 58, 74, 63, 80].slice(0, k === 1 ? 4 : 7).map((w) => `<div style="height:5px;margin:6px 0;background:#efe8dc;border-radius:3px"><div style="height:5px;width:${w}%;background:#2554d8;border-radius:3px"></div></div>`).join('')}</div><div class="meta" style="text-align:center;margin-top:4px">${t}</div></div>`;

UI['ui-home-desktop'] = { w: 1280, body: `
<div class="bar"><span class="logo">✓</span><span class="brand">問卷回饋小幫手</span><span class="sp"></span><span class="btn g sm">使用教學</span><span class="btn sm">設定</span></div>
<div class="wrap" style="padding-top:28px">
<h1>把 Google 表單的回覆，變成可以發下去的回饋單</h1>
<p class="meta" style="font-size:15px;margin:6px 0 18px">不用安裝、沒有伺服器，資料只在這台電腦處理。</p>
<div style="display:grid;grid-template-columns:1.35fr 1fr;gap:24px;align-items:start">
<div class="col" style="gap:14px">
<div style="border:2px dashed var(--accent);background:var(--card);border-radius:12px;padding:30px;text-align:center">
<div style="font-size:30px;color:var(--accent)">⭱</div><div style="font-size:18px;font-weight:700">把 Excel 或 CSV 檔拖到這裡${pin(1)}</div>
<div class="row" style="justify-content:center;margin-top:16px"><span class="btn p">選擇 Excel 檔</span><span class="btn">用示範資料試一次</span>${pin(2, 'margin-left:-4px')}</div>
<div class="meta" style="margin-top:12px">之前做過？<span class="lnk">開啟設定檔</span> · Google 試算表直讀尚未開放${pin(3)}</div></div>
<div class="row" style="align-items:stretch">${homeSteps.map((s) => `<div class="card" style="flex:1;padding:14px"><div class="tag a">${s[0]}</div><div style="font-weight:700;margin-top:6px">${s[1]}</div><div class="meta">${s[2]}</div></div>`).join('')}</div>
<div class="row meta">📁 資料夾：尚未選擇 <span class="lnk">選擇資料夾</span><span class="sp"></span><span class="lnk">隱私權政策</span></div>
</div>
<div class="card col"><div class="row"><h2>你會拿到什麼</h2>${pin(4)}</div><div class="row" style="align-items:flex-end">${thumbs.map(thumb).join('')}</div>
<div style="border-top:1px solid var(--line-soft);padding-top:12px"><h2>最近的問卷</h2><div class="meta">選好資料夾後，這裡會列出最近的問卷。</div></div></div>
</div></div>` };

UI['ui-home-phone'] = { w: 390, body: `<div class="ph">
<div class="top"><span class="logo">✓</span><span class="brand">問卷回饋小幫手</span><span class="sp"></span><span class="btn sm">設定</span></div>
<div class="body"><h1>把表單回覆變成可以發下去的回饋單</h1>
<div style="border:2px dashed var(--accent);background:var(--card);border-radius:12px;padding:18px;display:flex;flex-direction:column;gap:10px">
<span class="btn p">選擇 Excel 檔${pin(1)}</span><span class="btn">用示範資料試一次${pin(2)}</span>
<div class="meta" style="text-align:center">之前做過？<span class="lnk">開啟設定檔</span></div></div>
<div class="card col" style="gap:10px;padding:14px">${homeSteps.map((s) => `<div class="row" style="align-items:flex-start"><span class="tag a">${s[0]}</span><div><b>${s[1]}</b><div class="meta">${s[2]}</div></div></div>`).join('')}</div>
<div class="row" style="align-items:flex-end;gap:8px">${thumbs.map(thumb).join('')}</div>
<div class="meta">📁 資料夾：尚未選擇　<span class="lnk">選擇資料夾</span></div></div></div>` };

/* ── 欄位對應 ── */
const need = [['簡報內容（充實度）', '8、9、9', '評分'], ['表達清楚', '6、10、5', '評分'], ['創意', '6、6、8', '評分'], ['台風', '9、9、6', '評分'], ['同學的具體回饋', '跟台下有互動、眼神可以多看大家', '開放意見']];
const sure = [['時間戳記', '2026-10-12 13:00:10', '時間戳記'], ['我的名字', '甲小明、乙小明', '填寫者姓名'], ['我的座號', '1、2、3', '填寫者座號'], ['被回饋者姓名', '丁小明、戊小明', '被評對象姓名'], ['她的座號', '4、5、6', '被評對象座號'], ['她的書名', '小王子、夢的解析', '書名']];
const side = (on) => `<div class="col" style="gap:8px">${[['問卷類型', '已確認', 'ok'], ['欄位對應', '5 欄請確認', 'w'], ['學生名單（選用）', '可略過', ''], ['資料檢查', '下一步', '']].map((s, i) => `<div class="card row" style="padding:12px;${i === on ? 'border-color:var(--accent);background:var(--accent-soft)' : ''}"><b class="tag ${s[2] === 'ok' ? 'ok' : ''}">${s[2] === 'ok' ? '✓' : i + 1}</b><b>${s[0]}</b><span class="sp"></span><span class="tag ${s[2]}">${s[1]}</span></div>`).join('')}</div>`;
const mapRow = (r, warn) => `<div style="display:grid;grid-template-columns:1.1fr 1.4fr 180px 44px;gap:12px;align-items:center;padding:6px 14px;border-top:1px solid var(--line-soft);${warn ? 'background:var(--warn-soft)' : ''}"><b>${r[0]}</b><span class="meta">${r[1]}</span><span class="inp" style="height:40px">${r[2]} <span>▾</span></span><span class="meta" style="text-align:center">✎</span></div>`;

UI['ui-map-desktop'] = { w: 1280, body: `${appbar(2, '三年二班讀書報告回饋.xlsx')}
<div class="wrap" style="display:grid;grid-template-columns:300px 1fr;gap:20px;align-items:start">
<div><h1 style="font-size:20px">三年二班讀書報告回饋</h1><p class="meta" style="margin:2px 0 12px">Excel 檔 · 140 筆回覆 · 11 欄</p>${side(1)}</div>
<div class="col">
<div class="card" style="padding:0;overflow:hidden"><div class="row" style="padding:14px"><h2>請看一下這 5 欄</h2>${pin(1)}<span class="sp"></span><span class="meta">量表範圍</span><div class="seg" style="width:270px"><span>1～5</span><span class="on">0～10</span><span>0～100</span></div>${pin(2)}</div>
<div style="display:grid;grid-template-columns:1.1fr 1.4fr 180px 44px;gap:12px;padding:4px 14px" class="meta"><span>表單題目</span><span>範例答案</span><span>用途（直接改）${pin(3)}</span><span></span></div>${need.map((r) => mapRow(r, true)).join('')}</div>
<div class="card row" style="padding:12px 14px"><span class="tag ok">✓</span><b>已自動判斷 6 欄</b><span class="meta">時間戳記、姓名、座號、被評對象、書名</span><span class="sp"></span><span class="lnk">展開檢查 ▾</span>${pin(4)}</div>
</div></div>
<div class="act"><span class="btn">上一步</span><span class="btn p">這 5 欄沒問題，下一步</span></div>` };

UI['ui-map-phone'] = { w: 390, body: `<div class="ph">${phoneTop(2)}
<div class="body"><div><h1>欄位對應</h1><div class="meta">140 筆回覆 · 11 欄</div></div>
<div class="row"><b>請看一下這 5 欄</b>${pin(1)}</div>
<div class="card" style="padding:0;overflow:hidden">${need.map((r) => `<div class="row" style="min-height:58px;padding:8px 12px;border-top:1px solid var(--line-soft);background:var(--warn-soft)"><div style="min-width:0;flex:1"><b>${r[0]}</b><div class="meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${r[1]}</div></div><span class="inp" style="width:116px;flex:none">${r[2]} ▾</span></div>`).join('')}</div>
<div class="card row" style="padding:12px"><span class="tag ok">✓</span><b>已判斷 6 欄</b><span class="sp"></span><span class="lnk">展開 ▾</span>${pin(4)}</div>
<div class="meta">量表範圍</div><div class="seg"><span>1～5</span><span class="on">0～10</span><span>0～100</span></div></div>
<div class="pact"><span class="btn" style="flex:0 0 96px">上一步</span><span class="btn p">沒問題，下一步</span></div></div>` };

/* ── 統計：報告回饋 ── */
const lo = 6, hi = 9;
const pct = (v) => Math.max(0, Math.min(100, ((v - 0) / 10) * 100));
const barRow = (s, i) => `<div style="display:grid;grid-template-columns:40px 92px 1fr 44px ${'52px '.repeat(4)};gap:10px;align-items:center;min-height:36px;padding:0 14px;border-top:1px solid var(--line-soft);${i === 0 ? 'background:var(--accent-soft)' : ''}">
<span class="meta">${s.rank}</span><b>${s.seat} ${s.name}</b>
<span style="position:relative;height:12px;background:var(--sunk);border-radius:6px"><i style="position:absolute;inset:0 auto 0 0;width:${pct(s.mean)}%;background:${s.mean >= classOverall ? 'var(--accent)' : 'var(--bar-muted)'};border-radius:6px"></i><i style="position:absolute;left:${pct(classOverall)}%;top:-4px;bottom:-4px;width:2px;background:var(--ink)"></i></span>
<b style="text-align:right">${f1(s.mean)}</b>${s.vals.map((v, k) => `<span style="text-align:right;${v - classMeans[k] <= -0.8 ? 'color:var(--warn);font-weight:700' : 'color:var(--ink2)'}">${f1(v)}${v - classMeans[k] <= -0.8 ? '▾' : ''}</span>`).join('')}</div>`;
const itemTiles = (cols) => `<div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:10px">${ITEMS.map((t, k) => { const low = classMeans[k] === Math.min(...classMeans), top = classMeans[k] === Math.max(...classMeans); return `<div class="card" style="padding:12px"><div class="meta" style="white-space:nowrap">${t}</div><div class="row" style="gap:8px"><b style="font-size:24px">${f1(classMeans[k])}</b>${top ? '<span class="tag ok">最高</span>' : ''}${low ? '<span class="tag w">最低</span>' : ''}</div></div>`; }).join('')}</div>`;

UI['ui-stats-fb-desktop'] = { w: 1280, body: `${appbar(3, '三年二班讀書報告回饋.xlsx')}
<div class="wrap col" style="gap:14px">
<div class="row"><div><h1>統計</h1><div class="meta">140 筆回覆 · 35 位被評對象 · <span class="lnk">統計方法說明</span></div></div><span class="sp"></span><div class="card row" style="padding:8px 8px 8px 16px"><b>115 則留言還沒審</b><span class="btn p sm">開始審稿</span></div>${pin(1)}</div>
<div class="row" style="align-items:stretch"><div class="card" style="min-width:180px;padding:12px;background:var(--accent-soft);border-color:var(--accent)"><div class="meta">班級總平均（滿分 10）</div><b style="font-size:30px">${f1(classOverall)}</b></div><div style="flex:1">${itemTiles(4)}</div>${pin(2)}</div>
<div class="card" style="padding:0;overflow:hidden"><div class="row" style="padding:12px 14px"><h2>全班一覽</h2>${pin(3)}<span class="sp"></span><span class="inp" style="width:200px;height:40px;color:var(--ink3)">搜尋姓名或座號</span><div class="seg" style="width:180px"><span class="on">依分數</span><span>依座號</span></div></div>
<div style="display:grid;grid-template-columns:40px 92px 1fr 44px ${'52px '.repeat(4)};gap:10px;padding:4px 14px" class="meta"><span>名次</span><span>學生</span><span>平均（直線＝班級平均 ${f1(classOverall)}）${pin(4)}</span><span></span><span style="text-align:right">內容</span><span style="text-align:right">表達</span><span style="text-align:right">創意</span><span style="text-align:right">台風</span></div>
${ranked.slice(0, 9).map(barRow).join('')}<div class="meta" style="padding:10px 14px;border-top:1px solid var(--line-soft)">其餘 26 位往下捲動；點任一列看這位同學的詳情與留言。▾＝比該項班級平均低 0.8 分以上。${pin(5)}</div></div>
</div><div class="act"><span class="btn">上一步</span><span class="btn p">前往輸出</span></div>` };

UI['ui-stats-fb-phone'] = { w: 390, body: `<div class="ph">${phoneTop(3)}
<div class="body"><div><h1>統計</h1><div class="meta">140 筆回覆 · 35 位</div></div>
<div class="card row" style="padding:8px 8px 8px 14px"><b>115 則留言還沒審</b>${pin(1)}<span class="sp"></span><span class="btn p sm">去審稿</span></div>
<div class="card" style="padding:12px;background:var(--accent-soft);border-color:var(--accent)"><div class="meta">班級總平均（滿分 10）</div><b style="font-size:28px">${f1(classOverall)}</b></div>${itemTiles(2)}
<div class="row"><span class="inp" style="flex:1;color:var(--ink3)">搜尋姓名或座號</span><span class="inp">依分數 ▾</span>${pin(3)}</div>
<div class="card" style="padding:0;overflow:hidden">${ranked.slice(0, 6).map((s) => `<div style="padding:10px 12px;border-top:1px solid var(--line-soft)"><div class="row"><span class="meta" style="width:18px">${s.rank}</span><b>${s.seat} ${s.name}</b><span class="sp"></span><b style="font-size:16px">${f1(s.mean)}</b><span class="meta">›</span></div><div style="position:relative;height:8px;background:var(--sunk);border-radius:4px;margin:6px 0 0 30px"><i style="position:absolute;inset:0 auto 0 0;width:${pct(s.mean)}%;background:var(--accent);border-radius:4px"></i><i style="position:absolute;left:${pct(classOverall)}%;top:-3px;bottom:-3px;width:2px;background:var(--ink)"></i></div></div>`).join('')}</div></div>
<div class="pact"><span class="btn" style="flex:0 0 96px">上一步</span><span class="btn p">前往輸出</span></div></div>` };

/* ── 統計：意見調查 ── */
const DIST = [['1 非常不同意', 2, 6, 's1'], ['2 不同意', 5, 15, 's2'], ['3 普通', 4, 12, 's3'], ['4 同意', 10, 29, 's4'], ['5 非常同意', 13, 38, 's5']];
const SC = { s1: '#cf5f12', s2: '#eaa06a', s3: '#c9bfae', s4: '#7f9be3', s5: '#2554d8' };
const stack = (h) => `<div style="display:flex;height:${h}px;border-radius:6px;overflow:hidden;gap:2px">${DIST.map((d) => `<i style="flex:${d[2]};background:${SC[d[3]]};color:${d[3] === 's3' || d[3] === 's2' || d[3] === 's4' ? '#14171f' : '#fff'};display:grid;place-items:center;font:700 12px var(--font)">${d[2]}%</i>`).join('')}</div>`;
const distRows = DIST.slice().reverse().map((d) => `<div style="display:grid;grid-template-columns:104px 1fr 92px;gap:10px;align-items:center;min-height:30px"><span style="text-align:right;white-space:nowrap">${d[0]}</span><span style="height:14px;background:var(--sunk);border-radius:7px"><i style="display:block;height:14px;width:${d[2]}%;background:${SC[d[3]]};border-radius:7px"></i></span><span class="meta">${d[1]} 人 · ${d[2]}%</span></div>`).join('');

UI['ui-stats-op-desktop'] = { w: 1280, body: `${appbar(3, '期末課程意見調查.xlsx')}
<div class="wrap col" style="gap:14px"><div class="row"><div><h1>統計</h1><div class="meta">34 筆回覆 · <span class="lnk">統計方法說明</span></div></div><span class="sp"></span><div class="seg" style="width:330px"><span class="on">題目</span><span>交叉</span><span>留言 28</span></div></div>
<div style="display:grid;grid-template-columns:250px 1fr;gap:16px;align-items:start">
<div class="col" style="gap:8px">${[['課程滿意度', '平均 3.8', 1], ['喜歡的學習方式', '實作 56%'], ['想參加的活動', '手作 62%'], ['其他建議', '28 則留言']].map((q) => `<div class="card" style="padding:10px 14px;${q[2] ? 'border-color:var(--accent);background:var(--accent-soft)' : ''}"><b>${q[0]}</b><div class="meta">${q[1]}</div></div>`).join('')}${pin(1)}</div>
<div class="card col" style="gap:16px"><div class="row" style="gap:28px;align-items:flex-end"><div><h2>課程滿意度</h2><div class="row" style="align-items:baseline;gap:8px"><b style="font-size:44px;line-height:1.1">3.8</b><span class="meta">平均（1～5）</span></div></div>
${[['中位數', '4'], ['標準差', '1.3'], ['4–5 分', '68%'], ['作答', '34 人']].map((t) => `<div style="border-left:1px solid var(--line);padding-left:16px"><div class="meta">${t[0]}</div><b style="font-size:20px">${t[1]}</b></div>`).join('')}${pin(2)}<span class="sp"></span><span class="btn g sm">下載圖表（PNG）</span></div>
${stack(34)}<div>${distRows}</div><div class="row meta">橘＝不同意、藍＝同意，數字一定標在旁邊。${pin(3)}<span class="sp"></span><span class="lnk">量表標籤、反向題 ▾</span>${pin(4)}</div></div></div></div>
<div class="act"><span class="btn">上一步</span><span class="btn p">前往輸出</span></div>` };

/* ── 輸出頁 ── */
const sheetMini = (scale) => `<div style="width:${640 * scale}px;height:${905 * scale}px;overflow:hidden;box-shadow:0 2px 14px var(--shadow);border-radius:4px;background:#fffdf9"><img src="../img/doc-personal.png" style="width:${640 * scale}px;display:block"></div>`;
UI['ui-output-desktop'] = { w: 1280, body: `${appbar(4, '三年二班讀書報告回饋.xlsx')}
<div class="wrap" style="display:grid;grid-template-columns:300px 1fr 320px;gap:18px;align-items:start">
<div class="col"><div><h1>輸出</h1><div class="meta">三年二班讀書報告回饋</div></div>
<div class="card col"><h2>① 給誰看</h2><div class="seg"><span>教師版</span><span class="on">學生版</span><span>家長版</span></div><div class="meta">不含名次；留言需審過才放入。</div>
<div class="meta">回饋單標題</div><div class="inp">讀書報告回饋 ✎</div></div>
<div class="card col"><h2>② 版型</h2>${[['精緻版（建議）', '摘要＋對照條＋留言卡，1 頁', 1], ['簡潔版', '表格＋留言，省墨']].map((t) => `<div style="border:${t[2] ? '2px solid var(--accent);background:var(--accent-soft)' : '1px solid var(--line)'};border-radius:8px;padding:10px"><b>${t[0]}</b><div class="meta">${t[1]}</div></div>`).join('')}<span class="lnk">編輯範本</span></div>${pin(1)}</div>
<div class="card col" style="align-items:center;background:var(--sunk)"><div class="row" style="align-self:stretch"><b>預覽：這就是下載的樣子</b>${pin(2)}<span class="sp"></span><span class="btn sm">‹</span><span class="inp" style="width:150px">1 甲小明 ▾</span><span class="btn sm">›</span></div>${sheetMini(0.66)}</div>
<div class="col"><div class="card col"><h2>③ 下載</h2><span class="btn p" style="height:56px">下載全班 35 份（PDF）</span>${pin(3)}<div class="meta" style="margin-top:-6px">打包成 1 個 zip</div>
<div class="row"><span class="btn sm" style="flex:1">這一位 PDF</span><span class="btn sm" style="flex:1">這一位 Word</span></div><span class="btn g sm">列印這一位</span></div>
<div class="card col"><b>班級總表（給老師）</b><div class="row"><span class="btn sm" style="flex:1">Excel</span><span class="btn sm" style="flex:1">Word</span><span class="btn sm" style="flex:1">PDF</span></div></div>
<div class="meta">Word 用電腦內建字型，換行可能和 PDF 差一兩個字。</div></div></div>
<div class="act"><span class="btn">回到統計</span></div>` };

UI['ui-output-phone'] = { w: 390, body: `<div class="ph">${phoneTop(4)}
<div class="body"><h1>輸出</h1><div class="seg"><span>教師版</span><span class="on">學生版</span><span>家長版</span></div>
<div class="card col" style="background:var(--sunk);align-items:center;padding:12px"><div class="row" style="align-self:stretch"><span class="btn sm">‹</span><span class="inp" style="flex:1">1 甲小明 ▾</span><span class="btn sm">›</span></div>${sheetMini(0.4)}<span class="lnk">點一下放大檢查${pin(2)}</span></div>
<div class="row"><span class="inp" style="flex:1">版型：精緻版 ▾</span>${pin(1)}</div>
<div class="card col" style="padding:14px"><b>也可以下載</b><div class="row"><span class="btn sm" style="flex:1">這一位 PDF</span><span class="btn sm" style="flex:1">這一位 Word</span></div><div class="row"><span class="meta" style="width:64px">班級總表</span><span class="btn sm" style="flex:1">Excel</span><span class="btn sm" style="flex:1">Word</span><span class="btn sm" style="flex:1">PDF</span></div></div></div>
<div class="pact one" style="flex-direction:column;gap:6px"><span class="btn p">下載全班 35 份（PDF）${pin(3)}</span></div></div>` };

/* ═══════════ 輸出文件（A4，溫暖主題） ═══════════ */
const docCss = `${tokens}
*{box-sizing:border-box}
body{margin:0;background:#8d8f96;font-family:var(--font)}
.page{width:794px;height:1123px;background:var(--doc-paper);color:var(--doc-ink);padding:52px 56px 40px;position:relative;overflow:hidden;font-size:14.5px;line-height:1.6;margin-bottom:16px}
.page.land{width:1123px;height:794px;padding:40px 52px 34px}
.pin{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:999px;background:#e0007a;color:#fff;font:700 14px/1 var(--font);font-style:normal;box-shadow:0 0 0 2px #fff;vertical-align:middle;margin-left:8px}
.run{display:flex;justify-content:space-between;font-size:12px;color:var(--doc-ink2);border-bottom:1px solid var(--doc-line);padding-bottom:6px;margin-bottom:18px}
.foot{position:absolute;left:56px;right:56px;bottom:24px;display:flex;justify-content:space-between;font-size:11.5px;color:var(--doc-ink2)}
.kicker{font-size:12.5px;font-weight:700;color:var(--doc-accent)}
h1{font-size:29px;margin:2px 0;line-height:1.3}
h2{font-size:19px;margin:20px 0 8px;line-height:1.35}
.sub{color:var(--doc-ink2);font-size:13px}
.kpis{display:flex;gap:10px;margin-top:14px}
.kpi{flex:1;background:var(--doc-card);border:1px solid var(--doc-line);border-radius:10px;padding:10px 12px}
.kpi.main{background:var(--doc-accent-soft);border-color:transparent;flex:1.6}
.kpi b{font-size:26px;display:block;line-height:1.25}
.kpi.main b{font-size:42px;color:var(--doc-accent)}
.kpi small{font-size:12px;color:var(--doc-ink2);display:block}
.tip{border-radius:8px;padding:9px 14px;margin-top:12px;background:var(--doc-leaf-soft);color:var(--doc-ink)}
.tip b{color:var(--doc-leaf)}
.tip.o{background:var(--doc-accent-soft)} .tip.o b{color:var(--doc-accent)}
.legend{display:flex;gap:16px;font-size:12px;color:var(--doc-ink2);align-items:center}
.legend i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:5px;vertical-align:-1px}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
th{font-size:12px;color:var(--doc-ink2);font-weight:700;border-bottom:1.5px solid var(--doc-ink);padding:4px 8px;text-align:right}
td{border-bottom:1px solid var(--doc-line);padding:5px 8px;text-align:right}
th:first-child,td:first-child,.l{text-align:left}
.q{background:var(--doc-card);border:1px solid var(--doc-line);border-radius:10px;padding:9px 14px;margin-bottom:7px}
.q small{color:var(--doc-ink2)}
.track{position:relative;height:13px;background:var(--doc-sunk);border-radius:6px}
.track i{position:absolute;top:0;bottom:0;left:0;border-radius:6px;background:var(--doc-s5)}
.track u{position:absolute;top:-4px;bottom:-4px;width:3px;background:var(--doc-accent);text-decoration:none}
`;
const run = (l, r) => `<div class="run"><span>${l}</span><span>${r}</span></div>`;
const foot = (l, r) => `<div class="foot"><span>${l}</span><span>${r}</span></div>`;
const cmpBar = (label, mine, cls, self) => `<div style="display:grid;grid-template-columns:150px 1fr 56px 64px;gap:12px;align-items:center;min-height:38px"><span>${label}</span><span class="track"><i style="width:${mine * 10}%"></i><u style="left:${cls * 10}%"></u></span><b style="font-size:17px;text-align:right">${f1(mine)}</b><span class="sub" style="text-align:right;color:${mine - cls >= 0 ? 'var(--doc-leaf)' : 'var(--doc-accent)'};font-weight:700">${signed(mine - cls)}</span></div>`;

const DOC = {};
const best = ITEMS.map((t, k) => [t, me.vals[k] - classMeans[k]]).sort((a, b) => b[1] - a[1]);
const comments = ['投影片排版乾淨，重點一看就知道', '結尾的提問很有意思', '內容很充實，但時間有點超過'];
const personal = (pins) => `<div class="page">
${run('三年二班 · 讀書報告回饋', '學生版 · 1 號 甲小明')}
<div class="kicker">個人回饋單</div><h1>甲小明 同學的回饋單${pins ? pin(1) : ''}</h1><div class="sub">三年二班 1 號 · 共 ${me.n} 位同學給你回饋</div>
<div class="kpis"><div class="kpi main"><small>同學給你的平均（滿分 10）</small><b>${f1(me.mean)}</b><small>比班級平均 ${f1(classOverall)} 分高 ${f1(me.mean - classOverall)} 分</small></div>
<div class="kpi"><small>最高的項目</small><b>${f1(me.vals[ITEMS.indexOf(best[0][0])])}</b><small>${best[0][0]}</small></div>
<div class="kpi"><small>可以再進步</small><b>${f1(me.vals[ITEMS.indexOf(best.at(-1)[0])])}</b><small>${best.at(-1)[0]}</small></div></div>${pins ? '<div style="text-align:right;height:0">' + pin(2) + '</div>' : ''}
<h2>每個項目的表現${pins ? pin(3) : ''}</h2>
<div class="legend"><span><i style="background:var(--doc-s5)"></i>同學給你的分數</span><span><i style="background:var(--doc-accent);width:3px"></i>班級平均</span><span>右欄：和班級平均相差</span></div>
${ITEMS.map((t, k) => cmpBar(t, me.vals[k], classMeans[k])).join('')}
<h2>同學的話${pins ? pin(4) : ''}</h2>
${comments.map((c) => `<div class="q">「${c}」<small> — 一位同學</small></div>`).join('')}
<div class="tip"><b>老師的話</b><br>小明，這次的提問讓大家很有參與感。下次試著多看看台下的同學。</div>
<div class="tip o"><b>下一步可以試試：${best.at(-1)[0]}</b>　上台前找一位同學聽你講一次，練習站姿和眼神。</div>
${foot('○○中學 · 問卷回饋小幫手 · 給學生本人', '第 1／1 頁' + (pins ? '　' + pin(5) : ''))}</div>`;
DOC['doc-personal'] = { w: 794, body: personal(false) };
DOC['doc-personal-pins'] = { w: 794, body: personal(true) };

/* 班級總表：固定分頁 */
const itemShort = ['內容', '表達', '創意', '台風'];
const maxOf = itemShort.map((_, k) => Math.max(...students.map((s) => s.vals[k])));
const tRow = (s) => `<tr><td class="l">${s.seat}</td><td class="l">${s.name}</td>${s.vals.map((v, k) => `<td style="${v === maxOf[k] ? 'font-weight:700;background:var(--doc-leaf-soft)' : v - classMeans[k] <= -1 ? 'background:var(--doc-accent-soft)' : ''}">${f1(v)}</td>`).join('')}<td><b>${f1(s.mean)}</b></td><td>${s.n}</td></tr>`;
const tHead = `<tr><th class="l" style="width:8%">座號</th><th class="l" style="width:16%">姓名</th>${ITEMS.map((t) => `<th>${t}</th>`).join('')}<th>平均</th><th>評分人數</th></tr>`;
const halfTable = (rows, foot_) => `<table style="font-size:12.5px;line-height:1.35">${tHead.replace(/簡報內容（充實度）/, '內容').replace('表達清楚', '表達').replace('評分人數', '人數')}${rows.map(tRow).join('')}${foot_ ? `<tr style="background:var(--doc-sunk2)"><td></td><td class="l"><b>班級平均</b></td>${classMeans.map((v) => `<td><b>${f1(v)}</b></td>`).join('')}<td><b>${f1(classOverall)}</b></td><td></td></tr>` : ''}</table>`;
const bins = [['8.5 以上', (m) => m >= 8.45], ['8.0–8.4', (m) => m >= 7.95 && m < 8.45], ['7.5–7.9', (m) => m >= 7.45 && m < 7.95], ['7.4 以下', (m) => m < 7.45]].map(([l, f]) => [l, students.filter((s) => f(s.mean)).length]);
DOC['doc-class'] = { w: 1123, body: `<div class="page land">
${run('三年二班 · 讀書報告回饋', '班級總表 · 教師存查')}
<div class="kicker">班級總表</div><h1>三年二班讀書報告回饋${pin(1)}</h1>
<div class="kpis"><div class="kpi main"><small>班級總平均（滿分 10）</small><b>${f1(classOverall)}</b></div><div class="kpi"><small>被評對象</small><b>35 人</b><small>回覆 140 筆</small></div><div class="kpi"><small>最高項目</small><b>${f1(Math.max(...classMeans))}</b><small>${ITEMS[classMeans.indexOf(Math.max(...classMeans))]}</small></div><div class="kpi"><small>最低項目</small><b>${f1(Math.min(...classMeans))}</b><small>${ITEMS[classMeans.indexOf(Math.min(...classMeans))]}</small></div></div>
<div style="display:grid;grid-template-columns:1.4fr 1fr;gap:36px;margin-top:8px"><div><h2>各項班級平均</h2>${ITEMS.map((t, k) => `<div style="display:grid;grid-template-columns:150px 1fr 40px;gap:12px;align-items:center;min-height:38px"><span>${t}</span><span class="track"><i style="width:${classMeans[k] * 10}%"></i></span><b>${f1(classMeans[k])}</b></div>`).join('')}</div>
<div><h2>總平均分布（人數）${pin(2)}</h2>${bins.map(([l, n]) => `<div style="display:grid;grid-template-columns:80px 1fr 46px;gap:12px;align-items:center;min-height:38px"><span>${l}</span><span class="track"><i style="width:${(n / 35) * 100 * 1.8}%;background:var(--doc-s4)"></i></span><b>${n} 人</b></div>`).join('')}</div></div>
<div class="tip o" style="margin-top:22px"><b>重點</b>　全班「${ITEMS[classMeans.indexOf(Math.min(...classMeans))]}」平均最低，下次可以先示範。名次與逐人分數在下一頁。</div>
${foot('○○中學 · 三年二班 · 含學生資料，請依學校規範保管', '第 1／2 頁')}</div>
<div class="page land">${run('三年二班 · 讀書報告回饋', '班級總表 · 逐人分數（依座號）')}
<div style="display:grid;grid-template-columns:1fr 1fr;gap:28px">${halfTable(students.slice(0, 18))}${halfTable(students.slice(18), true)}</div>
<div class="legend" style="margin-top:12px"><span><i style="background:var(--doc-leaf-soft);border:1px solid var(--doc-leaf)"></i>粗體綠底＝該項全班最高</span><span><i style="background:var(--doc-accent-soft);border:1px solid var(--doc-accent)"></i>橘底＝比班級平均低 1 分以上</span>${pin(3)}</div>
${foot('○○中學 · 三年二班', '第 2／2 頁　' + pin(4))}</div>` };

/* 意見調查報告 */
const opQ = [['喜歡的學習方式', '單選', [['實作', 19, 56], ['講述', 9, 26], ['討論', 6, 18]]], ['想參加的活動', '複選，比例以作答 34 人為基準，加總超過 100%', [['手作', 21, 62], ['閱讀', 17, 50], ['籃球', 14, 41]]]];
const optBars = (rows) => rows.map((o, i) => `<div style="display:grid;grid-template-columns:90px 1fr 100px;gap:12px;align-items:center;min-height:30px"><span>${o[0]}</span><span class="track"><i style="width:${o[2]}%;background:${i ? 'var(--doc-s4)' : 'var(--doc-accent)'}"></i></span><span class="sub">${o[1]} 人 · ${o[2]}%</span></div>`).join('');
const docStack = `<div style="display:flex;height:30px;gap:2px;border-radius:6px;overflow:hidden">${DIST.map((d) => `<i style="flex:${d[2]};background:var(--doc-${d[3]});display:grid;place-items:center;font:700 12px var(--font);color:${d[3] === 's1' || d[3] === 's5' ? '#fff' : 'var(--doc-ink)'}">${d[2]}%</i>`).join('')}</div>`;
const groups = [['希望多做實驗', 4], ['作業可以少一點', 4], ['老師講解很清楚', 4], ['進度太快', 4], ['期待戶外教學', 3], ['分組討論很有趣', 3], ['謝謝老師', 3]];
DOC['doc-opinion'] = { w: 794, body: `<div class="page">${run('三年二班 · 期末課程意見調查', '班級報告 · 教師版')}
<div class="kicker">意見調查</div><h1>期末課程意見調查${pin(1)}</h1><div class="sub">34 份回覆 · 4 題 · 產生日期 2026/12/24</div>
<div class="kpis"><div class="kpi main"><small>課程滿意度（1～5）</small><b>3.8</b><small>中位數 4 · 標準差 1.3</small></div><div class="kpi"><small>給 4–5 分</small><b>68%</b><small>23 人</small></div><div class="kpi"><small>最受歡迎的方式</small><b>實作</b><small>19 人 · 56%</small></div><div class="kpi"><small>開放留言</small><b>28 則</b><small>6 人沒填</small></div></div>
<h2>重點發現${pin(2)}</h2><ul style="margin:0;padding-left:20px"><li>滿意度 3.8，有 68% 給 4–5 分，但仍有 21% 給 1–2 分。</li><li>最喜歡「實作」（56%），「討論」最少（18%）。</li><li>想參加的活動以「手作」最多（62%）。</li></ul>
<h2>課程滿意度${pin(3)}</h2><div class="legend" style="margin-bottom:6px">${[['s1', '1 非常不同意'], ['s2', '2 不同意'], ['s3', '3 普通'], ['s4', '4 同意'], ['s5', '5 非常同意']].map((l) => `<span><i style="background:var(--doc-${l[0]})"></i>${l[1]}</span>`).join('')}</div>${docStack}
<table style="margin-top:8px;font-size:13px"><tr><th class="l">分數</th><th>1</th><th>2</th><th>3</th><th>4</th><th>5</th></tr><tr><td class="l">人數</td><td>2</td><td>5</td><td>4</td><td>10</td><td>13</td></tr></table>
${opQ.map((q) => `<h2>${q[0]}</h2><div class="sub" style="margin-bottom:4px">${q[1]}</div>${optBars(q[2])}`).join('')}
${foot('○○中學 · 問卷回饋小幫手', '第 1／2 頁')}</div>
<div class="page">${run('三年二班 · 期末課程意見調查', '班級報告 · 教師版')}
<h2 style="margin-top:0">其他建議（28 則）${pin(4)}</h2><div class="sub">完全相同的句子合併計次；完整原文在 Excel 的「開放意見」工作表。</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">${groups.map((g) => `<div class="q" style="margin:0;display:flex;justify-content:space-between;gap:8px"><span>「${g[0]}」</span><b style="color:var(--doc-accent)">× ${g[1]}</b></div>`).join('')}</div>
<div class="q" style="margin-top:8px;overflow-wrap:anywhere">「參考資料放在這裡 https://example.com/reading-notes/2026/autumn-semester/group-presentation-materials/final-version-with-appendix-and-references?from=classroom&amp;lang=zh-TW 可以看看」<b style="color:var(--doc-accent)">× 3</b>${pin(5)}</div>
${foot('○○中學 · 問卷回饋小幫手', '第 2／2 頁')}</div>` };

/* 票選結果 */
const posts = [['班長', [['甲小明', 21], ['丙小明', 8], ['乙小明', 4]]], ['副班長', [['戊小明', 16], ['丁小明', 9], ['己小明', 8]]]];
DOC['doc-vote'] = { w: 794, body: `<div class="page">${run('三年二班 · 班級幹部選舉', '公告版')}
<div class="kicker">票選結果</div><h1>班級幹部選舉</h1><div class="sub">共 33 張票 · 產生日期 2026/12/24</div>
<div class="kpis">${posts.map((p) => `<div class="kpi main" style="flex:1;text-align:center"><small>${p[0]} 當選</small><b>${p[1][0][0]}</b><small>${p[1][0][1]} 票 · ${Math.round((p[1][0][1] / 33) * 100)}%</small></div>`).join('')}</div>${pin(1)}
${posts.map((p) => `<h2>${p[0]}（名額 1）</h2>${p[1].map((c, i) => `<div style="display:grid;grid-template-columns:130px 1fr 110px;gap:12px;align-items:center;min-height:36px"><span>${c[0]}${i === 0 ? ' <b style="color:var(--doc-leaf);font-size:12px">當選</b>' : ''}</span><span class="track"><i style="width:${(c[1] / 33) * 100}%;background:${i ? 'var(--doc-s3)' : 'var(--doc-s5)'}"></i></span><span class="sub">${c[1]} 票 · ${Math.round((c[1] / 33) * 100)}%</span></div>`).join('')}`).join('')}
<div class="tip">票數檢查：依目前設定的規則，沒有需要確認的票。無同票，未抽籤。${pin(2)}</div>
<div style="display:flex;gap:40px;margin-top:70px"><span style="flex:1;border-top:1px solid var(--doc-ink);padding-top:4px" class="sub">導師簽名</span><span style="flex:1;border-top:1px solid var(--doc-ink);padding-top:4px" class="sub">公布日期</span></div>${pin(3)}
${foot('○○中學 · 問卷回饋小幫手', '第 1／1 頁')}</div>` };

/* Excel 示意 */
const xl = (cells) => cells;
const xCols = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const xGrid = `40px 60px 110px 130px 100px 100px 100px 90px 90px`;
const xr = (n, vals, st = () => '') => `<div style="display:grid;grid-template-columns:${xGrid};"><span class="xh">${n}</span>${vals.map((v, i) => `<span class="xc" style="${st(i, v)}">${v}</span>`).join('')}</div>`;
const xlsxBody = `<div style="width:860px;background:#fff;color:#33291f;font-size:13px;border:1px solid #c9c9c9">
<div style="display:grid;grid-template-columns:${xGrid}"><span class="xh"></span>${xCols.map((c) => `<span class="xh">${c}</span>`).join('')}</div>
<div style="display:grid;grid-template-columns:40px 1fr"><span class="xh">1</span><span class="xc" style="font-size:18px;font-weight:700;color:#a84f00">三年二班讀書報告回饋　班級總表${pin(1)}</span></div>
<div style="display:grid;grid-template-columns:40px 1fr"><span class="xh">2</span><span class="xc" style="color:#66554a">140 筆回覆 · 35 人 · 班級總平均 ${f1(classOverall)} · 產生日期 2026/12/24</span></div>
${xr(3, ['座號', '姓名', ...ITEMS.map((t) => t.replace('（充實度）', '')), '平均', '評分人數'], () => 'background:#a84f00;color:#fff;font-weight:700;text-align:center')}
${students.slice(0, 9).map((s, r) => xr(r + 4, [s.seat, s.name, ...s.vals.map(f1), f1(s.mean), s.n], (i) => (i >= 2 && i <= 5 ? `text-align:right;background:linear-gradient(90deg,#cfd9f6 ${s.vals[i - 2] * 10}%,${r % 2 ? '#faf5ec' : '#fff'} ${s.vals[i - 2] * 10}%)` : `text-align:${i === 1 ? 'left' : 'right'};${r % 2 ? 'background:#faf5ec;' : ''}${i === 6 ? 'font-weight:700' : ''}`))).join('')}
${xr('…', ['', '…', '', '', '', '', '', ''])}
${xr(39, ['', '班級平均', ...classMeans.map(f1), f1(classOverall), ''], (i) => `font-weight:700;background:#ffecd2;text-align:${i === 1 ? 'left' : 'right'}`)}
<div style="display:flex;gap:2px;padding:6px 8px;background:#efefef;border-top:1px solid #c9c9c9"><span class="xt on">班級總表</span><span class="xt">逐題統計</span><span class="xt">留言</span>${pin(2)}<span style="margin-left:auto;color:#666">凍結：標題列與姓名欄${pin(3)}</span></div></div>`;
DOC['doc-xlsx'] = { w: 860, extra: '.xh{background:#efefef;border-right:1px solid #c9c9c9;border-bottom:1px solid #c9c9c9;text-align:center;color:#555;font-size:12px;padding:3px 0}.xc{border-right:1px solid #ddd;border-bottom:1px solid #ddd;padding:3px 8px;white-space:nowrap;overflow:hidden}.xt{padding:4px 14px;background:#ddd;font-size:12px}.xt.on{background:#fff;font-weight:700}', body: xlsxBody };

/* 圖表圖片 */
DOC['doc-chart'] = { w: 794, body: `<div style="width:794px;background:var(--doc-paper);color:var(--doc-ink);padding:28px 32px 20px">
<div style="font-size:22px;font-weight:700">課程滿意度${pin(1)}</div><div style="color:var(--doc-ink2);font-size:13px;margin-bottom:14px">期末課程意見調查 · 34 人作答 · 平均 3.8（1～5）</div>
${DIST.slice().reverse().map((d) => `<div style="display:grid;grid-template-columns:120px 1fr 100px;gap:12px;align-items:center;min-height:38px"><span style="text-align:right">${d[0]}</span><span class="track" style="height:18px"><i style="width:${(d[2] / 40) * 100}%;background:var(--doc-${d[3]})"></i></span><b style="font-size:14px">${d[1]} 人 · ${d[2]}%</b></div>`).join('')}
<div style="border-top:1px solid var(--doc-line);margin-top:12px;padding-top:8px;font-size:11.5px;color:var(--doc-ink2);display:flex;justify-content:space-between"><span>○○中學 · 問卷回饋小幫手</span><span>2026/12/24</span></div></div>` };

/* ═══════════ 其餘頁面 ═══════════ */
const card = (inner, style = '') => `<div class="card" style="${style}">${inner}</div>`;
const btn = (t, cls = '', style = '') => `<span class="btn ${cls}" style="${style}">${t}</span>`;
const phonePage = (step, body, act) => ({ w: 390, body: `<div class="ph">${phoneTop(step)}<div class="body">${body}</div>${act ? `<div class="pact">${act}</div>` : ''}</div>` });
const deskPage = (step, file, body, act) => ({ w: 1280, body: `${appbar(step, file)}<div class="wrap col" style="gap:14px">${body}</div>${act ? `<div class="act">${act}</div>` : ''}` });
const FB = '三年二班讀書報告回饋.xlsx';

/* ── 審稿 ── */
const rv = [['講得很清楚，例子很好懂', ''], ['結尾的提問很有意思', ''], ['眼神可以多看大家', ''], ['聲音有點小，後面聽不太到', '含提醒詞']];
const people = [['17 庚小華', '剩 4 則', 1], ['32 乙美玲', '✓ 審完'], ['12 乙小華', '剩 3 則'], ['5 戊小明', '✓ 審完'], ['21 甲大文', '剩 4 則'], ['9 壬小明', '剩 2 則'], ['16 己小華', '剩 3 則'], ['19 壬小華', '✓ 審完']];
const acts = (on) => ['採用', '隱藏', '改寫'].map((t) => `<span class="btn sm ${on && t === '採用' ? 'p' : ''}">${t}</span>`).join('');
const teacher = `<b>老師評語</b><div class="inp" style="height:76px;align-items:flex-start;padding-top:10px;color:var(--ink3)">寫給 {姓名} 的話</div><div class="row"><span class="btn sm">插入常用評語 ▾</span><span class="meta">展開後才出現分類與籌碼</span></div>`;
const studentPreview = `<div style="background:#fffdf9;color:#33291f;border:1px solid var(--line);border-radius:6px;padding:14px;font-size:12.5px"><div style="color:#a84f00;font-weight:700">庚小華 同學的回饋單</div><div style="margin:8px 0;background:#ffecd2;border-radius:6px;padding:6px 10px">總分 <b style="font-size:22px;color:#a84f00">8.8</b></div><b>同學的話</b><div style="border:1px solid #e6dccb;border-radius:6px;padding:6px 8px;margin-top:6px">「講得很清楚，例子很好懂」</div><div style="color:#66554a;margin-top:8px">按「採用」後，留言才會出現在這裡。</div></div>`;

UI['ui-review-desktop'] = deskPage(3, FB, `
<div class="row"><span class="btn g sm">‹ 回統計</span><h1>審稿</h1>${pin(1)}<span class="sp"></span><b>已完成 3／35 人</b><span style="width:220px;height:8px;background:var(--sunk);border-radius:4px"><i style="display:block;width:9%;height:8px;background:var(--accent);border-radius:4px"></i></span></div>
<div style="display:grid;grid-template-columns:210px 1fr 300px;gap:14px;align-items:start">
<div class="col" style="gap:6px">${people.map((p) => `<div class="card row" style="padding:10px 12px;${p[2] ? 'border-color:var(--accent);background:var(--accent-soft)' : ''}"><b>${p[0]}</b><span class="sp"></span><span class="tag ${p[1].startsWith('✓') ? 'ok' : ''}">${p[1]}</span></div>`).join('')}${pin(2)}</div>
<div class="col">${card(`<div class="row" style="margin-bottom:6px"><h2>17 庚小華的留言（4）</h2><span class="sp"></span>${btn('全部採用沒提醒詞的 3 則', 'sm')}${pin(3)}</div>${rv.map((c) => `<div class="row" style="padding:8px 0;border-top:1px solid var(--line-soft)"><span style="flex:1;font-size:15px">${c[0]}${c[1] ? ` <span class="tag w">${c[1]}</span>` : ''}</span>${acts(false)}</div>`).join('')}`)}
${card(`<div class="col">${teacher}</div>`)}</div>
${card(`<div class="col"><div class="row"><b>學生會看到的樣子</b>${pin(4)}</div>${studentPreview}</div>`)}</div>`,
`<span class="meta">Ctrl＋Enter：下一位</span><span class="sp"></span>${btn('上一位')}${btn(`下一位 ›${pin(5)}`, 'p')}`);

UI['ui-review-phone'] = phonePage(3, `
<div class="row"><span class="lnk">‹ 回統計</span><span class="sp"></span><span class="meta">第 1／35 人 · 已完成 3</span></div>
<div class="row"><h1>17 庚小華</h1>${pin(1)}<span class="sp"></span><span class="tag">剩 4 則</span></div>
${rv.map((c) => card(`${c[1] ? `<span class="tag w">${c[1]}</span> ` : ''}<div style="margin:2px 0 8px;font-size:15px">${c[0]}</div><div class="row" style="gap:8px">${['採用', '隱藏', '改寫'].map((t) => btn(t, 'sm', 'flex:1')).join('')}</div>`, 'padding:12px')).join('')}
${card(`<div class="row"><b>老師評語與常用評語</b><span class="sp"></span><span class="meta">展開 ▾</span></div>`, 'padding:14px')}`,
`${btn('上一位', '', 'flex:0 0 96px')}${btn(`下一位 ›`, 'p')}`);

/* ── 名單與資料檢查 ── */
const sideNav = (on) => side(on);
const checkNames = ['重複填答', '填答時間格式', '評分格式', '空白答案', '同書不同名', '被評者打錯'];
const passCard = card(`<div class="row"><span class="tag ok">✓</span><h2>其餘 5 項檢查都通過</h2>${pin(2)}<span class="sp"></span><span class="lnk">看細項</span></div><div class="row" style="flex-wrap:wrap;gap:8px;margin-top:10px">${checkNames.slice(1).map((c) => `<span class="tag">${c} ✓</span>`).join('')}</div>`);
const dupCard = (cols) => card(`<div class="row"><span class="tag w">待處理 1</span><h2>重複填答</h2>${pin(1)}</div><p class="meta" style="margin:6px 0 10px">302 班 3 號對同一位同學填了兩次。</p><div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:10px">${[['10/12 13:00', '8、9、9、8'], ['10/12 13:20', '9、9、9、9']].map((r, i) => `<div style="border:1px solid var(--line);border-radius:8px;padding:12px"><b>${r[0]}</b>${i ? ' <span class="tag a">較新</span>' : ''}<div class="meta" style="margin:4px 0 10px">分數 ${r[1]}</div>${btn('留這筆', i ? 'sm p' : 'sm', 'width:100%')}</div>`).join('')}</div>`, 'border-color:var(--warn-bar)');

UI['ui-check-desktop'] = deskPage(2, FB, `<h1>資料檢查</h1><div style="display:grid;grid-template-columns:280px 1fr;gap:16px;align-items:start">${sideNav(3)}<div class="col">${dupCard(2)}${passCard}<p class="meta">沒有任何問題時，只顯示一張「6 項檢查都通過」。</p></div></div>`, `${btn('回到準備資料')}${btn('下一步：看統計', 'p')}`);
UI['ui-check-phone'] = phonePage(2, `<h1>資料檢查</h1>${dupCard(1)}${passCard}`, `${btn('回到準備資料')}${btn('看統計', 'p')}`);
UI['ui-roster-desktop'] = deskPage(2, FB, `<h1>學生名單（選用）</h1><div style="display:grid;grid-template-columns:280px 1fr;gap:16px;align-items:start">${sideNav(2)}
${card(`<div class="row"><div class="seg" style="width:200px"><span class="on">同一班</span><span>混班</span></div><span class="sp"></span>${btn('開啟名單檔', 'p sm')}${pin(1)}</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:14px"><div class="col"><b>或直接貼上</b><div class="inp" style="height:236px;align-items:flex-start;padding-top:10px;line-height:2">1 甲小明<br>2 乙小明<br>3 丙小明<br>4 丁小明<br>5 戊小明<br>…</div></div>
<div class="col" style="gap:0"><div class="row" style="margin-bottom:12px"><b>讀到的名單</b><span class="tag ok">35 人</span><span class="tag">0 重複</span>${pin(2)}</div>${students.slice(0, 6).map((s) => `<div class="row" style="padding:7px 10px;border-top:1px solid var(--line-soft)"><span class="meta" style="width:30px">${s.seat}</span><b>${s.name}</b></div>`).join('')}<div class="meta" style="padding:8px 10px;border-top:1px solid var(--line-soft)">…其餘 29 人</div></div></div>`)}</div>`, `${btn('略過名單')}${btn(`加入 35 人${pin(3)}`, 'p')}`);

/* ── 設定 ── */
const chips = ['{座號}', '{姓名}', '{日期}', '{問卷名稱}'].map((c) => `<span class="tag a" style="height:32px">＋ ${c}</span>`).join('');
const nameRule = `<b>檔名規則</b><div class="inp">{座號} {姓名}</div><div class="row" style="flex-wrap:wrap;gap:6px">${chips}${pin(1)}</div><div style="background:var(--sunk);border-radius:8px;padding:10px 12px"><span class="meta">檔名會像：</span><b>1 甲小明.pdf</b>${pin(2)}</div>`;
const setBody = (phone) => card(`<div class="col"><div class="row"><h2>預設輸出</h2><span class="sp"></span><span class="meta">套用到：全部問卷 ▾</span>${phone ? '' : pin(3)}</div><b>學校名稱</b><div class="inp" style="color:var(--ink3)">○○中學</div><b>預設給誰看</b><div class="seg"><span class="on">老師版</span><span>學生版</span><span>家長版</span></div>${nameRule}</div>`);
UI['ui-settings-desktop'] = deskPage(1, '', `<h1>設定</h1><div style="display:grid;grid-template-columns:220px 640px;gap:20px;align-items:start"><div class="col" style="gap:6px">${['資料夾與預設輸出', '備份與還原', '外觀與語言', '說明與隱私'].map((t, i) => `<div class="card" style="padding:12px;${i ? '' : 'border-color:var(--accent);background:var(--accent-soft)'}"><b>${t}</b></div>`).join('')}</div><div class="col">${card(`<div class="row"><b>資料夾：尚未選擇</b><span class="sp"></span>${btn('選擇資料夾', 'sm p')}</div>`)}${setBody(false)}</div></div>`);
UI['ui-settings-phone'] = phonePage(1, `<h1>設定</h1>${card(`<div class="row"><b>資料夾：尚未選擇</b><span class="sp"></span>${btn('選擇', 'sm p')}</div>`, 'padding:12px')}${setBody(true)}`);

/* ── 教學與快速範本（手機） ── */
const fold = (t, s, extra = '') => card(`<div class="row"><div><b>${t}</b>${s ? `<div class="meta">${s}</div>` : ''}</div><span class="sp"></span><span class="meta">${extra || '展開 ▾'}</span></div>`, 'padding:14px');
UI['ui-guide-phone'] = phonePage(1, `<span class="lnk">‹ 回首頁</span><h1>Google 表單教學</h1><b>先選你的做法${pin(1)}</b>
<div class="row" style="align-items:stretch;gap:8px">${card('<b>直接讀取試算表</b><div class="meta">桌機、願意登入</div>', 'flex:1;padding:12px')}${card('<span class="tag a">手機建議</span><br><b>下載檔案再匯入</b><div class="meta">不用登入</div>', 'flex:1;padding:12px;border:2px solid var(--accent);background:var(--accent-soft)')}</div>
${fold('共同前置：建立回應試算表', '5 步', '已看過 ▾')}
${card(`<div class="row"><b>下載檔案再匯入</b>${pin(2)}<span class="sp"></span><span class="meta">第 1／2 步</span></div><p style="margin:8px 0">在回應試算表按 <b>檔案</b>，再按 <b>下載</b>、<b>Microsoft Excel (.xlsx)</b>。</p><div style="height:150px;border:1px dashed var(--line);border-radius:8px;display:grid;place-items:center" class="meta">原本的自畫圖解放這裡</div><div class="row" style="margin-top:10px">${btn('上一步', 'sm')}<span class="sp"></span>${btn('下一步', 'sm p')}</div>`)}
${fold('Google 表單怎麼設計', '')}${fold('範本表單', '')}${fold('示範資料', '')}`);
UI['ui-quick-phone'] = phonePage(1, `<span class="lnk">‹ 回首頁</span><h1>快速範本</h1><p class="meta">選一個情境，題目直接展開在卡片裡。</p>
${card(`<div class="row"><b>活動滿意度</b><span class="sp"></span><span class="meta">6 題</span>${pin(1)}</div><ol style="padding-left:18px;margin:8px 0"><li>整體來說，我對這次活動感到滿意</li><li>活動內容有趣、有收穫</li><li>時間與流程安排得宜</li></ol><div class="meta">…另外 3 題</div>${btn(`複製題目清單${pin(2)}`, 'p', 'width:100%;margin-top:10px')}`, 'border:2px solid var(--accent)')}
<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${[['家長意見', 6], ['教學回饋', 7], ['學習自評', 9], ['報名點名清點', 5], ['班規議題票選', 5]].map((c) => card(`<b>${c[0]}</b><div class="meta">${c[1]} 題</div>`, 'padding:12px')).join('')}</div>`);

/* ── 範本庫 ── */
const tplThumb = (kind) => `<div style="height:220px;overflow:hidden;background:#fffdf9;border:1px solid var(--line);border-radius:8px">${kind === 'class'
  ? `<table style="width:100%;border-collapse:collapse;font-size:10px;color:#33291f"><tr style="background:#ffecd2"><th>座號</th><th>姓名</th><th>內容</th><th>表達</th><th>平均</th></tr>${students.slice(0, 11).map((s) => `<tr style="border-bottom:1px solid #e6dccb;text-align:center"><td>${s.seat}</td><td>${s.name}</td><td>${f1(s.vals[0])}</td><td>${f1(s.vals[1])}</td><td>${f1(s.mean)}</td></tr>`).join('')}</table>`
  : `<img src="../img/doc-personal.png" style="width:100%;display:block;${kind === 'plain' ? 'filter:grayscale(1)' : ''}">`}</div>`;
const tpl = [['個人回饋單', '直式 · 1 頁 · 發給學生', 'warm'], ['班級總表', '橫式 · 2 頁 · 老師留存', 'class'], ['個人回饋單（進階版）', '直式 · 含圖表', 'plain']];
const tplCard = (t) => card(`${tplThumb(t[2])}<div style="margin:10px 0 8px"><b>${t[0]}</b><div class="meta">${t[1]}</div></div><div class="row" style="gap:8px">${btn('用這份輸出', 'p sm', 'flex:1')}${btn('放大看', 'sm')}${btn('⋯', 'sm')}</div>`, 'padding:12px');
UI['ui-library-desktop'] = deskPage(2, FB, `<div class="row"><h1>範本與版面</h1>${pin(1)}<span class="sp"></span><div class="seg" style="width:300px"><span class="on">全部 3</span><span>我的 0</span><span>內建 3</span></div></div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:16px">${tpl.map(tplCard).join('')}</div><div class="row">${btn('從檔案匯入範本')}${btn('建立新範本', 'g')}${pin(2)}</div>`);
UI['ui-library-phone'] = phonePage(2, `<h1>範本與版面</h1><div class="seg"><span class="on">全部 3</span><span>我的 0</span><span>內建 3</span></div>${tpl.slice(0, 2).map(tplCard).join('')}`);

/* ── 選課：名額與分配（手機） ── */
const courses = [['桌遊', 8, 8, 14], ['攝影', 7, 8, 7], ['熱舞', 6, 8, 0], ['羽球', 7, 8, 7], ['烘焙', 7, 8, 7]];
UI['ui-course-phone'] = phonePage(3, `<h1>名額與分配</h1>
<div class="row" style="gap:8px">${[['已分配', '35／35'], ['第 1 志願', '83%'], ['待安排', '0']].map((t) => card(`<div class="meta">${t[0]}</div><b style="font-size:21px">${t[1]}</b>`, 'flex:1;padding:10px')).join('')}</div>
<div class="card" style="padding:0">${courses.map((c, i) => `<div style="padding:10px 12px;${i ? 'border-top:1px solid var(--line-soft)' : ''}"><div class="row"><b>${c[0]}</b>${c[1] === c[2] ? '<span class="tag w">已滿</span>' : ''}<span class="meta">第 1 志願 ${c[3]} 人</span><span class="sp"></span><b>${c[1]}／${c[2]}</b><span class="meta">›</span></div><div style="height:10px;background:var(--sunk);border-radius:5px;margin-top:6px"><i style="display:block;height:10px;width:${(c[1] / c[2]) * 100}%;background:var(--accent);border-radius:5px"></i></div></div>`).join('')}</div>${pin(1)}
${fold('抽籤編號、規則與分配紀錄', 'draw-my0r6yaz · 名額 40', `展開 ▾${pin(2)}`)}`, `${btn('上一步', '', 'flex:0 0 96px')}${btn('確認，下一步：輸出', 'p')}`);

/* ── 選課分組名單（列印） ── */
const roll = [[2, '乙小明'], [7, '庚小明'], [11, '甲小華'], [12, '乙小華'], [16, '己小華'], [21, '甲大文'], [26, '己大文'], [27, '庚大文']];
const sheet = (title, meta, head, rows, widths, foot_) => `<div class="page" style="background:#fff;width:794px;height:1123px"><div style="font-size:14px;color:#a84f00;font-weight:700">社團志願 · 分組名單</div><h1>${title}</h1><div class="sub" style="margin-bottom:16px">${meta}</div><table style="font-size:${rows.length > 20 ? "12.5px;line-height:1.35" : "15px"}"><tr>${head.map((h, i) => `<th style="width:${widths[i]};background:#ffecd2;text-align:left;font-size:13px;padding:8px">${h}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((v) => `<td style="text-align:left;padding:${rows.length > 20 ? '2.5px 8px' : '11px 8px'};border:1px solid #d8cdbb">${v}</td>`).join('')}</tr>`).join('')}</table><div class="foot"><span>抽籤編號 draw-my0r6yaz · 2026/12/24</span><span>${foot_}</span></div></div>`;
DOC['doc-course'] = { w: 794, body:
  sheet(`桌遊（8／8 人）${pin(1)}`, '指導老師：________　上課地點：________', ['班級', '座號', '姓名', '第幾志願', `簽到／備註${pin(2)}`], roll.map((r) => [302, r[0], r[1], '第 1 志願', '']), ['12%', '10%', '20%', '18%', '40%'], '第 1／7 頁')
  + sheet(`總表（35 人）${pin(3)}`, '依座號排列，一頁印完', ['班級', '座號', '姓名', '課程', '第幾志願'], students.map((s, i) => [302, s.seat, s.name, ['桌遊', '攝影', '熱舞', '羽球', '烘焙'][i % 5], '第 1 志願']), ['12%', '10%', '24%', '30%', '24%'], '第 6／7 頁') };

/* ═══════════ 截圖 ═══════════ */
const browser = await chromium.launch();
const all = [
  ...Object.entries(DOC).map(([k, v]) => [k, v, docCss, 'class="doc-warm"']),
  ...Object.entries(UI).map(([k, v]) => [k, v, uiCss, '']),
];
for (const [name, def, css, bodyAttr] of all) {
  if (filter && !name.includes(filter)) continue;
  const html = `<!doctype html><html lang="zh-Hant" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}</title><style>${css}${def.extra ?? ''}</style></head><body ${bodyAttr}>${def.body}</body></html>`;
  const file = join(out, 'src', `${name}.html`);
  writeFileSync(file, html);
  const phone = name.includes('phone');
  const ctx = await browser.newContext({ viewport: { width: def.w, height: 100 }, deviceScaleFactor: phone ? 2 : name.startsWith('doc') ? 1.5 : 1 });
  const page = await ctx.newPage();
  await page.goto(pathToFileURL(file).href);
  await page.waitForLoadState('load');
  const over = await page.evaluate((w) => document.documentElement.scrollWidth - w, def.w);
  const clipped = await page.evaluate(() => [...document.querySelectorAll('.page')].map((p, i) => {
    const pr = p.getBoundingClientRect(), foot = p.querySelector('.foot');
    const limit = foot ? foot.getBoundingClientRect().top : pr.bottom;
    const bottom = Math.max(...[...p.children].filter((c) => !c.classList.contains('foot')).map((c) => c.getBoundingClientRect().bottom));
    return { page: i + 1, spare: Math.round(limit - bottom) };
  }));
  await page.screenshot({ path: join(out, 'img', `${name}.png`), fullPage: true });
  if (over > 0 || clipped.some((c) => c.spare < 0)) console.log('⚠', name, 'overflow', over, JSON.stringify(clipped));
  else console.log('ok', name, clipped.map((c) => c.spare).join(','));
  await ctx.close();
}
await browser.close();
