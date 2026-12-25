// 預設範本：把統計結果（一般資料結構）排成文件模型。範本不碰統計運算，只負責呈現。
import { fixed1 } from '../core/text';
import { A4_LANDSCAPE, A4_PORTRAIT, type CellMark, type DocModel, type Block, type TableBlock, cellLineH, contentWidth, diffText, fillVars, HERO_FILL, PLAIN } from './model';

const NAVY = '#1f4e79';
const fmt1 = (n: number | null | undefined): string => (n === null || n === undefined || !Number.isFinite(n) ? '—' : fixed1(n));

export interface PersonalFeedbackInput {
  school?: string;
  className: string;
  /** 事項／課程名稱，例如「分組專題報告」。 */
  topic: string;
  student: { seat: number | string; name: string };
  scaleMax: number;
  /** 各題項：自己的他評平均與班級平均（沒有有效分數用 null）。 */
  items: { label: string; mine: number | null; classMean: number | null }[];
  /** 平均列：各題項平均後的總平均。 */
  average: { mine: number | null; classMean: number | null };
  praise: string[];
  advice: string[];
  /** 優點區塊的標題；不分優點與建議、一律放「留言」時改成「同學的留言」。 */
  praiseTitle?: string;
  teacherComment?: string;
  /** 被評者自評時寫的留言：只在教師版出現（呼叫端只給教師版，Issue #261）。 */
  selfComment?: string;
  /** 已畫好的圖表（PNG）。 */
  chartPng?: Uint8Array;
  /** 圖的高度（寬固定 440）；沒給就用 190。題數多時圖較高，不能寫死（#144）。 */
  chartH?: number;
  /** 依範本圖表區塊的設定（類型、參考線、顏色）預先畫好的圖，鍵由 editor 的 chartKey 決定；沒有對應的鍵就退回 chartPng。 */
  charts?: Record<string, { png: Uint8Array; h: number }>;
  /** 標題、副標的範本，可含變數 {姓名}{座號}{班級}{事項}。 */
  titleTemplate?: string;
  /** 摘要數字列用的統計；沒有的欄位在輸出時略過。名次只在老師版顯示（compile 處理）。 */
  stats?: { rank?: number | null; count?: number | null; median?: number | null; sd?: number | null };
  /** 自評對照表用：同學給的與自己給的；空陣列或沒有 = 不輸出。 */
  selfCompare?: { item: string; others: number; self: number }[];
}

/** 教師版個人回饋單「自評留言」區塊的標題（Issue #261）。 */
export const SELF_COMMENT_TITLE = '自評留言（只給老師看）';

/** 個人回饋單（含平均列）。 */
export function personalFeedbackDoc(inp: PersonalFeedbackInput): DocModel {
  const v = { 姓名: inp.student.name, 座號: inp.student.seat, 班級: inp.className, 事項: inp.topic };
  const page = A4_PORTRAIT;
  const w = contentWidth(page);
  const blocks: Block[] = [
    { type: 'heading', text: fillVars(inp.titleTemplate ?? '{姓名} 的{事項}回饋單', v), size: 22, color: NAVY, after: 4 },
    { type: 'text', text: fillVars('{班級} {座號} 號｜{事項}', v), size: 11, color: '#5b6b7b', after: 12 },
    {
      type: 'text',
      text: `同學們這次給了你平均 ${fmt1(inp.average.mine)} 分（滿分 ${inp.scaleMax} 分），班級平均為 ${fmt1(inp.average.classMean)} 分。以下是各向度的表現與同學們的留言。`,
      size: 11,
      color: '#222222',
      after: 10,
    },
    { type: 'heading', text: '各向度評分', size: 14, color: NAVY, before: 6, after: 6 },
    { ...scoreTable(inp, w), after: 12 },
  ];
  if (inp.chartPng) blocks.push({ type: 'image', png: inp.chartPng, w: 440, h: inp.chartH ?? 190, after: 12 });
  if (inp.praise.length) {
    blocks.push({ type: 'heading', text: inp.praiseTitle ?? '同學的優點回饋', size: 14, color: NAVY, before: 6, after: 6 });
    blocks.push({ type: 'bullets', items: inp.praise, size: 11, after: 10 });
  }
  if (inp.advice.length) {
    blocks.push({ type: 'heading', text: '同學的建議', size: 14, color: NAVY, before: 6, after: 6 });
    blocks.push({ type: 'bullets', items: inp.advice, size: 11, after: 10 });
  }
  if (inp.selfComment) {
    blocks.push({ type: 'heading', text: SELF_COMMENT_TITLE, size: 14, color: NAVY, before: 6, after: 6 });
    blocks.push({ type: 'text', text: inp.selfComment, size: 11, color: '#222222', after: 10 });
  }
  if (inp.teacherComment) {
    blocks.push({ type: 'heading', text: '老師的話', size: 14, color: NAVY, before: 6, after: 6 });
    blocks.push({ type: 'text', text: inp.teacherComment, size: 11, color: '#222222', after: 0 });
  }
  return {
    blocks,
    footerText: [inp.school, inp.className, inp.student.name].filter(Boolean).join(' '),
    lineH: 18,
    title: fillVars('{姓名} 的{事項}回饋單', v),
  };
}

export interface ClassSummaryInput {
  school?: string;
  /** 以下三項只有 Excel 用（5.45 C）：回覆筆數、產生日期、審稿後的教師版留言。 */
  responses?: number;
  date?: string;
  comments?: { class?: string; seat: number | string; name: string; text: string }[];
  className: string;
  topic: string;
  /** 題項名稱（欄）。 */
  items: string[];
  /** 每位學生一列：各題項的平均與總平均。 */
  students: {
    /** 班級；名單跨班（班級不只一種）時表格最前面多一欄「班級」。 */
    class?: string;
    seat: number | string;
    name: string;
    values: (number | null)[];
    mean: number | null;
    /** 他評人數；有給才多一欄「評分人數」 */
    raters?: number;
    /** 評分人數太少（名次僅供參考） */
    lowSample?: boolean;
  }[];
  /** 班級平均列。 */
  classMeans: (number | null)[];
  classOverall: number | null;
  /** 量表滿分（摘要頁的橫條與分布界線）；沒給當 10。 */
  scaleMax?: number;
}

/** 個人回饋單的「各向度評分」表（範本資料槽與預設範本共用，#309）：各題＋平均列，差距以顯示值計（#297）。 */
export function scoreTable(inp: PersonalFeedbackInput, width: number): TableBlock {
  const diff = (a: number | null, b: number | null) => (a !== null && b !== null ? diffText(a, b) : '—');
  const rows = inp.items.map((it) => [it.label, fmt1(it.mine), fmt1(it.classMean), diff(it.mine, it.classMean)]);
  rows.push(['平均', fmt1(inp.average.mine), fmt1(inp.average.classMean), diff(inp.average.mine, inp.average.classMean)]);
  const w1 = Math.min(100, width / 4);
  return {
    type: 'table',
    widths: [width - w1 * 2 - 57.58, w1, w1, 57.58],
    header: ['向度', '你的平均', '班級平均', '差距'],
    rows,
    emphasisRows: [rows.length - 1],
    align: ['left', 'center', 'center', 'center'],
    rowH: 24,
    size: 10.5,
  };
}

/** 班級總表的欄位：多班時最前面加「班級」，有評分人數時最後加「評分人數」（Excel 與 Word／PDF 共用，#294）。 */
export function classSummaryColumns(inp: ClassSummaryInput): { header: string[]; mixed: boolean; withN: boolean; lowAny: boolean } {
  const mixed = new Set(inp.students.map((s) => s.class ?? '')).size > 1;
  const withN = inp.students.some((s) => s.raters !== undefined);
  const lowAny = inp.students.some((s) => s.lowSample);
  return { header: [...(mixed ? ['班級'] : []), '座號', '姓名', ...inp.items, '平均', ...(withN ? ['評分人數'] : [])], mixed, withN, lowAny };
}

/** 評分人數很少的註記（Excel 與 Word／PDF 同一句）。 */
export const LOW_SAMPLE_NOTE = '＊評分人數很少，名次與平均僅供參考。';

/** 四段分布的界線：滿分的 85%、80%、75%（取到小數一位，和顯示的平均一致）。 */
function distribution(means: number[], max: number): { label: string; n: number }[] {
  const r1 = (x: number) => Math.round(x * 10) / 10;
  const [a, b, c] = [0.85, 0.8, 0.75].map((p) => r1(max * p)) as [number, number, number];
  const below = (x: number) => r1(x - 0.1).toFixed(1);
  const bucket = (lo: number, hi: number) => means.filter((m) => r1(m) >= lo && r1(m) < hi).length;
  return [
    { label: `${a.toFixed(1)} 以上`, n: bucket(a, Infinity) },
    { label: `${b.toFixed(1)}–${below(a)}`, n: bucket(b, a) },
    { label: `${c.toFixed(1)}–${below(b)}`, n: bucket(c, b) },
    { label: `${below(c)} 以下`, n: bucket(-Infinity, c) },
  ];
}

/** 第 1 頁：數字卡、各項班級平均、總平均分布、一句重點。 */
function summaryPage(inp: ClassSummaryInput, width: number): Block[] {
  const max = inp.scaleMax ?? 10;
  const ranked = inp.items
    .map((label, i) => ({ label, v: inp.classMeans[i] ?? null }))
    .filter((x): x is { label: string; v: number } => x.v !== null)
    .sort((a, b) => b.v - a.v);
  const top = ranked[0];
  const low = ranked[ranked.length - 1];
  const means = inp.students.map((s) => s.mean).filter((x): x is number => x !== null);
  const replies = inp.students.reduce((a, s) => a + (s.raters ?? 0), 0);
  const cards = [
    { value: fmt1(inp.classOverall), label: `班級總平均（滿分 ${max}）` },
    { value: `${inp.students.length} 人`, label: replies ? `被評對象・回覆 ${replies} 筆` : '被評對象' },
    ...(top && low ? [{ value: fmt1(top.v), label: `最高：${top.label}` }, { value: fmt1(low.v), label: `最低：${low.label}` }] : []),
  ];
  const gap = 36;
  const left = ((width - gap) * 1.4) / 2.4;
  const dist = distribution(means, max);
  const sub = (text: string): Block => ({ type: 'heading', text, size: 13, color: PLAIN.ink, after: 6 });
  const blocks: Block[] = [
    { type: 'stats', cards, after: 14 },
    {
      type: 'columns',
      widths: [1.4, 1],
      gap,
      after: 16,
      cols: [
        [sub('各項班級平均'), { type: 'bars', labelW: Math.min(150, left * 0.4), valueW: 30, color: '#2554d8', rows: inp.items.map((label, i) => ({ label, text: fmt1(inp.classMeans[i] ?? null), ratio: (inp.classMeans[i] ?? 0) / max })) }],
        [sub('總平均分布（人數）'), { type: 'bars', labelW: 70, valueW: 36, color: '#7f9be3', rows: dist.map((d) => ({ label: d.label, text: `${d.n} 人`, ratio: means.length ? d.n / means.length : 0 })) }],
      ],
    },
  ];
  if (low) blocks.push({ type: 'callout', tone: 'hint', title: '重點', text: `全班「${low.label}」平均最低，下次可以先示範。逐人分數在下一頁。` });
  return blocks;
}

/** 表格儲存格固定尺寸：PDF 與 Word 用同一組列高與每欄人數，頁數才會一樣。 */
const ROW_H = 20;
const CELL_SIZE = 9.5;
const PAD_X = 3;

/** 第 2 頁起：依座號列逐人分數，左右兩欄（欄太多時一欄），固定分頁點。 */
function scorePages(inp: ClassSummaryInput, width: number): Block[] {
  // 「明顯偏低」的門檻：滿分的 10%，最少 1 分（使用者 2026-12-24 裁示）
  const lowGap = Math.max(1, (inp.scaleMax ?? 10) * 0.1);
  const { header, mixed, withN, lowAny } = classSummaryColumns(inp);
  const colCount = inp.items.length + (mixed ? 1 : 0) <= 8 ? 2 : 1;
  const gap = 20;
  const colW = (width - gap * (colCount - 1)) / colCount;
  const classW = 40,
    seatW = 26,
    nameW = 56,
    meanW = 32,
    nW = 30;
  const itemW = (colW - (mixed ? classW : 0) - seatW - nameW - meanW - (withN ? nW : 0)) / Math.max(1, inp.items.length);
  const widths = [...(mixed ? [classW] : []), seatW, nameW, ...inp.items.map(() => itemW), meanW, ...(withN ? [nW] : [])];
  // 每欄人數＝版心高扣掉頁首行、表頭（依最長項目名稱估行數）與圖例後放得下的列數，再留一列給班級平均
  const lh = cellLineH(CELL_SIZE);
  const headLines = Math.max(withN ? 2 : 1, ...inp.items.map((t) => Math.ceil(([...t].length * CELL_SIZE) / Math.max(1, itemW - PAD_X * 2))));
  const room = A4_LANDSCAPE.h - A4_LANDSCAPE.mt - A4_LANDSCAPE.mb - 24 - Math.max(ROW_H, headLines * lh + 6) - (lowAny ? 48 : 32);
  const perCol = Math.max(5, Math.floor(room / ROW_H) - 1);

  const r1 = (x: number) => Math.round(x * 10) / 10;
  const best = inp.items.map((_, i) => {
    const vs = inp.students.map((s) => s.values[i]).filter((v): v is number => v !== null && v !== undefined).map(r1);
    // 全班同分就沒有「最高」可標
    return new Set(vs).size > 1 ? Math.max(...vs) : null;
  });
  const first = (mixed ? 1 : 0) + 2;
  const studentRow = (s: ClassSummaryInput['students'][number]) => ({
    cells: [...(mixed ? [s.class ?? ''] : []), String(s.seat), s.name, ...s.values.map(fmt1), fmt1(s.mean), ...(withN ? [s.raters === undefined ? '' : s.lowSample ? `${s.raters}＊` : String(s.raters)] : [])],
    marks: [
      ...Array<CellMark | null>(first).fill(null),
      ...s.values.map((v, i): CellMark | null => {
        if (v === null) return null;
        if (best[i] === r1(v)) return 'best';
        const mean = inp.classMeans[i];
        return mean !== null && mean !== undefined && r1(mean) - r1(v) >= lowGap - 0.001 ? 'low' : null;
      }),
      null,
      ...(withN ? [null] : []),
    ] as (CellMark | null)[],
  });
  const avgRow = [...(mixed ? [''] : []), '', '班級平均', ...inp.classMeans.map(fmt1), fmt1(inp.classOverall), ...(withN ? [''] : [])];
  const table = (list: ClassSummaryInput['students'], withAvg: boolean): TableBlock => {
    const rows = list.map(studentRow);
    return {
      type: 'table',
      plain: true,
      padX: PAD_X,
      widths,
      header,
      rows: [...rows.map((r) => r.cells), ...(withAvg ? [avgRow] : [])],
      marks: rows.map((r) => r.marks),
      ...(withAvg ? { emphasisRows: [rows.length] } : {}),
      align: [...(mixed ? ['left' as const] : []), 'left', 'left', ...inp.items.map(() => 'right' as const), 'right', ...(withN ? ['right' as const] : [])],
      rowH: ROW_H,
      size: CELL_SIZE,
    };
  };

  const perPage = perCol * colCount;
  const pages = Math.max(1, Math.ceil(inp.students.length / perPage));
  const out: Block[] = [];
  for (let p = 0; p < pages; p++) {
    const chunk = inp.students.slice(p * perPage, (p + 1) * perPage);
    const half = Math.ceil(chunk.length / colCount);
    const lists = colCount === 2 ? [chunk.slice(0, half), chunk.slice(half)] : [chunk];
    const lastCol = lists.reduce((a, l, i) => (l.length ? i : a), 0);
    out.push(
      { type: 'pagebreak' },
      { type: 'text', text: `${[inp.className, inp.topic].filter(Boolean).join(' ')}\u3000班級總表・逐人分數（依座號）`, size: 9, color: PLAIN.head, after: 8 },
      { type: 'columns', gap, cols: lists.map((l, i) => (l.length || i === 0 ? [table(l, p === pages - 1 && i === lastCol)] : [])), after: 8 },
    );
  }
  out.push({ type: 'text', text: `粗體綠底＝該項全班最高\u3000\u3000橘底＝比班級平均低 ${r1(lowGap)} 分以上${lowAny ? `\n${LOW_SAMPLE_NOTE}` : ''}`, size: 9, color: PLAIN.head });
  return out;
}

/** 班級總表的固定版面（第 1 頁摘要、之後逐人分數）。範本資料槽與預設範本共用這一份（#294、#309）。 */
export function classSummaryTable(inp: ClassSummaryInput, width: number): Block[] {
  return [...summaryPage(inp, width), ...scorePages(inp, width)];
}

/** 班級總表標題：沒有班級時前面不留空白。 */
export const classSummaryTitle = (inp: ClassSummaryInput): string => [inp.className, inp.topic, '班級總表'].filter(Boolean).join(' ');

/** 班級總表（A4 橫式，表頭跨頁重複由輸出器處理）。 */
export function classSummaryDoc(inp: ClassSummaryInput): DocModel {
  const page = A4_LANDSCAPE;
  const tbl = classSummaryTable(inp, contentWidth(page));
  const blocks: Block[] = [
    { type: 'text', text: '班級總表・教師存查', size: 10, color: HERO_FILL },
    { type: 'heading', text: [inp.className, inp.topic].filter(Boolean).join(' '), size: 20, color: PLAIN.ink, after: 10 },
    ...tbl,
  ];
  return {
    blocks,
    footerText: [inp.school, inp.className, '班級總表・含學生資料，請依學校規範保管'].filter(Boolean).join(' '),
    lineH: 16,
    page,
    title: classSummaryTitle(inp),
  };
}
