// 2026-12-21 全面檢視 UI 類 issue 的回歸測試（#311～#338）。
// 這個專案的單元測試跑在 node（沒有 DOM），元件行為抽成純函式測；只能看原始碼的項目以掃描原始碼把關。
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

const UI = join(__dirname);
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const TSX = walk(UI).filter((f) => f.endsWith('.tsx'));
/** 拆檔的三個大畫面（#337）：檢查時連同子資料夾一起看。 */
const SPLIT: Record<string, string> = { 'StatsView.tsx': 'stats', 'OutputView.tsx': 'output', 'CourseView.tsx': 'course' };
const src = (f: string): string => {
  const own = readFileSync(f, 'utf8');
  const dir = SPLIT[basename(f)];
  if (!dir) return own;
  const sub = join(f, '..', dir);
  return [own, ...readdirSync(sub).map((n) => readFileSync(join(sub, n), 'utf8'))].join('\n');
};
/** 去掉註解的原始碼（掃描寫死的文字時不算註解）。 */
const code = (f: string): string => src(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const CSS = readFileSync(join(UI, 'app.css'), 'utf8');

describe('#311 選檔按鈕可以用鍵盤操作', () => {
  it('label.btn 裡的 file input 不用 hidden（display:none 無法聚焦），改用 .sr', () => {
    const bad: string[] = [];
    for (const f of TSX) {
      const s = src(f);
      for (const m of s.matchAll(/<label class="btn[^"]*">[\s\S]*?<\/label>/g)) {
        if (/type="file"/.test(m[0]) && !/class="sr"/.test(m[0])) bad.push(f);
      }
    }
    expect(bad).toEqual([]);
  });
  it('聚焦 file input 時按鈕外觀有 3px 焦點框', () => {
    expect(CSS).toMatch(/label\.btn:has\(> input\[type='file'\]:focus-visible\)\s*\{\s*outline: 3px solid var\(--accent\)/);
  });
});

describe('#312 主題列刪除中間一列後，其後各列保留自己的 key', () => {
  it('RowIds：刪第一列後，原第二、三列的 id 不變', async () => {
    const { RowIds } = await import('./row-ids');
    const r = new RowIds();
    const [a, b, c] = [...r.sync(3)];
    r.remove(0);
    expect([...r.sync(2)]).toEqual([b, c]);
    expect(a).not.toBe(b);
    r.insert(2);
    const after = r.sync(3);
    expect(after.slice(0, 2)).toEqual([b, c]);
    expect(new Set(after).size).toBe(3);
  });
  it('主題列不再用索引當 key，關鍵詞欄是受控欄位', () => {
    const s = src(join(UI, 'views/OpinionTabs.tsx'));
    expect(s).not.toMatch(/<div key=\{i\} class="theme-row">/);
    expect(s).not.toMatch(/defaultValue=\{th\.keywords/);
  });
});

describe('#313 切換語言後選課頁、選課輸出頁與趨勢卡跟著換', () => {
  it('src/ui 沒有在模組頂層把 S.xxx 存成常數', () => {
    const bad: string[] = [];
    for (const f of walk(UI).filter((x) => /\.tsx?$/.test(x) && !x.endsWith('.test.ts'))) {
      for (const line of src(f).split('\n')) {
        if (/^(export )?const \w+ = (S|strings)\.[\w.]+;/.test(line) || /^(export )?const \w+ = \{[^}]*:\s*(S|strings)\.\w+\.\w+/.test(line)) bad.push(`${f}: ${line}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('換成英文後，S.course 是新的英文物件（呼叫端在繪製時讀取才拿得到）', async () => {
    const { strings } = await import('./strings');
    const { applyLang } = await import('./locale');
    const before = strings.course;
    await applyLang('en');
    try {
      expect(strings.course).not.toBe(before);
      expect(strings.course.out).not.toBe(before.out);
    } finally {
      await applyLang('zh');
    }
  });
});

describe('#314 還沒有名單時，班級欄可以先打字', () => {
  it('空名單時顯示草稿；有名單時顯示第一列的班級', async () => {
    const { rosterClassValue, parsePastedRoster } = await import('../app/roster-input');
    expect(rosterClassValue([], '三年二班')).toBe('三年二班');
    expect(rosterClassValue([{ class: '一年一班', seat: '1', name: '甲' }], '三年二班')).toBe('一年一班');
    // 先填班級再貼上：貼上的名單用這個班級
    const cls = rosterClassValue([], '三年二班');
    expect(parsePastedRoster('1 王小明', false, cls)[0]!.class).toBe('三年二班');
  });
});

describe('#315 批次輸出失敗時顯示「在第 N 份失敗」；離開輸出頁就停止', () => {
  it('進度寫進 tracker 後，之後才建立的讀取者也拿得到最新值（不受閉包影響）', async () => {
    const { failedAtText, progTracker } = await import('./output-progress');
    const seen: unknown[] = [];
    const tr = progTracker((v) => seen.push(v));
    const stale = tr.get(); // 按下按鈕那次的值
    tr.set({ d: 0, t: 10 });
    tr.set({ d: 3, t: 10 });
    expect(stale).toBeNull();
    const at = (d: number, t: number) => `第 ${d}／${t} 份`;
    expect(failedAtText(tr.get(), at)).toBe(' 第 4／10 份');
    expect(failedAtText(null, at)).toBe('');
    expect(failedAtText({ d: 10, t: 10 }, at)).toBe('');
    expect(seen).toHaveLength(2);
  });
  it('OutputView 的 catch 讀 ref 的進度，並在卸載時設定取消旗標', () => {
    const s = src(join(UI, 'views/OutputView.tsx'));
    expect(s).toMatch(/failedAtText\(progRef\.current/);
    expect(s).toMatch(/\(\) => \(\) => \{\s*cancelRef\.current = true;/);
  });
});

describe('#316 檔案拖到拖放框以外的地方，不會讓瀏覽器把整個程式換掉', () => {
  it('首頁整頁可放；其他頁擋掉並提示；不是檔案或拖放框已處理就不管', async () => {
    const { dropAction, leftBox } = await import('./drop');
    expect(dropAction(['Files'], 'home', false)).toBe('open');
    expect(dropAction(['Files'], 'stats', false)).toBe('block');
    expect(dropAction(['Files'], 'home', true)).toBe('ignore');
    expect(dropAction(['text/plain'], 'stats', false)).toBe('ignore');
    expect(dropAction(undefined, 'stats', false)).toBe('ignore');
    const child = {};
    const box = { contains: (n: unknown) => n === child };
    expect(leftBox(box, child)).toBe(false); // 移到框內子元素：不算離開
    expect(leftBox(box, null)).toBe(true);
  });
  it('App 掛了 window 層級的 dragover／drop', () => {
    const s = src(join(UI, 'App.tsx'));
    expect(s).toMatch(/window\.addEventListener\('dragover'/);
    expect(s).toMatch(/window\.addEventListener\('drop'/);
  });
  it('提示有中英文', async () => {
    const { extraZh, extraEn } = await import('./strings-extra');
    expect(extraZh.dropHomeOnly).toMatch(/首頁/);
    expect(extraEn.dropHomeOnly).toMatch(/Home/);
  });
});

describe('#317 彈出面板疊兩層：Esc 只關上層、焦點不掉到 body、背景不捲動', () => {
  it('只有最上層面板處理鍵盤', async () => {
    const { pushLayer, popLayer, isTopLayer, layerCount } = await import('./parts/sheet-stack');
    const n0 = layerCount();
    const a = pushLayer();
    const b = pushLayer();
    expect(isTopLayer(a)).toBe(false);
    expect(isTopLayer(b)).toBe(true);
    popLayer(b);
    expect(isTopLayer(a)).toBe(true);
    popLayer(a);
    expect(layerCount()).toBe(n0);
  });
  it('開啟前的元素已被移除時，焦點改到備援元素', async () => {
    const { focusTarget } = await import('./parts/sheet-stack');
    const gone = { isConnected: false, id: 'gone' };
    const here = { isConnected: true, id: 'here' };
    const fb = { isConnected: true, id: 'main' };
    expect(focusTarget(here, () => fb)).toBe(here);
    expect(focusTarget(gone, () => fb)).toBe(fb);
    expect(focusTarget(null, () => fb)).toBe(fb);
  });
  it('Esc 與 ✕ 呼叫最新的 onClose；CSS 鎖背景捲動', () => {
    const s = src(join(UI, 'parts/parts.tsx'));
    expect(s).toMatch(/onClose\.current = props\.onClose/);
    expect(s).not.toMatch(/onClick=\{props\.onClose\}/);
    expect(CSS).toMatch(/body:has\(\.scrim\)\s*\{\s*overflow: hidden;/);
    expect(CSS).toMatch(/overscroll-behavior: contain/);
  });
});

describe('#318 「移到…」面板：在 ✕ 上按 Enter 是關閉，不是移動', () => {
  it('只有焦點在選項列上的 Enter 才確認移動', async () => {
    const { moveEnterConfirms } = await import('./keys');
    const opt = { closest: (q: string) => (q === '[data-move-opt]' ? {} : null) };
    const closeBtn = { closest: () => null };
    expect(moveEnterConfirms('Enter', opt, true)).toBe(true);
    expect(moveEnterConfirms('Enter', closeBtn, true)).toBe(false);
    expect(moveEnterConfirms('Enter', opt, false)).toBe(false);
    expect(moveEnterConfirms('Space', opt, true)).toBe(false);
  });
});

describe('#319 工作區不再整區設成 aria-live', () => {
  it('統計頁、準備資料、選課結果的主容器沒有 aria-live，改用一行狀態', () => {
    for (const [f, re] of [
      ['views/StatsView.tsx', /<section class="wb-main" aria-live/],
      ['views/Prepare.tsx', /<section class="panel" aria-live/],
      ['views/CourseView.tsx', /<section class="wb-main" aria-live/],
    ] as const) {
      const s = src(join(UI, f));
      expect(s).not.toMatch(re);
      expect(s).toMatch(/<LiveStatus /);
    }
  });
  it('狀態文字有中英文', async () => {
    const { extraZh, extraEn } = await import('./strings-extra');
    expect(extraZh.nowShowing('第 1 題')).toBe('已切換到：第 1 題');
    expect(extraEn.nowShowing('Q1')).toBe('Now showing: Q1');
  });
});

describe('#320 投影唱票：Esc 先確認；10 位以上候選人不標沒有作用的鍵位', () => {
  it('數字鍵只對應前 9 位', async () => {
    const { tallyKeyIndex, tallyKeyLabel } = await import('./keys');
    expect(tallyKeyIndex('1', 11)).toBe(0);
    expect(tallyKeyIndex('9', 11)).toBe(8);
    expect(tallyKeyIndex('0', 11)).toBeNull();
    expect(tallyKeyIndex('5', 3)).toBeNull();
    expect(tallyKeyIndex('b', 3)).toBeNull();
    expect(tallyKeyLabel(8)).toBe('9');
    expect(tallyKeyLabel(9)).toBeNull(); // 第 10 位
    expect(tallyKeyLabel(10)).toBeNull();
  });
  it('已唱過票時 Esc 要確認', async () => {
    const { tallyEscape } = await import('./keys');
    expect(tallyEscape(0)).toBe('close');
    expect(tallyEscape(3)).toBe('confirm');
  });
  it('確認與超票提示有中英文', async () => {
    const { voteZh, voteEn } = await import('./strings-vote');
    expect(voteZh.tally.leaveBody(3)).toMatch(/3 票/);
    expect(voteEn.tally.leaveBody(3)).toMatch(/3 ballots/);
    expect(voteZh.tally.over(2)).toMatch(/2 票/);
  });
});

describe('#321 拖曳時停在同一個目標不重設狀態', () => {
  it('changeGate 只在值改變時放行', async () => {
    const { changeGate } = await import('./gate');
    const g = changeGate<string | null>();
    expect([g(null), g(null), g('甲'), g('甲'), g('甲'), g(null)]).toEqual([true, false, true, false, false, true]);
  });
});

/** 假的把手元素：記錄目前還掛著的監聽（支援 once 與 signal）。 */
class FakeHandle {
  live = new Set<{ type: string; fn: (e: PointerEvent) => void; once: boolean }>();
  addEventListener(type: string, fn: (e: PointerEvent) => void, o?: AddEventListenerOptions) {
    const rec = { type, fn, once: !!o?.once };
    if (o?.signal?.aborted) return;
    this.live.add(rec);
    o?.signal?.addEventListener('abort', () => this.live.delete(rec));
  }
  setPointerCapture() {}
  fire(type: string, x = 0, y = 0) {
    for (const r of [...this.live]) {
      if (r.type !== type) continue;
      if (r.once) this.live.delete(r);
      r.fn({ clientX: x, clientY: y } as PointerEvent);
    }
  }
}

describe('#327 觸控拖曳把手不會累積事件監聽', () => {
  it('觸控按放 5 次、滑鼠按放、取消後，把手上沒有殘留監聽', async () => {
    const { armDrag } = await import('./editor/drag');
    const el = new FakeHandle();
    const cb = { start: () => {}, moved: () => {}, dragging: () => false };
    for (let i = 0; i < 5; i++) {
      armDrag(el, { pointerType: 'touch', pointerId: 1, clientX: 0, clientY: 0 }, cb);
      el.fire('pointermove', 2, 2);
      el.fire('pointerup');
    }
    armDrag(el, { pointerType: 'mouse', pointerId: 1, clientX: 0, clientY: 0 }, cb);
    el.fire('pointermove', 20, 0);
    el.fire('pointerup');
    armDrag(el, { pointerType: 'touch', pointerId: 1, clientX: 0, clientY: 0 }, cb);
    el.fire('pointercancel');
    expect(el.live.size).toBe(0);
  });
  it('滑鼠移動超過 4px 才開始，只開始一次', async () => {
    const { armDrag } = await import('./editor/drag');
    const el = new FakeHandle();
    let starts = 0;
    armDrag(el, { pointerType: 'mouse', pointerId: 1, clientX: 0, clientY: 0 }, { start: () => starts++, moved: () => {}, dragging: () => starts > 0 });
    el.fire('pointermove', 3, 0);
    expect(starts).toBe(0);
    el.fire('pointermove', 10, 0);
    el.fire('pointermove', 20, 0);
    expect(starts).toBe(1);
    el.fire('pointerup');
  });
});

describe('#322 統計頁、輸出頁重繪時不重掃整份資料', () => {
  it('memoLast：相依值沒變就沿用上次結果', async () => {
    const { memoLast } = await import('./memo');
    let runs = 0;
    const table = { rows: [] };
    const cols = [1];
    const f = memoLast((t: object, c: object) => (runs++, [t, c]), (t, c) => [t, c]);
    const a = f(table, cols);
    for (let i = 0; i < 10; i++) expect(f(table, cols)).toBe(a); // 打 10 個字
    expect(runs).toBe(1);
    f(table, [2]);
    expect(runs).toBe(2);
  });
  it('ScoreHints 只訂閱 session 並記住整表掃描；輸出頁的空審稿、簽章、可能姓名都有記憶', () => {
    const st = src(join(UI, 'views/StatsView.tsx'));
    expect(st).toMatch(/useAppSelector\(\(st\) => st\.session\)/);
    expect(st).toMatch(/useMemo\(\(\) => \(s && s\.kind === 'feedback' \? suspectScoreColumns/);
    const out = src(join(UI, 'views/OutputView.tsx'));
    expect(out).toMatch(/const review = useMemo\(/);
    expect(out).toMatch(/const sig = useMemo\(/);
    expect(out).toMatch(/const nameFlags = useMemo\(/);
  });
});

describe('#324 英文介面不再出現寫死的中文', () => {
  it('分隔符、括號、輸出檔名、失敗訊息有英文版', async () => {
    const { strings } = await import('./strings');
    const { applyLang } = await import('./locale');
    expect([strings.listSep, strings.clauseSep, strings.paren(3)]).toEqual(['、', '；', '（3）']);
    expect(strings.output.fileNames.classTable).toBe('班級總表');
    await applyLang('en');
    try {
      expect([strings.listSep, strings.clauseSep, strings.paren(3)]).toEqual([', ', '; ', ' (3)']);
      const fn = strings.output.fileNames;
      const cjk = /[\u3000-\u9fff\uff00-\uffef]/;
      for (const v of [fn.classTable, fn.personal, fn.vote, fn.report, fn.partial(3), ...Object.values(fn.audience), strings.output.failedShort]) expect(v).not.toMatch(cjk);
    } finally {
      await applyLang('zh');
    }
  });
  it('核心的主題與量表標籤檢查回傳代碼，畫面用字串表組句', async () => {
    const { validateThemes, validateLabels } = await import('../core');
    expect(validateThemes([{ name: '', keywords: [] }])).toEqual([{ code: 'noName', n: 1 }, { code: 'noWords', name: '', n: 1 }]);
    expect(validateLabels([{ value: 1, label: 'a' }, { value: 2, label: 'a' }])).toEqual([{ code: 'dupLabel', label: 'a' }]);
    const { extraEn } = await import('./strings-extra');
    expect(extraEn.opinionTabs.themeProblem.dupName('Fun')).toBe('Theme "Fun" is listed twice');
  });
  it('編輯器新加入區塊的名稱、範例學生與範例資料有英文版', async () => {
    const { edEn, edZh } = await import('./strings-editor');
    const cjk = /[\u3000-\u9fff\uff00-\uffef]/;
    for (const v of [edEn.blkTable, edEn.blkChart, edEn.blkPraise, edEn.blkTeacher, edEn.studentLabel('Alex', '6'), ...edEn.sampleItems, ...edEn.sampleStudents.flat(), ...Object.values(edEn.sampleVars)]) expect(v).not.toMatch(cjk);
    expect(Object.keys(edEn.sampleVars)).toEqual(Object.keys(edZh.sampleVars)); // 變數名稱是範本的鍵，不翻譯
    expect(edZh.studentLabel('林小宇', '6')).toBe('林小宇（6 號）');
  });
  it('原本寫死的地方改用字串表', () => {
    const panels = src(join(UI, 'editor/Panels.tsx'));
    expect(panels).not.toMatch(/label: '(評分表|圖表|同學的話|老師評語)'/);
    const out = code(join(UI, 'views/OutputView.tsx'));
    expect(out).not.toMatch(/班級總表|個人回饋單|票選結果|統計報告|已完成 \$\{/);
    expect(out).not.toMatch(/failed\.replace\(/);
    for (const f of ['views/StatsView.tsx', 'views/OutputView.tsx', 'views/VoteGuard.tsx', 'views/CourseView.tsx', 'views/CourseOutput.tsx', 'views/TallyProjector.tsx']) {
      expect(src(join(UI, f)), f).not.toMatch(/\.join\('[、；]'\)|（\$\{/);
    }
    expect(src(join(UI, 'views/StatsView.tsx'))).not.toMatch(/includes\('重複'\)/);
  });
});

describe('#325 輸出頁的下載提示不再壓在預覽視窗上；「⋯」選單點外面會關', () => {
  const z = (name: string): number => Number(new RegExp(`--z-${name}: (\\d+);`).exec(CSS)?.[1]);
  const zOf = (sel: string): string => {
    const i = CSS.indexOf(`${sel} {`);
    return /z-index: ([^;]+);/.exec(CSS.slice(i, CSS.indexOf('}', i)))?.[1] ?? '';
  };
  it('疊放順序表：提示在遮罩之下，toast 在遮罩之上', () => {
    expect(z('status')).toBeLessThan(z('scrim'));
    expect(z('toast')).toBeGreaterThan(z('scrim'));
    expect(zOf('.out-status')).toBe('var(--z-status)');
    expect(zOf('.scrim')).toBe('var(--z-scrim)');
    expect(CSS).not.toMatch(/rgb\(0 0 0 \/ 18%\)/);
  });
  it('開預覽時清掉舊訊息；選單是 menu／menuitem 並處理外部點擊', () => {
    const out = src(join(UI, 'views/OutputView.tsx'));
    expect(out).toMatch(/job\.setMsg\(null\);\s*setPreviewOpen\(true\)/);
    expect(out).toMatch(/aria-haspopup="menu"/);
    expect(out).toMatch(/role="menuitem"/);
    expect(out).toMatch(/addEventListener\(\s*'pointerdown'/);
  });
});

describe('#326 範本編輯器的三欄斷點隨視窗大小更新', () => {
  it('編輯器用 useMedia 監聽 900px，render 裡不再直接讀 matchMedia', () => {
    const s = src(join(UI, 'editor/EditorView.tsx'));
    expect(s).toMatch(/useMedia\('\(min-width: 900px\)'\)/);
    expect(s).not.toMatch(/matchMedia\(/);
    expect(src(join(UI, 'parts/media.ts'))).toMatch(/addEventListener\('change', f\)/);
  });
});

describe('#328 統計圖只有一個 Tab 停駐點，讀屏讀得到長條', () => {
  it('40 根長條只有第一根 tabindex=0；外層是 group 不是 img', async () => {
    const { barsSvg, columnsSvg } = await import('./chart-svg');
    const rows = Array.from({ length: 40 }, (_, i) => ({ label: `學生${i + 1}`, value: i }));
    for (const svg of [barsSvg(rows, { title: '總分' }), columnsSvg([1, 2, 3], ['1', '2', '3'], { title: '分布' })]) {
      expect(svg.match(/tabindex="0"/g)).toHaveLength(1);
      expect(svg).toMatch(/^<svg[^>]*role="group"/);
    }
  });
  it('方向鍵在長條間移動，到頭繞回', async () => {
    const { rovingNext } = await import('./keys');
    expect(rovingNext('ArrowDown', 0, 3)).toBe(1);
    expect(rovingNext('ArrowRight', 2, 3)).toBe(0);
    expect(rovingNext('ArrowUp', 0, 3)).toBe(2);
    expect(rovingNext('End', 0, 3)).toBe(2);
    expect(rovingNext('Home', 2, 3)).toBe(0);
    expect(rovingNext('Tab', 0, 3)).toBeNull();
    expect(src(join(UI, 'views/StatsView.tsx'))).toMatch(/onKeyDown=\{onChartKeys\}/);
  });
});

describe('#329 單選群組支援方向鍵且只停一次 Tab；名單頁不用 tablist；頂列可見字與無障礙名稱一致', () => {
  it('Tab 停駐點：選中的那項；都沒選時第一項', async () => {
    const { radioTabIndex } = await import('./keys');
    expect([0, 1, 2].map((i) => radioTabIndex(i === 1, i, true))).toEqual([-1, 0, -1]);
    expect([0, 1, 2].map((i) => radioTabIndex(false, i, false))).toEqual([0, -1, -1]);
  });
  it('OptionGroup 與名單頁、工作表選擇、整包還原模式都掛了方向鍵', () => {
    expect(src(join(UI, 'parts/parts.tsx')).match(/role="radiogroup" aria-label=\{props\.label\} onKeyDown=\{onRadioKeys\}/g)).toHaveLength(2);
    expect(src(join(UI, 'views/SheetPick.tsx'))).toMatch(/onKeyDown=\{onRadioKeys\}/);
    expect(src(join(UI, 'views/SettingsExtra.tsx')).match(/onKeyDown=\{onRadioKeys\}/g)).toHaveLength(2);
    const roster = src(join(UI, 'views/RosterView.tsx'));
    expect(roster).not.toMatch(/role="tablist"|role="tab"/);
    expect(roster).toMatch(/<OptionGroup/);
  });
  it('「重新開始」鈕的無障礙名稱就是可見字', async () => {
    expect(src(join(UI, 'parts/Chrome.tsx'))).toMatch(/onClick=\{requestRestart\} aria-label=\{extra\(\)\.chrome\.restart\}/);
  });
});

describe('#330 切換被評學生時，老師評語區的常用評語狀態不沿用上一位', () => {
  it('TeacherComment 以學生的鍵當 key，換人就重建', () => {
    const s = src(join(UI, 'views/StatsView.tsx'));
    expect(s).toMatch(/<TeacherComment key=\{props\.teacher\.key\}/);
    expect(s).toMatch(/key: selT\.key,/);
  });
});

describe('#331 去識別化預覽的「留著」不是沒有作用的按鈕', () => {
  it('已採用／已改寫顯示狀態標籤；其他狀態的「留著」會採用這則', () => {
    const s = code(join(UI, 'views/ReviewParts.tsx'));
    expect(s).not.toMatch(/data-testid="pv-keep" disabled=/);
    expect(s).toMatch(/data-testid="pv-keep" onClick=\{\(\) => updateReview\(\(r\) => setComment\(r, props\.itemKey, 'adopt'\)\)\}/);
    expect(s).toMatch(/data-testid="pv-kept"/);
  });
});

describe('#332 學生名單可刪除、新增單一列，清除後可以復原', () => {
  it('刪除第 2 列後人數少 1、問題標籤重算；刪到沒有列等於沒有名單；加一列帶入班級', async () => {
    const { addRosterRow, removeRosterRow, rosterFromRows } = await import('../app/roster-input');
    const rows = [
      { class: '', seat: '1', name: '王小明' },
      { class: '', seat: '1', name: '李小華' }, // 多貼了一列：座號重複
      { class: '', seat: '2', name: '陳大文' },
    ];
    const before = rosterFromRows(rows);
    const after = rosterFromRows(removeRosterRow(rows, 1)!);
    expect(after.students.length).toBe(before.students.length - 1);
    expect(before.problems.length).toBeGreaterThan(0);
    expect(after.problems).toEqual([]);
    expect(removeRosterRow([rows[1]!], 0)).toBeNull();
    expect(addRosterRow(rows, '三年二班').at(-1)).toEqual({ class: '三年二班', seat: '', name: '' });
  });
  it('列用穩定 key；清除改成可復原', () => {
    const s = src(join(UI, 'views/RosterView.tsx'));
    expect(s).not.toMatch(/<tr key=\{i\}/);
    expect(s).toMatch(/data-testid="roster-row-del"/);
    expect(s).toMatch(/data-testid="roster-row-add"/);
    expect(s).toMatch(/data-testid="roster-undo-clear"/);
  });
});

describe('#333 「是之前的問卷嗎？」按 Esc／點遮罩只是先關掉，不等於「不是」', async () => {
  const store = await import('../app/store');
  const fake = (): import('../app/store').Session =>
    ({ name: 'x', recognition: { survey: { id: 's1', name: '舊問卷' }, similarity: 0.9 } }) as unknown as import('../app/store').Session;
  it('deferRecognition 保留辨識結果、只標記先不回答；rejectRecognition 才真的清掉', () => {
    store.set({ session: fake() });
    store.deferRecognition();
    expect(store.getState().session?.recognition?.survey.name).toBe('舊問卷');
    expect(store.getState().session?.recognitionDeferred).toBe(true);
    store.rejectRecognition();
    expect(store.getState().session?.recognition).toBeNull();
    expect(store.getState().session?.recognitionDeferred).toBeFalsy();
    store.set({ session: null });
  });
  it('面板的 onClose 用 deferRecognition，頁頭有「套用」提示', () => {
    const s = src(join(UI, 'views/Prepare.tsx'));
    expect(s).not.toMatch(/onClose=\{rejectRecognition\}/);
    expect(s).toMatch(/onClose=\{deferRecognition\}/);
    expect(s).toMatch(/data-testid="recognition-later"/);
  });
});

describe('#334 toast：同樣文字再出現要重新計時；雲端警示擋住時不計時', async () => {
  const store = await import('../app/store');
  it('每次 set 一則 toast（即使文字一樣）toastSeq 都加 1；收起（null）不加', () => {
    store.set({ toast: null });
    const a = store.getState().toastSeq;
    store.set({ toast: '已複製' });
    store.set({ toast: '已複製' });
    expect(store.getState().toastSeq).toBe(a + 2);
    store.set({ toast: null });
    expect(store.getState().toastSeq).toBe(a + 2);
    store.set({ dirty: false });
    expect(store.getState().toastSeq).toBe(a + 2);
  });
  it('App 的計時 effect 依 toastSeq 與 cloudAlert 重跑，有雲端警示時不啟動計時', () => {
    const s = code(join(UI, 'App.tsx'));
    expect(s).toMatch(/\[st\.toastSeq, st\.cloudAlert\]/);
    expect(s).toMatch(/if \(!st\.toast \|\| st\.cloudAlert\) return/);
  });
});

describe('#338 大名單分頁、名單驗證不每次重算', async () => {
  const { pageSlice } = await import('./paging');
  it('200 列以下不分頁', () => {
    expect(pageSlice(200, 0)).toEqual({ paged: false, page: 0, pages: 1, from: 0, to: 200 });
  });
  it('超過 200 列每頁 100 列，頁碼超出範圍會夾回最後一頁', () => {
    expect(pageSlice(1000, 0)).toEqual({ paged: true, page: 0, pages: 10, from: 0, to: 100 });
    expect(pageSlice(250, 2)).toEqual({ paged: true, page: 2, pages: 3, from: 200, to: 250 });
    expect(pageSlice(250, 9).page).toBe(2);
    expect(pageSlice(250, -1).page).toBe(0);
  });
  it('名單編輯表：rosterFromRows 用 useMemo（在 early return 之前），表格只畫目前這頁', () => {
    const s = code(join(UI, 'views/RosterView.tsx'));
    const memo = s.indexOf('useMemo(() => rosterFromRows(');
    expect(memo).toBeGreaterThan(0);
    expect(memo).toBeLessThan(s.indexOf('if (!s) return null'));
    expect(s).toMatch(/rows\.slice\(pg\.from, pg\.to\)/);
    expect(s).toMatch(/<Pager [^>]*testId="roster-pager"/);
  });
  it('選課名單超過門檻也分頁', () => {
    const s = code(join(UI, 'views/CourseView.tsx'));
    expect(s).toMatch(/rows\.slice\(pg\.from, pg\.to\)/);
    expect(s).toMatch(/testId="course-pager"/);
  });
});

describe('#322 統計頁、輸出頁只在用到的狀態改變時重繪', () => {
  it('兩個畫面與子元件不訂閱整個 store，App 重繪也不帶著重繪', () => {
    for (const f of ['views/StatsView.tsx', 'views/OutputView.tsx']) expect(code(join(UI, f))).not.toMatch(/useApp\(\)/);
    expect(code(join(UI, 'App.tsx')).match(/isolated: true/g)).toHaveLength(2);
  });
});

describe('#335 #336 樣式：不寫死色碼、不重複、沒有死規則', () => {
  const css = ['app.css', 'editor/editor.css'].map((f) => readFileSync(join(UI, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''));
  it('色碼一律走 token（條件區塊的斜紋例外：改用 token 會改變深色模式的外觀）', () => {
    const hits = css.flatMap((s) => s.split(/\r?\n/).filter((l) => /#[0-9a-fA-F]{3,8}\b(?![\w-])(?=[^{]*(;|$))|rgba?\(/.test(l)));
    expect(hits.map((l) => l.trim())).toEqual(['background-image: repeating-linear-gradient(135deg, transparent 0 6px, rgba(185, 127, 0, 0.08) 6px 12px);']);
  });
  it('已移除的死規則與重複區塊沒有回來', () => {
    for (const dead of ['.issue-card', '.open-cell', '.rowbtn-end', '.ph-chart']) expect(css.join('')).not.toContain(dead);
    for (const sel of [/^\.g-chooser \{/gm, /^\.g-row \{/gm, /^\.scrim \{[^}]*position/gm, /^\.tpl-grid \{/gm, /^\.out-thumb \{/gm]) expect(css[0]!.match(sel)).toHaveLength(1);
  });
});
