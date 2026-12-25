// 輸出接線：把統計結果＋審稿結果轉成 src/export 範本的輸入（一般資料結構）。純函式，不載入任何輸出器。
import { fixed1 } from '../core/text';
import {
  type FeedbackSummary,
  type PersonRef,
  type PseudonymMap,
  type TargetResult,
  buildView,
  countedBallots,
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
import { type PositionResult, type Question, type VoteResult, isElection } from './analysis';
import { finalText, type Review } from './review';
import type { Session } from './store';
import { fillName } from './phrases';
import { cleanTopic } from '../export/model';
import { overrideKeyFor } from './student-key';
import { fillVars } from '../export/model';
import { opinionReportDoc, voteBulletinDoc, type OpinionSection } from '../export/report';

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
export function classSummaryInput(s: Session, summary: FeedbackSummary, notes?: { review: Review; raters: PersonRef[] }, date = new Date()): ClassSummaryInput {
  const sorted = [...summary.targets].sort((a, b) => personOrder(a.person, b.person));
  return {
    responses: responseCount(s),
    date: reportDate(date),
    // 和教師版個人回饋單放的是同一批留言（審稿後，隱藏的不列）
    comments: notes
      ? personalInputs(s, summary, notes.review, 'teacher', notes.raters).flatMap((p) =>
          p.comments.map((text) => ({ class: p.input.className, seat: p.input.student.seat, name: p.input.student.name, text })),
        )
      : [],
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

const responseCount = (s: Session): number => s.table.rows.length - new Set(s.excluded).size;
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

/** Excel 第 2 列的說明（5.45 C）。 */
export const reportSheetSub = (s: Session, qs: Question[] | null, date = new Date()): string =>
  (qs ? [`${responseCount(s)} 筆回覆`, `${qs.length} 題`] : [`${responseCount(s)} 張票`]).concat(`產生日期 ${reportDate(date)}`).join(' · ');

export function opinionSheets(qs: Question[], review: Review, scaleMin: number, labels: readonly ScaleLabel[] | null = null): XSheet[] {
  const withLabels = !!labels?.some((l) => l.label.trim() !== '');
  const summary: XSheet = { name: '統計摘要', rows: [[{ v: '題目', s: 'header' }, { v: '類型', s: 'header' }, { v: '結果', s: 'header' }]], colWidths: [40, 12, 60], printTitleRows: [1, 1] };
  const detail: XSheet = {
    name: '選項與分布',
    rows: [[{ v: '題目', s: 'header' }, { v: '選項或分數', s: 'header' }, { v: '人數', s: 'header' }, { v: '比例', s: 'header' }, ...(withLabels ? [{ v: '量表標籤', s: 'header' as const }] : [])]],
    colWidths: [40, 24, 10, 10, ...(withLabels ? [16] : [])],
    dataBars: [{ col: 3, min: 0, max: 1 }],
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
const omittedNote = (p: PositionResult, n: number): string => `其餘 ${n} ${isElection(p) ? '位' : '項'} 0 票，未列出`;
/** 「當選」或「最多票」（5.48）；一張表裡兩種題目都有時表頭兩個都寫。 */
const wonWord = (p: PositionResult): string => (isElection(p) ? '當選' : '最多票');
const nobody = (p: PositionResult): string => (isElection(p) ? '（無人）' : '（無）');

export function voteSheets(v: VoteResult): XSheet[] {
  const sheets: XSheet[] = [];
  const sum: XSheet = { name: '當選結果', rows: [[{ v: '職位', s: 'header' }, { v: [...new Set(v.positions.map(wonWord))].join('／') || '當選', s: 'header' }, { v: '抽籤', s: 'header' }]], colWidths: [24, 40, 50], printTitleRows: [1, 1] };
  for (const p of v.positions) {
    const draw = p.election.draw ? `同票抽籤，抽籤編號「${displaySeed(p.election.draw.seed)}」，順序：${p.election.draw.order.join('、')}` : '';
    sum.rows.push([p.col.label, p.election.elected.join('、') || nobody(p), draw]);
  }
  sheets.push(sum);
  const det: XSheet = { name: '得票數', rows: [[{ v: '職位', s: 'header' }, { v: '名次', s: 'header' }, { v: v.positions.every(isElection) ? '姓名' : '候選人', s: 'header' }, { v: '票數', s: 'header' }]], colWidths: [24, 8, 20, 8], freezeCols: 3, printTitleRows: [1, 1] };
  for (const p of v.positions) {
    const { rows, omitted } = listedVoteRows(p);
    for (const r of rows) det.rows.push([p.col.label, r.rank, r.name, r.votes]);
    if (omitted > 0) det.rows.push([p.col.label, '', omittedNote(p, omitted), '']);
  }
  sheets.push(det);
  return sheets;
}

const OPEN_NOTE = '完全相同的句子合併計次；完整原文在 Excel 的「開放意見」工作表。';

/** 產生日期（使用者電腦的當地日期）。 */
export const reportDate = (d = new Date()): string => `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;

/** 完全相同（去頭尾空白）的句子合併計次，依次數排序（次數相同照出現順序）。 */
function mergeSame(texts: string[]): { text: string; count: number }[] {
  const m = new Map<string, number>();
  for (const t of texts.map((x) => x.trim()).filter((x) => x !== '')) m.set(t, (m.get(t) ?? 0) + 1);
  return [...m].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count);
}

/** 並列最多的選項全部回傳；都是 0 人回傳空陣列。 */
function topCounts<T extends { count: number }>(counts: readonly T[]): T[] {
  const max = Math.max(0, ...counts.map((c) => c.count));
  return max === 0 ? [] : counts.filter((c) => c.count === max);
}

/** 量表題的最高／最低兩級；不到 4 級回傳 null。 */
function topBottom(distribution: number[], n: number): { top: number; bottom: number; topCount: number } | null {
  if (distribution.length < 4 || n === 0) return null;
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const topCount = sum(distribution.slice(-2));
  return { topCount, top: topCount / n, bottom: sum(distribution.slice(0, 2)) / n };
}

/** 意見調查報告（教師版，5.45 A）。重點發現是固定句型填統計值，不生成評語。 */
export function opinionReport(s: Session, qs: Question[], review: Review, opts: { school?: string; date?: Date } = {}): DocModel {
  const responses = responseCount(s);
  const answered = new Set<number>();
  let comments = 0;
  const findings: string[] = [];
  const sections: OpinionSection[] = qs.map((q): OpinionSection => {
    if (q.kind === 'score') {
      const st = q.stat;
      const tb = topBottom(st.distribution, st.n);
      // 反向題的數字是換算後的，不標會讀成和學生實際回答相反
      if (st.n > 0) findings.push(`${q.col.label}${q.reversed ? `（${REVERSED_NOTE}）` : ''}平均 ${fixed1(st.mean!)}${tb ? `，${pct(tb.top)} 給最高兩級，${pct(tb.bottom)} 給最低兩級` : ''}。`);
      return {
        kind: 'score',
        heading: q.reversed ? `${q.col.label}（${REVERSED_NOTE}）` : q.col.label,
        notes: [st.n === 0 ? '沒有有效分數。' : `平均 ${fixed1(st.mean!)}（${s.scale.min}～${s.scale.max} 分），中位數 ${st.median}，共 ${st.n} 人。`, ...(q.reversed ? [`${REVERSED_HOW}。`] : [])],
        // 分數分布（與 Excel「選項與分布」一致，#308）；有自訂量表標籤就帶標籤（#239）
        levels: st.n === 0 ? [] : st.distribution.map((n, i) => ({ score: s.scale.min + i, label: scoreWithLabel(s.scaleLabels, s.scale.min + i), count: n })),
      };
    }
    if (q.kind === 'choice') {
      const top = topCounts(q.stat.counts);
      const names = top.map((c) => `「${c.option}」`).join('、');
      if (top.length) findings.push(q.multi ? `${q.col.label}以${names}最多（${pct(top[0]!.share)}）。` : `${q.col.label}最多人選${names}（${pct(top[0]!.share)}）。`);
      return {
        kind: 'choice',
        heading: q.col.label,
        notes: [q.multi ? `複選，比例以作答 ${q.stat.answered} 人為基準，加總可能超過 100%` : '單選'],
        rows: q.stat.counts.map((c) => ({ label: c.option, count: c.count, share: c.share, top: top.includes(c) })),
      };
    }
    for (const a of q.stat.answers) answered.add(a.row);
    const texts = q.stat.answers.map((a) => finalText(review, openKey(q.col.index, a.row), a.text, 'teacher')).filter((t): t is string => t !== null && t.trim() !== '');
    comments += texts.length;
    return { kind: 'open', heading: `${q.col.label}（${texts.length} 則）`, notes: [texts.length ? OPEN_NOTE : '沒有意見。'], items: mergeSame(texts) };
  });

  // 摘要數字卡最多 4 張，有什麼放什麼
  const cards: Parameters<typeof opinionReportDoc>[0]['cards'] = [];
  const score = qs.find((q) => q.kind === 'score' && q.stat.n > 0);
  if (score?.kind === 'score') {
    const st = score.stat;
    const mark = score.reversed ? `，${REVERSED_NOTE}` : '';
    cards.push({ label: `${score.col.label}（${s.scale.min}～${s.scale.max}${mark}）`, value: fixed1(st.mean!), note: `中位數 ${st.median} · ${st.n} 人作答`, main: true });
    const tb = topBottom(st.distribution, st.n);
    if (tb) cards.push({ label: `給 ${s.scale.max - 1}–${s.scale.max} 分${score.reversed ? `（${REVERSED_NOTE}）` : ''}`, value: pct(tb.top), note: `${tb.topCount} 人` });
  }
  const single = qs.find((q) => q.kind === 'choice' && !q.multi && q.stat.answered > 0);
  if (single?.kind === 'choice') {
    const top = topCounts(single.stat.counts);
    if (top.length) cards.push({ label: single.col.label, value: top.map((c) => c.option).join('、'), note: `${top[0]!.count} 人 · ${pct(top[0]!.share)}` });
  }
  if (qs.some((q) => q.kind === 'comment')) cards.push({ label: '開放留言', value: `${comments} 則`, note: `${responses - answered.size} 人沒填` });

  const topic = displayTopic(s);
  const classes = classesLabel(rosterStudents(s).map((st) => cellText(st.class)));
  return opinionReportDoc({
    school: opts.school,
    runLeft: [classes, topic].filter(Boolean).join(' · '),
    topic,
    sub: `${responses} 份回覆 · ${qs.length} 題 · 產生日期 ${reportDate(opts.date)}`,
    cards,
    findings: findings.slice(0, 3),
    sections,
  });
}

/** 票數檢查的一行：可疑票、同票與抽籤的實際狀況。 */
function voteCheckLine(v: VoteResult, suspicious: number): string {
  const parts = [suspicious ? `有 ${suspicious} 張可疑票已依老師的決定處理。` : '依目前設定的規則，沒有需要確認的票。'];
  const ties: string[] = [];
  for (const p of v.positions) {
    const e = p.election;
    if (e.draw) ties.push(`${p.col.label}同票抽籤，抽籤編號「${displaySeed(e.draw.seed)}」，順序：${e.draw.order.join('、')}。`);
    else if (e.pendingManual) ties.push(`${p.col.label}同票尚待老師指定。`);
    else if (e.tied.length) ties.push(`${p.col.label}同票由老師指定。`);
  }
  parts.push(...(ties.length ? ties : ['無同票，未抽籤。']));
  return `票數檢查：${parts.join('')}`;
}

/** 票選公告版（5.45 B）。防弊項目未決定時由輸出頁停用下載（#175）。 */
export function voteReport(s: Session, v: VoteResult, opts: { school?: string; date?: Date } = {}): DocModel {
  const included = v.inclusion.decisions.filter((d) => d.included).length;
  const excluded = v.inclusion.decisions.length - included;
  const suspicious = new Set(v.issues.flatMap((i) => i.ballotIds)).size;
  const winners: { label: string; name: string; note: string }[] = [];
  const positions = v.positions.map((p) => {
    const elected = p.election.elected;
    const total = countedBallots(p.tally);
    const share = (n: number) => (total ? n / total : 0);
    const votesOf = (name: string) => p.tally.rows.find((r) => r.name === name)?.votes ?? 0;
    for (const name of elected) winners.push({ label: `${p.col.label} ${wonWord(p)}`, name, note: `${votesOf(name)} 票 · ${pct(share(votesOf(name)))}` });
    if (p.election.pendingManual) winners.push({ label: p.col.label, name: '待指定', note: '同票，尚待老師指定' });
    else if (!elected.length) winners.push({ label: p.col.label, name: nobody(p), note: isElection(p) ? '沒有人得票' : '沒有得票' });
    const { rows, omitted } = listedVoteRows(p);
    const isElected = new Set(elected);
    const ordered = [...elected.flatMap((n) => rows.filter((r) => r.name === n)), ...rows.filter((r) => !isElected.has(r.name))];
    const counts = [`計入 ${total} 票`, `未投 ${p.tally.abstain - p.multiPick}`];
    if (p.tally.invalid) counts.push(p.mode === 'list' ? `不在清單上 ${p.tally.invalid}（${p.tally.offList.map((x) => `「${x.name}」${x.votes}`).join('、')}）` : `名單外 ${p.tally.invalid}`);
    if (p.multiPick) counts.push(`填${isElection(p) ? '多人' : '多項'}視為無效 ${p.multiPick}`);
    if (p.election.draw) counts.push(`抽籤編號「${displaySeed(p.election.draw.seed)}」`);
    return {
      heading: `${p.col.label}（名額 ${p.seats}）`,
      wonWord: wonWord(p),
      nameHead: isElection(p) ? '姓名' : '候選人',
      rows: ordered.map((r) => ({ name: r.name, votes: r.votes, share: share(r.votes), elected: isElected.has(r.name) })),
      ...(omitted > 0 ? { omitted: `${omittedNote(p, omitted)}。` } : {}),
      detail: { summary: counts.join(' · '), rows: p.tally.rows.map((r) => ({ rank: r.rank, name: r.name, votes: r.votes, elected: isElected.has(r.name) })) },
    };
  });
  const topic = displayTopic(s);
  const classes = classesLabel(rosterStudents(s).map((st) => cellText(st.class)));
  return voteBulletinDoc({
    school: opts.school,
    runLeft: [classes, topic].filter(Boolean).join(' · '),
    topic,
    sub: `共 ${included} 張票 · 產生日期 ${reportDate(opts.date)}`,
    winners,
    positions,
    check: voteCheckLine(v, suspicious),
    audit: [`回覆 ${v.inclusion.decisions.length} 張，排除 ${excluded} 張，手動調整 ${v.inclusion.manualCount} 張。`],
  });
}

/** 抽籤編號對外顯示：去掉內部為了各職位獨立抽籤而加的「|欄位序號」後綴（Issue #150）。 */
export function displaySeed(seed: string): string {
  return seed.replace(/\|\d+$/, '');
}
