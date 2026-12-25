// 意見調查報告與票選公告版的版面（5.45 A、B）。只負責呈現，數字由呼叫端算好。
import { A4_PORTRAIT, contentWidth, PLAIN, RUN, scaleColor, type Block, type DocModel, type KpisBlock, type PageSetup } from './model';

/** 暖色紙、約 15 mm 邊界，與 5.42 個人回饋單相同。 */
export const WARM_PAGE: PageSetup = { ...A4_PORTRAIT, mx: 42, mt: 72, mb: 56.7 };
export const WARM_BG = '#fffdf9';
const ACCENT = '#a84f00';
const BAR_REST = '#7f9be3';

export const reportFooter = (school: string | undefined): string => [school, '問卷回饋小幫手'].filter(Boolean).join(' · ');

export const kicker = (text: string): Block => ({ type: 'text', text, size: 9.5, color: ACCENT });
export const title = (text: string): Block => ({ type: 'heading', text, size: 22, color: PLAIN.ink });
export const note = (text: string, after = 6): Block => ({ type: 'text', text, size: 10, color: RUN.color, after, keepNext: true });
export const section = (text: string): Block => ({ type: 'heading', text, size: 14, color: PLAIN.ink, before: 8, after: 6 });

export type OpinionSection =
  | { kind: 'score'; heading: string; notes: string[]; levels: { score: number; label: string; count: number }[] }
  | { kind: 'choice'; heading: string; notes: string[]; rows: { label: string; count: number; share: number; top: boolean }[] }
  | { kind: 'open'; heading: string; notes: string[]; items: { text: string; count: number }[] };

export interface OpinionReportInput {
  school?: string;
  /** 頁首左側「班級 · 事項」。 */
  runLeft: string;
  topic: string;
  /** 「N 份回覆 · M 題 · 產生日期」。 */
  sub: string;
  cards: KpisBlock['cards'];
  findings: string[];
  sections: OpinionSection[];
}

/** 轉置表最多放到這麼多級，更多改直式（一級一列）。 */
const WIDE_TABLE_MAX = 15;

function sectionBlocks(sec: OpinionSection, width: number): Block[] {
  const out: Block[] = [section(sec.heading), ...sec.notes.map((t) => note(t))];
  if (sec.kind === 'open' && !sec.items.length) out[out.length - 1]!.keepNext = false;
  if (sec.kind === 'score') {
    const n = sec.levels.length;
    if (!n) return out;
    out.push({ type: 'stack', segments: sec.levels.map((l, i) => ({ label: l.label, count: l.count, color: scaleColor(i, n) })), after: 6, keepNext: true });
    if (n <= WIDE_TABLE_MAX) {
      const first = 60;
      out.push({ type: 'table', plain: true, widths: [first, ...sec.levels.map(() => (width - first) / n)], header: ['分數', ...sec.levels.map((l) => String(l.score))], rows: [['人數', ...sec.levels.map((l) => String(l.count))]], align: ['left', ...sec.levels.map(() => 'right' as const)], padX: n > 8 ? 3 : 8, rowH: 20, size: 10, after: 8 });
    } else out.push({ type: 'table', plain: true, widths: [width / 2, width / 2], header: ['分數', '人數'], rows: sec.levels.map((l) => [String(l.score), String(l.count)]), align: ['left', 'right'], rowH: 18, size: 10, after: 8 });
  } else if (sec.kind === 'choice') {
    out.push({ type: 'bars', labelW: 100, valueW: 82, color: BAR_REST, rows: sec.rows.map((r) => ({ label: r.label, text: `${r.count} 人 · ${Math.round(r.share * 100)}%`, ratio: r.share, ...(r.top ? { color: ACCENT } : {}) })), after: 8 });
  } else if (sec.items.length) out.push({ type: 'quotes', quotes: sec.items, after: 4 });
  return out;
}

export function opinionReportDoc(inp: OpinionReportInput): DocModel {
  const w = contentWidth(WARM_PAGE);
  const blocks: Block[] = [kicker('意見調查'), title(inp.topic), { ...note(inp.sub, 8), keepNext: false }];
  if (inp.cards.length) blocks.push({ type: 'kpis', cards: inp.cards, after: 8 });
  if (inp.findings.length) blocks.push(section('重點發現'), { type: 'bullets', items: inp.findings, size: 11, after: 6 });
  for (const sec of inp.sections) blocks.push(...sectionBlocks(sec, w));
  return {
    blocks,
    footerText: reportFooter(inp.school),
    lineH: 17,
    page: WARM_PAGE,
    title: `${inp.topic} 班級報告`,
    deco: { background: WARM_BG, headerText: inp.runLeft, headerRight: '班級報告 · 教師版' },
  };
}

export interface VoteBulletinInput {
  school?: string;
  runLeft: string;
  topic: string;
  /** 「共 N 張票 · 產生日期」。 */
  sub: string;
  winners: { label: string; name: string; note: string }[];
  positions: {
    /** 「班長（名額 1）」。 */
    heading: string;
    /** 「當選」；非人名的題目是「最多票」（5.48）。 */
    wonWord: string;
    /** 明細表的名稱欄：「姓名」或「候選人」。 */
    nameHead: string;
    rows: { name: string; votes: number; share: number; elected: boolean }[];
    /** 0 票者收成一行。 */
    omitted?: string;
    /** 第 2 頁：完整票數與這個職位的計票說明。 */
    detail: { summary: string; rows: { rank: number; name: string; votes: number; elected: boolean }[] };
  }[];
  /** 「票數檢查：…」一行。 */
  check: string;
  /** 第 2 頁：排除與手動調整、抽籤編號。 */
  audit: string[];
}

const LOSER = '#ddd5c8';
const WINNER_BAR = '#2554d8';

/** 票選公告版（5.45 B）：第 1 頁可直接貼公布欄，第 2 頁起是老師存查的計票明細。 */
export function voteBulletinDoc(inp: VoteBulletinInput): DocModel {
  const w = contentWidth(WARM_PAGE);
  const blocks: Block[] = [kicker('票選結果'), title(inp.topic), { ...note(inp.sub, 8), keepNext: false }];
  if (inp.winners.length) blocks.push({ type: 'winners', cards: inp.winners, after: 8 });
  for (const p of inp.positions) {
    blocks.push(section(p.heading));
    blocks.push({ type: 'bars', labelW: 120, valueW: 82, color: LOSER, rows: p.rows.map((r) => ({ label: r.name, text: `${r.votes} 票 · ${Math.round(r.share * 100)}%`, ratio: r.share, ...(r.elected ? { color: WINNER_BAR, tag: p.wonWord } : {}) })), after: 6 });
    if (p.omitted) blocks.push({ ...note(p.omitted), keepNext: false });
  }
  blocks.push({ type: 'callout', tone: 'teacher', text: inp.check, before: 6, after: 0 });
  blocks.push({ type: 'signatures', labels: ['導師簽名', '公布日期'], before: 48 });
  blocks.push({ type: 'pagebreak' }, { type: 'heading', text: '計票明細（老師存查）', size: 16, color: PLAIN.ink, after: 6 });
  for (const t of inp.audit) blocks.push({ type: 'text', text: t, size: 10, color: RUN.color });
  for (const p of inp.positions) {
    blocks.push(section(p.heading), note(p.detail.summary));
    blocks.push({ type: 'table', plain: true, widths: [60, w - 140, 80], header: ['名次', p.nameHead, '票數'], rows: p.detail.rows.map((r) => [String(r.rank), r.name, String(r.votes)]), emphasisRows: p.detail.rows.flatMap((r, i) => (r.elected ? [i] : [])), align: ['left', 'left', 'right'], rowH: 20, size: 10, after: 6 });
  }
  return {
    blocks,
    footerText: reportFooter(inp.school),
    lineH: 17,
    page: WARM_PAGE,
    title: `${inp.topic} 票選結果`,
    deco: { background: WARM_BG, headerText: inp.runLeft, headerRight: '公告版' },
  };
}
