// F1、F3、F4 定案模擬頁產生器（DESIGN.md 5.49～5.52）（設計用，不屬於正式程式）。資料全部虛構。
// 用法：node f134.mjs [成品頁輸出路徑]  → 寫出 ../mockups/改版-*.html；有給路徑時另寫一份私人成品頁。
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const tokens = readFileSync(join(here, '../tokens.css'), 'utf8');

const css = `
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font-family:var(--font);font-size:14px;line-height:1.55}
h1,h2,h3,p{margin:0} h1{font-size:21px;line-height:1.3} h2{font-size:17px;line-height:1.35} h3{font-size:15px}
.page{max-width:1340px;margin:0 auto;padding:24px 16px 64px}
.page>h1{font-size:24px} .intro{color:var(--ink2);max-width:70ch;margin:6px 0 0}
.opt{margin-top:40px;border-top:2px solid var(--line);padding-top:20px}
.opt>h2{font-size:20px} .opt>p{color:var(--ink2);max-width:75ch;margin-top:4px}
.shots{display:flex;flex-wrap:wrap;gap:24px;align-items:flex-start;margin-top:16px}
figure{margin:0;max-width:100%} figcaption{font-size:13px;color:var(--ink3);font-weight:600;margin-bottom:8px}
.fit{overflow:hidden;border:1px solid var(--line);border-radius:14px;background:var(--paper)}
.ph{width:390px;background:var(--paper)} .tb{width:820px;background:var(--paper)} .dk{width:1280px;background:var(--paper)}
.top{height:56px;background:var(--card);display:flex;align-items:center;gap:10px;padding:0 16px;border-bottom:1px solid var(--line-soft);white-space:nowrap}
.logo{width:28px;height:28px;border-radius:7px;background:var(--accent);display:grid;place-items:center;color:var(--on-accent);font-weight:700}
.brand{font-weight:700;font-size:16px} .sp{flex:1}
.steps{display:flex;gap:6px;background:var(--card);padding:6px 16px 8px;border-bottom:1px solid var(--line-soft)}
.steps span{flex:1;border-top:4px solid var(--line);padding-top:4px;text-align:center;font-size:12px;color:var(--ink3);font-weight:600}
.steps .done{border-color:var(--accent)} .steps .on{border-color:var(--accent);color:var(--accent-ink)}
.body{padding:16px;display:flex;flex-direction:column;gap:12px}
.foot{border-top:1px solid var(--line-soft);background:var(--card);display:flex;gap:10px;padding:10px 16px 14px;justify-content:flex-end}
.ph .foot .btn{flex:1}
.cols{display:grid;gap:16px;align-items:start} .tb .cols{grid-template-columns:1fr 1fr} .dk .cols{grid-template-columns:280px 1fr 320px}
.dk .body,.tb .body{padding:24px}
.meta{color:var(--ink3);font-size:13px}
.card{background:var(--card);border:1px solid var(--line-soft);border-radius:var(--r-md);box-shadow:0 1px 2px var(--shadow-sm);padding:16px;display:flex;flex-direction:column;gap:12px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:0 20px;border-radius:var(--r-sm);border:1px solid var(--ink3);background:var(--card);color:var(--ink);font:600 15px/1.3 var(--font);text-align:center}
.btn.p{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.btn.g{border-color:transparent;background:transparent;color:var(--accent-ink);padding:0 8px}
.btn.sm{min-height:44px;font-size:14px;padding:0 14px}
.btn.off{background:var(--sunk);color:var(--ink3);border-color:var(--line)}
.row{display:flex;align-items:center;gap:10px;flex-wrap:wrap} .col{display:flex;flex-direction:column;gap:12px}
.note{border:1px solid var(--line);border-radius:var(--r-md);padding:12px 14px;display:flex;flex-direction:column;gap:8px;background:var(--card)}
.note b{display:flex;gap:8px;align-items:center}
.note i{width:20px;height:20px;border-radius:999px;border:2px solid currentColor;display:grid;place-items:center;font:700 12px/1 var(--font);flex:none}
.note.info{background:var(--accent-soft);border-color:var(--accent)} .note.info b{color:var(--accent-ink)}
.note.warn{background:var(--warn-soft);border-color:var(--warn-bar)} .note.warn b{color:var(--warn)}
.note.bad{background:var(--bad-soft);border-color:var(--bad)} .note.bad b{color:var(--bad)}
.note.ok{background:var(--ok-soft);border-color:var(--ok)} .note.ok b{color:var(--ok)}
.tag{display:inline-flex;align-items:center;min-height:24px;padding:0 8px;border-radius:6px;background:var(--sunk);color:var(--ink2);font-size:12px;font-weight:600}
.tag.a{background:var(--accent-soft);color:var(--accent-ink)} .tag.w{background:var(--warn-soft);color:var(--warn)}
.seg{display:flex;background:var(--sunk);border-radius:var(--r-sm);padding:3px;gap:3px}
.seg span{flex:1;min-height:44px;display:grid;place-items:center;border-radius:6px;font-weight:600;color:var(--ink2);padding:4px 8px;text-align:center;line-height:1.3}
.seg span.on{background:var(--card);color:var(--accent-ink);box-shadow:0 1px 3px var(--shadow)}
.dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:0} .dl dt{color:var(--ink3);font-weight:600} .dl dd{margin:0}
.brow{display:flex;flex-direction:column;gap:4px} .brow .h{display:flex;justify-content:space-between;gap:8px;font-weight:600}
.track{height:12px;border-radius:6px;background:var(--sunk);overflow:hidden} .track i{display:block;height:100%;background:var(--bar-muted)}
.track i.win{background:var(--accent)} .track i.tie{background:var(--warn-bar)}
.scrim{background:var(--scrim);display:flex;flex-direction:column;justify-content:flex-end;min-height:760px}
.sheet{background:var(--card);border-radius:var(--r-lg) var(--r-lg) 0 0;padding:10px 16px 16px;display:flex;flex-direction:column;gap:12px}
.sheet::before{content:"";width:40px;height:4px;border-radius:2px;background:var(--line);align-self:center}
.tb .scrim,.dk .scrim{justify-content:center;align-items:center;min-height:640px}
.tb .sheet,.dk .sheet{width:520px;border-radius:var(--r-md)} .tb .sheet::before,.dk .sheet::before{display:none}
.paper{width:220px;height:310px;background:#fffdf9;color:#33291f;border-radius:4px;box-shadow:0 2px 14px var(--shadow);align-self:center;padding:16px;font-size:11px;display:flex;flex-direction:column;gap:8px}
.paper i{display:block;height:8px;border-radius:4px;background:#ead9c3} .paper i.a{background:#cf5f12;width:70%}
.prog{height:10px;border-radius:5px;background:var(--sunk);overflow:hidden} .prog i{display:block;height:100%;width:54%;background:var(--accent)}
.chk{display:flex;align-items:flex-start;gap:10px;min-height:48px;cursor:pointer}.chk i{width:22px;height:22px;border-radius:6px;border:2px solid var(--ctl);flex:none;margin-top:2px;display:grid;place-items:center;font:700 14px/1 var(--font)}.chk.on i{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}.chk small{display:block;color:var(--ink3);font-size:13px}
`;

/* ───── 共用外框 ───── */
const STEPS = ['開啟', '準備', '統計', '輸出'];
const top = (right = '<span class="btn sm g">設定</span>') => `<div class="top"><span class="logo">✓</span><span class="brand">問卷回饋小幫手</span><span class="sp"></span>${right}</div>`;
const steps = (on) => `<div class="steps">${STEPS.map((s, i) => `<span class="${i < on ? 'done' : i === on ? 'on' : ''}">${s}</span>`).join('')}</div>`;
const note = (kind, title, body, actions = '') => `<div class="note ${kind}"><b><i aria-hidden="true">${{ info: 'i', warn: '!', bad: '×', ok: '✓' }[kind]}</i>${title}</b>${body ? `<div>${body}</div>` : ''}${actions ? `<div class="row">${actions}</div>` : ''}</div>`;
const btn = (t, c = '') => `<span class="btn ${c}">${t}</span>`;
const dev = (cls, label, inner) => `<figure><figcaption>${label}</figcaption><div class="fit"><div class="${cls}">${inner}</div></div></figure>`;
const ph = (label, inner) => dev('ph', `手機 390｜${label}`, inner);
const tb = (label, inner) => dev('tb', `平板 820｜${label}`, inner);
const dk = (label, inner) => dev('dk', `桌機 1280｜${label}`, inner);
const modal = (behind, sheet) => `${behind}<div class="scrim"><div class="sheet">${sheet}</div></div>`;
const opt = (id, title, lead, shots) => `<section class="opt" id="${id}"><h2>${id}　${title}</h2><p>${lead}</p><div class="shots">${shots}</div></section>`;

/* ───── F1 ───── */
const restored = note('info', '已沿用上次的統計設定', '名額、抽籤編號、防弊確認都跟 12 月 20 日存的一樣。', btn('看沿用了什麼', 'sm') + btn('改回預設值', 'sm g'));
const restoredOpinion = note('info', '已沿用上次的統計設定', '反向計分 2 題、去掉最高與最低各 1 個。', btn('看沿用了什麼', 'sm') + btn('改回預設值', 'sm g'));
const changed = note('warn', '資料和上次不同，有些設定沒有沿用', '3 張逐張決定對不到原本那張票，已改回照整類規則。名額與抽籤編號有沿用，但票數變了，抽籤結果可能和上次不同。', btn('重新檢查投票紀錄', 'sm'));
const voteCard = `<div class="card"><div class="row"><h2>班長</h2><span class="sp"></span><span class="meta">名額 1</span></div>
<div class="brow"><div class="h"><span>甲小明 <span class="tag a">當選</span> <span class="tag w">同票</span></span><span>12 票・40%</span></div><div class="track"><i class="win" style="width:100%"></i></div></div>
<div class="brow"><div class="h"><span>乙小華 <span class="tag w">同票</span></span><span>12 票・40%</span></div><div class="track"><i class="tie" style="width:100%"></i></div></div>
<div class="brow"><div class="h"><span>丙小美</span><span>6 票・20%</span></div><div class="track"><i style="width:50%"></i></div></div>
${note('info', '同票', '同票時已依抽籤決定：甲小明、乙小華同為 12 票，抽中甲小明。<br>抽籤編號已跟這份問卷一起存起來，資料沒變時，下次開啟結果相同。', btn('更換抽籤編號並重新抽籤', 'sm'))}</div>`;
const used = `<h2>沿用了什麼</h2><p class="meta">12 月 20 日存的，只套用在這份問卷。</p>
<dl class="dl"><dt>名額</dt><dd>班長 1、副班長 2</dd><dt>抽籤編號</dt><dd>draw-ab12cd</dd><dt>計票規則</dt><dd>同人多票只算最後一張；自投照算</dd><dt>防弊確認</dt><dd>4 類都確認過</dd><dt>逐張決定</dt><dd>3 張不計入</dd><dt>反向題</dt><dd>無</dd></dl>
<p class="meta">沒有存任何作答內容。「改回預設值」只改這些選項，不動欄位對應與名單。</p>
<div class="row">${btn('改回預設值')}<span class="sp"></span>${btn('好', 'p')}</div>`;
const statsPh = (mid) => `${top('<span class="tag">已保存</span>')}${steps(2)}<div class="body"><h1>統計</h1>${mid}${voteCard}</div><div class="foot">${btn('上一步')}${btn('下一步：輸出', 'p')}</div>`;

const f1 = opt('1a', 'F1：統計設定跟問卷一起存', '改了名額、抽籤、反向題等選項就自動存，不必多按。重開同一份問卷時，統計頁最上面告訴老師「沿用了什麼」；沿用不了的部分用警示框講清楚。沒有資料夾的裝置沿用現有「尚未保存／儲存到檔案」，不另做一套。', [
  ph('重開後：沿用提示＋同票新說明', statsPh(restored)),
  ph('按「看沿用了什麼」', modal(`${top()}${steps(2)}<div class="body"><h1>統計</h1>${restored}</div>`, used)),
  ph('資料變了：部分沒沿用', statsPh(changed)),
  tb('意見調查：沿用提示', `${top('<span class="tag">已保存</span>')}${steps(2)}<div class="body"><h1>統計</h1>${restoredOpinion}<div class="cols"><div class="card"><h2>課程內容清楚</h2><div class="brow"><div class="h"><span>平均</span><span>4.3</span></div><div class="track"><i class="win" style="width:86%"></i></div></div></div><div class="card"><h2>作業負擔太重 <span class="tag">反向題</span></h2><div class="brow"><div class="h"><span>換算後平均</span><span>3.6</span></div><div class="track"><i class="win" style="width:72%"></i></div></div></div></div></div>`),
  dk('票選：沿用與資料變動同時出現時只顯示警示', `${top('<span class="tag">已保存</span>')}${steps(2)}<div class="body"><h1>統計</h1><div class="cols"><div class="card"><h3>職位</h3>${btn('班長', 'p sm')}${btn('副班長', 'sm')}</div><div class="col">${changed}${voteCard}</div><div class="card"><h3>計票規則</h3><p class="meta">同人多票：只算最後一張<br>投給自己：照算</p>${btn('看沿用了什麼', 'sm')}</div></div></div>`),
].join(''));

/* ───── F3 ───── */
const homeBody = (wide) => `${top()}<div class="body"><h1>把 Google 表單的回覆，變成可以發下去的回饋單</h1><p class="meta">不用安裝、沒有伺服器，問卷結果只在這個瀏覽器處理。</p>
<div class="card" style="border:2px dashed var(--ctl);align-items:center;min-height:150px;justify-content:center"><b>把 Excel 或 CSV 檔拖曳到這裡</b><span class="meta">或用下面的按鈕選擇</span></div>
<div class="row">${btn('選擇 Excel 檔', 'p')}${btn('用示範資料試一次')}</div>
<div class="card" style="gap:8px"><b>之前做過？把設定讀回來</b><div class="${wide ? 'row' : 'col'}">${btn('開啟設定檔', 'sm')}${btn('從 Google 雲端硬碟讀回', 'sm')}</div><p class="meta">換電腦時用：名單、欄位對應、常用評語會回來。</p></div></div>`;
const login = `<h2>從 Google 雲端硬碟讀回設定</h2><p>要先登入當初備份用的 Google 帳號。只會找本網站自己建立的備份檔「問卷小幫手設定.sfh」，看不到你的其他檔案。</p><p class="meta">讀到後會先給你看內容，你按確認前不會改任何東西。</p><div class="row">${btn('取消')}<span class="sp"></span>${btn('前往 Google', 'p')}</div>`;
const searching = `<h2>正在找備份檔…</h2><div class="prog" role="progressbar" aria-valuenow="50"><i></i></div><p class="meta">在你的 Google 雲端硬碟找「問卷小幫手設定.sfh」。</p><div class="row"><span class="sp"></span>${btn('取消')}</div>`;
const confirm = (local) => `<h2>找到備份檔</h2><p class="meta">問卷小幫手設定.sfh・雲端最後更新 12 月 24 日 17:40・帳號 teacher@example.com</p>
<dl class="dl"><dt>問卷設定</dt><dd>6 份</dd><dt>學生名單</dt><dd>2 份（共 68 人）</dd><dt>常用評語</dt><dd>14 句</dd></dl>
${local ? note('info', '這台電腦已經有 1 份問卷設定、1 份名單', '讀回是「合併」，不會整包蓋掉：同一份問卷留較新的；同一份名單以雲端版本為準。') : ''}
<p class="meta">不含：審稿進度、我的範本、填答結果。</p><div class="row">${btn('取消')}<span class="sp"></span>${btn('讀回到這台電腦', 'p')}</div>`;
const done = `${top('<span class="tag a">資料夾：問卷小幫手</span>')}<div class="body">${note('ok', '已讀回 6 份問卷設定、2 份名單', '也存進你選的資料夾了。選同一份問卷檔，就會沿用欄位設定。')}<h1>最近的問卷</h1><div class="card"><div class="row"><b>三年二班讀書報告回饋</b><span class="sp"></span><span class="meta">上次 12 月 20 日</span></div></div><div class="card"><div class="row"><b>班級幹部票選</b><span class="sp"></span><span class="meta">上次 9 月 2 日</span></div></div></div>`;
const fails = `${top()}<div class="body">
<p class="meta">以下是各自單獨出現的畫面，疊在一起方便比較。</p>
${note('warn', '這個帳號裡沒有找到備份檔', '目前登入 teacher@example.com。備份可能在另一個帳號，或當初沒有開啟自動備份。', btn('換一個帳號', 'sm') + btn('改用「開啟設定檔」', 'sm g'))}
${note('bad', '連不上 Google，沒有讀到', '這台電腦的資料沒有任何改變。檢查網路後再試一次。', btn('再試一次', 'sm'))}
${note('warn', '登入視窗被關掉了', '可能是你自己關掉的，也可能是視窗被瀏覽器擋下。', btn('再按一次', 'sm') + btn('怎麼辦', 'sm g'))}
${note('bad', '雲端的檔案讀不出設定', '檔案可能被改過或沒存完整。這台電腦的資料沒有改變，雲端那份也沒有動。可以到 Google 雲端硬碟查看舊版本（實際選單名稱待核對）。', btn('改用「開啟設定檔」', 'sm'))}
</div>`;
const guard = `<h2>雲端已經有一份備份</h2><p>12 月 24 日 17:40 存的，有 6 份問卷設定。如果現在開始備份，會用這台電腦的資料<b>蓋掉</b>它。</p>
<div class="col">${btn('先讀回來，再開始備份', 'p')}${btn('用這台的資料蓋掉')}${btn('先不要備份', 'g')}</div>`;
const settings = `${top()}<div class="body"><h1>設定</h1><div class="cols"><div class="card"><h3>進階與資訊</h3>${btn('備份與還原', 'p sm')}${btn('外觀與語言', 'sm')}${btn('說明與隱私', 'sm')}</div>
<div class="col"><div class="card"><h2>從 Google 雲端硬碟讀回</h2><p>換電腦時用。讀回自動備份的「問卷小幫手設定.sfh」：問卷設定、名單、常用評語。</p><div class="row">${btn('從 Google 雲端硬碟讀回', 'sm')}</div></div><div class="card"><h2>備份與還原</h2><p>備份檔包含以下資料：問卷設定、名單對照、審稿進度、各層設定、我的範本、個別學生版本、圖片。</p><div class="row">${btn('下載全部設定與範本備份', 'sm')}${btn('匯入備份檔並選擇還原方式', 'sm')}</div></div></div>
<div class="card"><h3>兩種備份不一樣</h3><p class="meta">雲端自動備份只含設定與名單；要連範本、審稿進度一起搬，用下面的整包備份檔。</p></div></div></div>`;

const f3 = opt('2a', 'F3：從 Google 雲端硬碟讀回設定', '入口放兩處：首頁「之前做過？」旁、設定的「備份與還原」。流程是登入前說明 → 找檔 → 先看內容再確認 → 合併。只在老師按按鈕時讀，永遠不自動讀。開始備份前的覆蓋保護另見 G 節。', [
  ph('首頁入口', homeBody(false)),
  ph('登入前說明', modal(homeBody(false), login)),
  ph('找檔中', modal(homeBody(false), searching)),
  ph('確認（新電腦，空的）', modal(homeBody(false), confirm(false))),
  ph('確認（這台已有資料）', modal(homeBody(false), confirm(true))),
  ph('讀回完成', done),
  ph('四種失敗', fails),
  tb('首頁入口', homeBody(true)),
  tb('確認', modal(homeBody(true), confirm(true))),
  dk('設定 › 備份與還原', settings),
].join(''));

const behind = settings.replace('class="cols"', 'class="col"');
const paused = `${top()}<div class="body"><h1>設定</h1>${note('warn', 'Google 雲端備份已暫停', '雲端那份有這台沒有的資料，還沒有蓋掉它。', btn('處理', 'sm'))}</div>`;
const unread = `<h2>雲端的備份檔讀不出來</h2><p>讀不出裡面有什麼，所以先不蓋掉它。</p><div class="col">${btn('先不要備份', 'p')}${btn('用這台的資料蓋掉')}</div>`;
const guardPage = opt('G', '開始備份前的覆蓋保護', '雲端那份有這台沒有的資料時，先問再蓋。可獨立先實作（DESIGN.md 5.49）。', [
  ph('詢問', modal(behind, guard)),
  ph('雲端檔讀不出', modal(behind, unread)),
  ph('選了先不要備份', paused),
  tb('詢問', modal(settings, guard)),
  dk('詢問', modal(settings, guard)),
].join(''));

/* ───── F4 ───── */
const paper = `<div class="paper"><b style="font-size:13px">甲小明的期末報告回饋單</b><i></i><i class="a"></i><i></i><i class="a" style="width:52%"></i><i></i><i style="width:80%"></i><i style="width:60%"></i></div>`;
const preview = `<div class="card" style="background:var(--sunk)"><div class="row">${btn('‹', 'sm')}<span class="sp" style="text-align:center">1 甲小明</span>${btn('›', 'sm')}</div>${paper}</div>`;
const others = `<div class="card"><h3>也可以下載</h3><div class="row">${btn('這一位 PDF', 'sm')}${btn('這一位 Word', 'sm')}${btn('列印這一位', 'sm')}</div></div>`;
const seg = (merged) => `<div class="seg" role="radiogroup" aria-label="全班檔案怎麼分"><span class="${merged ? '' : 'on'}">每人一檔（zip）</span><span class="${merged ? 'on' : ''}">合併成一個 PDF</span></div>`;
const hint = (merged) => `<p class="meta">${merged ? '35 人依座號排，每人從新的一頁開始，一次列印全班。' : '打包成 1 個 zip，裡面每人一個 PDF，方便逐一傳給學生。'}</p>`;
const duplex = (on = true) => `<div class="chk ${on ? 'on' : ''}" role="checkbox" aria-checked="${on}"><i aria-hidden="true">${on ? '✓' : ''}</i><span>雙面列印（每人從正面開始）<small>${on ? '頁數是奇數的人後面補一張空白頁。要單面列印請取消勾選，不然會印出空白紙。' : '不補空白頁。雙面列印時，下一位可能印在上一位的背面。'}</small></span></div>`;
const main = (merged) => btn(merged ? '下載全班合併 PDF（35 人）' : '下載全班 35 份（PDF）', 'p');
const outPh = (cardA, foot) => `${top('<span class="tag">已保存</span>')}${steps(3)}<div class="body"><h1>輸出</h1><div class="seg"><span>教師版</span><span class="on">學生版</span><span>家長版</span></div><p class="meta">✓ 已逐則看過學生版留言　<span style="color:var(--accent-ink);font-weight:600">再看一次</span></p>${preview}${others}${cardA}</div><div class="foot" style="flex-direction:column">${foot}</div>`;
const phone1a = (m, d = true) => outPh('', `${seg(m)}${hint(m)}${m ? duplex(d) : ''}${main(m)}`);
const progress = outPh('', `<b>產生中 19 / 35</b><div class="prog" role="progressbar" aria-valuenow="54"><i></i></div>${btn('取消')}`);
const finished = outPh(note('ok', '已下載「期末報告_個人回饋單_學生版_全班.pdf」', '35 人，共 69 頁（含 32 頁空白，讓每人從正面開始）。甲小明、乙小華的回饋單各 2 頁。'), `${seg(true)}${hint(true)}${duplex()}${main(true)}`);
const gated = outPh(note('warn', '輸出學生版前，請先確認留言裡沒有同學的名字。', ''), `${btn('先預覽學生版', 'p')}${seg(true)}${duplex()}${btn('下載全班合併 PDF（35 人）', 'off')}<p class="meta">要先逐則看過預覽才能產生。</p>`);
const rail = (dl) => `${top('<span class="tag">已保存</span>')}${steps(3)}<div class="body"><h1>輸出</h1><div class="cols"><div class="card"><h3>① 給誰看</h3><div class="seg"><span>教師</span><span class="on">學生</span><span>家長</span></div><h3>② 版型</h3>${btn('個人回饋單（精緻版）', 'sm')}${btn('個人回饋單（簡潔版）', 'sm')}</div>${preview}<div class="card"><h3>③ 下載</h3>${dl}<div class="row">${btn('這一位 PDF', 'sm')}${btn('這一位 Word', 'sm')}</div></div></div></div>`;
const dl1a = `${seg(true)}${hint(true)}${duplex()}${main(true)}`;
const f4a = opt('3a', 'F4：先選「分開／合併」，再按一顆主按鈕', '主按鈕仍只有一顆，文字跟著選擇改；預設每人一檔（不改現在的習慣），記住上次選的。代價：手機底部列變高。', [
  ph('預設：每人一檔', phone1a(false)),
  ph('選合併（雙面預設勾選）', phone1a(true)),
  ph('取消雙面', phone1a(true, false)),
  ph('產生中', progress),
  ph('完成', finished),
  ph('還沒看過預覽：停用並寫原因', gated),
  tb('合併', `${top('<span class="tag">已保存</span>')}${steps(3)}<div class="body"><h1>輸出</h1><div class="cols">${preview}<div class="card"><h3>全班</h3>${dl1a}<div class="row">${btn('這一位 PDF', 'sm')}${btn('這一位 Word', 'sm')}</div></div></div></div>`),
  dk('合併', rail(dl1a)),
].join(''));
/* ───── 輸出 ───── */
const fit = `<script>function fit(){for(const f of document.querySelectorAll('.fit')){const d=f.firstElementChild;d.style.zoom=1;const room=f.closest('.shots').clientWidth-2;const w=d.offsetWidth;d.style.zoom=Math.min(1,room/w);f.style.width=Math.min(w,room)+2+'px'}}addEventListener('resize',fit);fit()</script>`;
const pageBody = (title, intro, sections) => `<div class="page"><h1>${title}</h1><p class="intro">${intro}</p>${sections}</div>${fit}`;
const full = (title, body, head = '') => `<!doctype html>\n<html lang="zh-Hant">\n<head>\n<!-- 定案模擬頁（2026-12-25 使用者裁示）。資料全部虛構。由 ../build/f134.mjs 產生。 -->\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${title}</title>\n${head}<style>\n${tokens}\n${css}</style>\n</head>\n<body>\n${body}\n</body>\n</html>\n`;

const INTRO = '定案稿（2026-12-25）。資料全部虛構。手機、平板、桌機畫面會縮到目前視窗寬度。';
for (const [name, title, sections] of [
  ['改版-沿用統計設定', '沿用上次的統計設定', f1],
  ['改版-雲端讀回', '從雲端硬碟讀回設定', f3],
  ['改版-雲端覆蓋保護', '開始備份前的覆蓋保護', guardPage],
  ['改版-全班合併PDF', '全班合併成一個 PDF', f4a],
]) writeFileSync(join(here, '../mockups', `${name}.html`), full(title, pageBody(title, INTRO, sections)));

if (process.argv[2]) {
  writeFileSync(process.argv[2], full('三項新功能稿', pageBody('三項新功能定案稿（F1、F3、F4）', INTRO, f1 + f3 + guardPage + f4a), '<meta name="claude:search" content="Design mockups in Traditional Chinese for a teacher survey tool: restored statistics settings, restoring settings from cloud storage, protection before overwriting a backup, and a merged class PDF download. Fictional data.">\n'));
}
