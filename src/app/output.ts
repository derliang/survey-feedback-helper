// 輸出接線：把統計結果＋審稿結果轉成 src/export 範本的輸入（一般資料結構）。純函式，不載入任何輸出器。
import { fixed1 } from '../core/text';
import {
  type FeedbackSummary,
  type PersonRef,
  type PseudonymMap,
  type TargetResult,
  buildView,
  cellText,
  median,
  pseudonymize,
  selfVsOthers,
  type ViewKind,
  isLowSample,
  type ScaleLabel,
} from '../core';
import type { BatchItem, ClassSummaryInput, DocModel, PersonalFeedbackInput, XCell, XSheet } from '../export';
import { rosterStudents } from './progress';
import { type Question, type VoteResult } from './analysis';
import { finalText, type Review } from './review';
import type { Session } from './store';
import { fillName } from './phrases';
import { cleanTopic } from '../export/model';
import { overrideKeyFor } from './student-key';
import { fillVars } from '../export/model';

export type Audience = ViewKind;

/** 對外顯示的事項名稱：去掉表單檔名帶來的「(回覆)」等（#144、#298）；所有輸出檔的標題與檔名都用它。 */
export const displayTopic = (s: Pick<Session, 'name'>): string => cleanTopic(s.name) || s.name;

export const AUDIENCE_NAMES: Record<Audience, string> = { teacher: '教師版', student: '學生版', parent: '家長版' };

/** 留言審稿用的鍵：報告回饋以列號、意見調查以「欄:列」。 */
export const feedbackKey = (recordId: number): string => `f${recordId}`;
export const openKey = (col: number, row: number): string => `o${col}:${row}`;

/** 名單與資料裡出現過的所有人，用來遮蔽留言裡的姓名（名單外的人名無法辨識）。 */
export function allPeople(s: Session, summary: FeedbackSummary, raters: PersonRef[]): PersonRef[] {
  return [...rosterStudents(s).map((st) => ({ class: st.class, seat: st.seat, name: st.name })), ...summary.targets.map((t) => t.person), ...raters];
}

export function reviewedTarget(t: TargetResult, review: Review, audience: Audience): TargetResult {
  const comments = t.comments
    .map((c) => ({ recordId: c.recordId, text: finalText(review, feedbackKey(c.recordId), c.text, audience) }))
    .filter((c): c is { recordId: number; text: string } => c.text !== null && c.text.trim() !== '');
  return { ...t, comments };
}

const seatText = (p: PersonRef): string => cellText(p.seat);
const classText = (p: PersonRef): string => cellText(p.class);
const nameText = (p: PersonRef): string => cellText(p.name);

/** 班級排序鍵：中文數字（一～九十九）與天干（甲乙丙…）換成數字，讓「八年四班」排在「八年五班」前、「甲班」在「乙班」前。 */
const STEMS = '甲乙丙丁戊己庚辛壬癸';
const CN = '〇一二三四五六七八九';
function classKey(s: string): string {
  return s
    .replace(/[〇零一二三四五六七八九十]+/g, (m) => {
      const d = (c: string) => (c === '零' ? 0 : CN.indexOf(c));
      if (!m.includes('十')) return [...m].map(d).join('');
      const [hi, lo] = m.split('十');
      return String((hi ? d(hi.at(-1)!) : 1) * 10 + (lo ? d(lo[0]!) : 0));
    })
    .replace(/[甲乙丙丁戊己庚辛壬癸]/g, (c) => String(STEMS.indexOf(c) + 1));
}
/** 座號排序：數字在前（依大小）、不是數字的依字典序；比較結果一定是數字（不會因 NaN 依瀏覽器而定）。 */
function seatOrder(a: string, b: string): number {
  const na = a.trim() === '' ? NaN : Number(a);
  const nb = b.trim() === '' ? NaN : Number(b);
  const ia = Number.isFinite(na),
    ib = Number.isFinite(nb);
  if (ia && ib) return na - nb;
  if (ia !== ib) return ia ? -1 : 1;
  return a.localeCompare(b, 'zh-Hant', { numeric: true });
}
/** 被評者排序：班級 → 座號 → 姓名（#294、#305：混班時不再兩班交錯）。 */
export function personOrder(a: PersonRef, b: PersonRef): number {
  return classKey(classText(a)).localeCompare(classKey(classText(b)), 'zh-Hant', { numeric: true }) || seatOrder(seatText(a), seatText(b)) || nameText(a).localeCompare(nameText(b), 'zh-Hant');
}
/** 多個班級時的總稱：三班以內列出（「101、102」），更多就寫「混班」。 */
function classesLabel(classes: string[]): string {
  const list = [...new Set(classes.filter((c) => c !== ''))].sort((a, b) => classKey(a).localeCompare(classKey(b), 'zh-Hant', { numeric: true }));
  return list.length <= 3 ? list.join('、') : '混班';
}

/** 圖表要畫的資料（這位被評者＋全班）。純資料，由 ui/chart-types 畫成 SVG。 */
export interface ChartData {
  items: { label: string; mine: number | null; cls: number | null; dist: number[]; classDist: number[] }[];
  scaleMin: number;
  scaleMax: number;
}

export function chartData(summary: FeedbackSummary, t: TargetResult, scale: { min: number; max: number }): ChartData {
  const n = Math.max(1, Math.round(scale.max) - Math.round(scale.min) + 1);
  return {
    scaleMin: scale.min,
    scaleMax: scale.max,
    items: summary.items.map((it, i) => ({
      label: it.label,
      mine: t.averageRow[i] ?? null,
      cls: summary.classItemMeans[i] ?? null,
      dist: t.items[i]?.dist ?? Array<number>(n).fill(0),
      // 全班：所有被評者各分數的人數合計
      classDist: Array.from({ length: n }, (_, k) => summary.targets.reduce((a, x) => a + (x.items[i]?.dist[k] ?? 0), 0)),
    })),
  };
}

export interface PersonalOutput {
  key: string;
  /** 圖表資料；輸出頁依範本圖表區塊的設定畫成圖。 */
  chart: ChartData;
  fileName: string;
  input: PersonalFeedbackInput;
  /** 這份將放進去的留言（預覽給老師看）。 */
  comments: string[];
  /** 與 comments 一一對應的審稿鍵（預覽內「留著／隱藏／改寫」用）。 */
  commentKeys: string[];
  /** 範本編輯器「個別學生版本」的鍵（與編輯器同一個組法，對得到名單時以名單為準，#268）。 */
  overrideKey: string;
}

/** 設定頁的預設檔名規則：與原本的「座號 姓名」相同（座號補成兩位）。 */
export const DEFAULT_FILENAME_RULE = '{座號} {姓名}';

/** 檔名規則認得的變數（介面換語言也不翻）。 */
export const FILENAME_VARS = ['班級', '座號', '姓名', '事項'] as const;

/**
 * 依設定頁「檔名規則」組出個人回饋單檔名（#273）。座號補成兩位；空的變數留下的多餘分隔符號會去掉；
 * 檔名不能用的字元換成「_」；組不出東西時退回姓名。
 */
export function personalFileName(rule: string | undefined, v: { 班級: string; 座號: string; 姓名: string; 事項: string }): string {
  const seat = v.座號 === '' ? '' : v.座號.padStart(2, '0');
  const raw = fillVars(rule && rule.trim() !== '' ? rule : DEFAULT_FILENAME_RULE, { ...v, 座號: seat });
  const out = raw
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/([_\-\s])[_\-\s]+/g, '$1')
    .replace(/^[_\-\s.]+|[_\-\s.]+$/g, '');
  return out === '' ? v.姓名 || '回饋單' : out;
}

/** 每位被評對象一份個人回饋單的輸入。 */
export function personalInputs(
  s: Session,
  summary: FeedbackSummary,
  review: Review,
  audience: Audience,
  raters: PersonRef[],
  opts: { fileNameRule?: string } = {},
): PersonalOutput[] {
  const map: PseudonymMap = pseudonymize(allPeople(s, summary, raters));
  const sorted = [...summary.targets].sort((a, b) => personOrder(a.person, b.person));
  const mixed = new Set(summary.targets.map((t) => classText(t.person))).size > 1;
  const itemLabels = summary.items.map((i) => i.label);
  const totals = summary.targets.map((t) => t.total).filter((x): x is number => x !== null);
  const classMedian = median(totals);
  const mu = totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : null;
  const classSd = mu === null ? null : Math.sqrt(totals.reduce((a, b) => a + (b - mu) ** 2, 0) / totals.length);
  const gaps = new Map(selfVsOthers(summary).map((g) => [g.key, g]));
  return sorted.map((t) => {
    const reviewed = reviewedTarget(t, review, audience);
    const view = buildView(reviewed, summary, audience, { map });
    const items = (view.items ?? []).map((it, i) => ({ label: itemLabels[i] ?? it.label, mine: it.mean, classMean: it.classMean }));
    const comments = view.comments;
    const seat = seatText(t.person);
    const input: PersonalFeedbackInput = {
      className: classText(t.person),
      topic: displayTopic(s),
      student: { seat, name: nameText(t.person) },
      scaleMax: s.scale.max,
      items,
      average: { mine: view.total, classMean: view.classMean },
      praise: comments,
      praiseTitle: '同學的留言',
      advice: [],
      teacherComment: review.teacher[t.key] ? fillName(review.teacher[t.key]!, nameText(t.person)) : undefined,
      // 自評留言只放教師版（Issue #261）
      ...(audience === 'teacher' && t.selfComment ? { selfComment: t.selfComment } : {}),
      stats: { rank: t.rank, count: t.raters, median: classMedian, sd: classSd },
      // 家長版精簡：不含各題（core/anonymize 的定義），自評對照也不帶（#293）
      selfCompare: (audience === 'parent' ? [] : (gaps.get(t.key)?.items ?? []))
        .filter((g) => g.self !== null && g.others !== null)
        .map((g) => ({ item: summary.items.find((i) => i.id === g.itemId)?.label ?? g.itemId, others: g.others as number, self: g.self as number })),
    };
    // 混班時檔名前面加班級，兩班同座號同名也分得出來（#305）；檔名規則自己有 {班級} 時不重複加
    const rule = opts.fileNameRule && opts.fileNameRule.trim() !== '' ? opts.fileNameRule : DEFAULT_FILENAME_RULE;
    const clsPrefix = mixed && classText(t.person) && !rule.includes('{班級}') ? `${classText(t.person)}-` : '';
    const commentKeys = reviewed.comments.slice(0, comments.length).map((c) => feedbackKey(c.recordId));
    const overrideKey = overrideKeyFor(t.person, s.rosterRows ?? []);
    return { key: t.key, chart: chartData(summary, t, s.scale), fileName: clsPrefix + personalFileName(opts.fileNameRule, { 班級: classText(t.person), 座號: seat, 姓名: nameText(t.person), 事項: displayTopic(s) }), input, comments, commentKeys, overrideKey };
  });
}

export function batchItems(list: { fileName: string; doc: DocModel }[]): BatchItem[] {
  return list.map((x) => ({ name: x.fileName, doc: x.doc }));
}

/** 班級總表（教師用）。 */
export function classSummaryInput(s: Session, summary: FeedbackSummary): ClassSummaryInput {
  const sorted = [...summary.targets].sort((a, b) => personOrder(a.person, b.person));
  return {
    className: classesLabel(sorted.map((t) => classText(t.person))),
    topic: displayTopic(s),
    items: summary.items.map((i) => i.label),
    students: sorted.map((t) => ({ class: classText(t.person), seat: seatText(t.person), name: nameText(t.person), values: t.averageRow, mean: t.total, raters: t.raters, lowSample: isLowSample(t.raters) })),
    classMeans: summary.classItemMeans,
    classOverall: summary.classMean.value,
    scaleMax: s.scale.max,
  };
}

/* ───────── 意見調查與票選：xlsx 表與簡單報告 ───────── */

const pct = (x: number): string => `${Math.round(x * 100)}%`;
/** 反向題的標註（Issue #365）：統計與輸出都已換算。 */
const REVERSED_NOTE = '已反向計分';
const REVERSED_HOW = '反向題：分數已換成「量表最小值＋最大值－原分數」再統計';
/** 複選題的比例說明：以作答人數為基準，一人可選多項，所以加總會超過 100%（驗收 #134）。 */
const MULTI_NOTE = '複選題：比例是「選這一項的人數 ÷ 作答人數」，一人可選多項，所以加總可能超過 100%。';

/** 匯出用的量表標籤（#239）：老師有自訂才帶，沒自訂維持只顯示分數（舊資料不變）。 */
const customLabel = (labels: readonly ScaleLabel[] | null | undefined, v: number): string => labels?.find((l) => l.value === v)?.label.trim() ?? '';
const scoreWithLabel = (labels: readonly ScaleLabel[] | null | undefined, v: number): string => {
  const l = customLabel(labels, v);
  return l ? `${v} ${l}` : String(v);
};

export function opinionSheets(qs: Question[], review: Review, scaleMin: number, labels: readonly ScaleLabel[] | null = null): XSheet[] {
  const withLabels = !!labels?.some((l) => l.label.trim() !== '');
  const summary: XSheet = { name: '統計摘要', rows: [[{ v: '題目', s: 'header' }, { v: '類型', s: 'header' }, { v: '結果', s: 'header' }]], colWidths: [40, 12, 60], printTitleRows: [1, 1] };
  const detail: XSheet = {
    name: '選項與分布',
    rows: [[{ v: '題目', s: 'header' }, { v: '選項或分數', s: 'header' }, { v: '人數', s: 'header' }, { v: '比例', s: 'header' }, ...(withLabels ? [{ v: '量表標籤', s: 'header' as const }] : [])]],
    colWidths: [40, 24, 10, 10, ...(withLabels ? [16] : [])],
    printTitleRows: [1, 1],
  };
  // 比例存數字並套百分比格式，老師可再加總或畫圖（#304）
  const share = (x: number | null): XCell => ({ v: x, s: 'pct' });
  const open: XSheet = { name: '開放意見', rows: [[{ v: '題目', s: 'header' }, { v: '意見', s: 'header' }]], colWidths: [40, 80], printTitleRows: [1, 1] };
  for (const q of qs) {
    if (q.kind === 'score') {
      const st = q.stat;
      summary.rows.push([q.col.label, q.reversed ? `評分（${REVERSED_NOTE}）` : '評分', st.n === 0 ? '沒有有效分數' : `平均 ${fixed1(st.mean!)}，中位數 ${st.median}，共 ${st.n} 人${q.reversed ? `（${REVERSED_HOW}）` : ''}`]);
      st.distribution.forEach((n, i) => detail.rows.push([q.col.label, scaleMin + i, n, share(st.n ? n / st.n : null), ...(withLabels ? [customLabel(labels, scaleMin + i)] : [])]));
    } else if (q.kind === 'choice') {
      summary.rows.push([q.col.label, q.multi ? '複選題' : '單選題', `${q.stat.answered} 人作答${q.multi ? `。${MULTI_NOTE}` : ''}`]);
      for (const c of q.stat.counts) detail.rows.push([q.col.label, c.option, c.count, share(c.share)]);
    } else {
      const texts = q.stat.answers
        .map((a) => finalText(review, openKey(q.col.index, a.row), a.text, 'teacher'))
        .filter((t): t is string => t !== null);
      summary.rows.push([q.col.label, '開放意見', `${texts.length} 則（隱藏的不列）`]);
      for (const t of texts) open.rows.push([q.col.label, t]);
    }
  }
  return [summary, detail, open].filter((sh) => sh.rows.length > 1);
}

/** 輸出只列有票或當選的候選人，0 票者收成一行註明人數（#216，保守做法：檔內有註明，不是悄悄略過）。 */
export function listedVoteRows(p: VoteResult['positions'][number]): { rows: typeof p.tally.rows; omitted: number } {
  const elected = new Set(p.election.elected);
  const rows = p.tally.rows.filter((r) => r.votes > 0 || elected.has(r.name));
  return { rows, omitted: p.tally.rows.length - rows.length };
}
const omittedNote = (n: number): string => `其餘 ${n} 位 0 票，未列出`;

export function voteSheets(v: VoteResult): XSheet[] {
  const sheets: XSheet[] = [];
  const sum: XSheet = { name: '當選結果', rows: [[{ v: '職位', s: 'header' }, { v: '當選', s: 'header' }, { v: '抽籤', s: 'header' }]], colWidths: [24, 40, 50], printTitleRows: [1, 1] };
  for (const p of v.positions) {
    const draw = p.election.draw ? `同票抽籤，抽籤編號「${displaySeed(p.election.draw.seed)}」，順序：${p.election.draw.order.join('、')}` : '';
    sum.rows.push([p.col.label, p.election.elected.join('、') || '（無人）', draw]);
  }
  sheets.push(sum);
  const det: XSheet = { name: '得票數', rows: [[{ v: '職位', s: 'header' }, { v: '名次', s: 'header' }, { v: '姓名', s: 'header' }, { v: '票數', s: 'header' }]], colWidths: [24, 8, 20, 8], printTitleRows: [1, 1] };
  for (const p of v.positions) {
    const { rows, omitted } = listedVoteRows(p);
    for (const r of rows) det.rows.push([p.col.label, r.rank, r.name, r.votes]);
    if (omitted > 0) det.rows.push([p.col.label, '', omittedNote(omitted), '']);
  }
  sheets.push(det);
  return sheets;
}

/** 意見調查與票選的簡單報告（Word、PDF 用）。 */
export function reportDoc(title: string, sections: { heading: string; lines?: string[]; table?: { header: string[]; rows: string[][] } }[]): DocModel {
  const W = 481.88;
  const blocks: DocModel['blocks'] = [{ type: 'heading', text: title, size: 22, color: '#1f4e79', after: 10 }];
  for (const sec of sections) {
    blocks.push({ type: 'heading', text: sec.heading, size: 14, color: '#1f4e79', before: 8, after: 6 });
    if (sec.lines?.length) blocks.push({ type: 'bullets', items: sec.lines, size: 11, after: 6 });
    if (sec.table) {
      const n = sec.table.header.length;
      const first = n === 1 ? W : W - (n - 1) * 80;
      blocks.push({ type: 'table', widths: [first, ...Array<number>(n - 1).fill(80)], header: sec.table.header, rows: sec.table.rows, rowH: 22, size: 10.5, after: 8 });
    }
  }
  return { blocks, footerText: title, lineH: 18, title };
}

export function opinionReport(s: Session, qs: Question[], review: Review): DocModel {
  return reportDoc(
    `${displayTopic(s)} 統計報告`,
    qs.map((q) => {
      if (q.kind === 'score') {
        const st = q.stat;
        // 分數分布（與 Excel「選項與分布」一致，#308）；有自訂量表標籤就帶標籤（#239）
        const dist = st.distribution.map((n, i) => [scoreWithLabel(s.scaleLabels, s.scale.min + i), String(n), st.n ? pct(n / st.n) : '—']);
        return {
          heading: q.reversed ? `${q.col.label}（${REVERSED_NOTE}）` : q.col.label,
          lines: [
            st.n === 0 ? '沒有有效分數。' : `平均 ${fixed1(st.mean!)}（${s.scale.min}～${s.scale.max} 分），中位數 ${st.median}，共 ${st.n} 人。`,
            ...(q.reversed ? [`${REVERSED_HOW}。`] : []),
          ],
          ...(st.n > 0 && dist.length ? { table: { header: ['分數', '人數', '比例'], rows: dist } } : {}),
        };
      }
      if (q.kind === 'choice') {
        return { heading: q.col.label, ...(q.multi ? { lines: [MULTI_NOTE] } : {}), table: { header: ['選項', '人數', '比例'], rows: q.stat.counts.map((c) => [c.option, String(c.count), pct(c.share)]) } };
      }
      const texts = q.stat.answers
        .map((a) => finalText(review, openKey(q.col.index, a.row), a.text, 'teacher'))
        .filter((t): t is string => t !== null);
      return { heading: q.col.label, lines: texts.length ? texts : ['沒有意見。'] };
    }),
  );
}

export function voteReport(s: Session, v: VoteResult): DocModel {
  return reportDoc(
    `${displayTopic(s)} 票選結果`,
    v.positions.map((p) => {
      const { rows, omitted } = listedVoteRows(p);
      return {
        heading: `${p.col.label}（名額 ${p.seats}）`,
        lines: [`當選：${p.election.elected.join('、') || '（無人）'}`, ...(p.election.draw ? [`同票抽籤，抽籤編號「${displaySeed(p.election.draw.seed)}」。`] : []), ...(omitted > 0 ? [`${omittedNote(omitted)}。`] : [])],
        table: { header: ['姓名', '票數'], rows: rows.map((r) => [r.name, String(r.votes)]) },
      };
    }),
  );
}

/** 抽籤編號對外顯示：去掉內部為了各職位獨立抽籤而加的「|欄位序號」後綴（Issue #150）。 */
export function displaySeed(seed: string): string {
  return seed.replace(/\|\d+$/, '');
}
