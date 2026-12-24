// 預設範本：把統計結果（一般資料結構）排成文件模型。範本不碰統計運算，只負責呈現。
import { fixed1 } from '../core/text';
import { A4_LANDSCAPE, A4_PORTRAIT, type DocModel, type Block, type TableBlock, contentWidth, diffText, fillVars } from './model';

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

/** 班級總表的表格（＋評分人數很少時的註記）。範本資料槽與預設範本共用這一份（#294、#309）。 */
export function classSummaryTable(inp: ClassSummaryInput, width: number): Block[] {
  const { header, mixed, withN, lowAny } = classSummaryColumns(inp);
  const classW = 56,
    seatW = 40,
    nameW = 70,
    meanW = 56;
  const itemW = (width - (mixed ? classW : 0) - seatW - nameW - meanW * (withN ? 2 : 1)) / Math.max(1, inp.items.length);
  const nCell = (s: { raters?: number; lowSample?: boolean }): string[] => (withN ? [s.raters === undefined ? '' : s.lowSample ? `${s.raters}＊` : String(s.raters)] : []);
  const rows = inp.students.map((s) => [...(mixed ? [s.class ?? ''] : []), String(s.seat), s.name, ...s.values.map(fmt1), fmt1(s.mean), ...nCell(s)]);
  rows.push([...(mixed ? [''] : []), '', '班級平均', ...inp.classMeans.map(fmt1), fmt1(inp.classOverall), ...(withN ? [''] : [])]);
  const table: TableBlock = {
    type: 'table',
    widths: [...(mixed ? [classW] : []), seatW, nameW, ...inp.items.map(() => itemW), meanW, ...(withN ? [meanW] : [])],
    header,
    rows,
    emphasisRows: [rows.length - 1],
    align: [...(mixed ? ['center' as const] : []), 'center', 'left', ...inp.items.map(() => 'center' as const), 'center', ...(withN ? ['center' as const] : [])],
    rowH: 22,
    size: 10,
    ...(lowAny ? { after: 8 } : {}),
  };
  return lowAny ? [table, { type: 'text', text: LOW_SAMPLE_NOTE, size: 10, color: '#5b6b7b' }] : [table];
}

/** 班級總表標題：沒有班級時前面不留空白。 */
export const classSummaryTitle = (inp: ClassSummaryInput): string => [inp.className, inp.topic, '班級總表'].filter(Boolean).join(' ');

/** 班級總表（A4 橫式，表頭跨頁重複由輸出器處理）。 */
export function classSummaryDoc(inp: ClassSummaryInput): DocModel {
  const page = A4_LANDSCAPE;
  const tbl = classSummaryTable(inp, contentWidth(page));
  const blocks: Block[] = [{ type: 'heading', text: classSummaryTitle(inp), size: 18, color: NAVY, after: 8 }, ...tbl.map((b, i) => (i === tbl.length - 1 ? { ...b, after: 0 } : b))];
  return {
    blocks,
    footerText: [inp.school, inp.className, '班級總表'].filter(Boolean).join(' '),
    lineH: 16,
    page,
    title: classSummaryTitle(inp),
  };
}
