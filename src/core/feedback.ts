import { type Cell, cellText, isBlankCell, normalizeClass, normalizeSeat, parseNumber, round1 } from './text';
import { type PersonRef } from './roster';
import { personKey } from './check';
import { mean, trimExtremes } from './mean';
import { type ScaleLabel, defaultLabelsFor, labelValue } from './scale';

export interface FeedbackItem {
  id: string;
  label: string;
  /** 權重（相對值）。未給時等重。 */
  weight?: number;
  /** 反向題：分數換成 min+max−分數 再統計（量表標籤見 scale.ts）。 */
  reversed?: boolean;
}

export interface FeedbackScale {
  min: number;
  max: number;
}

/** 評分人數少於此值的被評者，名次與平均僅供參考（Issue #215：只標示，不改排名規則）。 */
export const LOW_RATERS = 3;
export const isLowSample = (raters: number): boolean => raters < LOW_RATERS;

/** 量表預設 0～10（樣本結構）。 */
export const DEFAULT_SCALE: FeedbackScale = { min: 0, max: 10 };

/** 一份回饋：填寫者評被評對象（雙欄結構）。 */
export interface FeedbackRecord {
  id: number;
  rater: PersonRef;
  target: PersonRef;
  scores: Record<string, Cell>;
  comment?: Cell;
}

/** 名次表與回饋單顯示的姓名：同一人有「王小明」「王(全形空白)小明」兩種寫法時不挑原文，含中文的姓名一律去掉中間空白。 */
function tidyName(p: PersonRef): PersonRef {
  if (typeof p.name !== 'string' || !/[\u3400-\u9fff]/.test(p.name)) return p;
  return { ...p, name: p.name.replace(/[\s]+/g, '') };
}

/**
 * 填寫者與被評者是不是同一人（自評）：比對鍵相同即是。
 * 只有一邊有班級時（例如表單有「填寫者班級」、沒有被評者班級欄），改成不看班級比對（Issue #242）；
 * 兩邊都填了座號而座號不同時不算同一人（同名不同人）。
 */
export function isSamePerson(rater: PersonRef, target: PersonRef, keyOf: (p: PersonRef) => string | null = personKey): boolean {
  const rk = keyOf(rater);
  if (rk === null) return false;
  if (rk === keyOf(target)) return true;
  const rc = normalizeClass(rater.class);
  const tc = normalizeClass(target.class);
  if ((rc === '') === (tc === '')) return false;
  const rs = normalizeSeat(rater.seat);
  const ts = normalizeSeat(target.seat);
  if (rs !== null && ts !== null && rs !== ts) return false;
  const bare = (p: PersonRef): string | null => keyOf({ ...p, class: '' });
  const a = bare(rater);
  return a !== null && a === bare(target);
}

/** 權重預設等重（R-014）：回傳每項的內部權重，和為 1，除不盡時內部保留完整精度。 */
export function equalWeights(n: number): number[] {
  return n <= 0 ? [] : Array<number>(n).fill(1 / n);
}

/** 內部權重：全部項目都沒設權重 → 等重；有設定時依比例正規化到和為 1。 */
export function effectiveWeights(items: readonly FeedbackItem[]): number[] {
  const set = items.map((i) => (i.weight !== undefined && i.weight >= 0 && Number.isFinite(i.weight) ? i.weight : null));
  if (set.every((w) => w === null)) return equalWeights(items.length);
  const filled = set.map((w) => w ?? 0);
  const sum = filled.reduce((s, w) => s + w, 0);
  return sum === 0 ? equalWeights(items.length) : filled.map((w) => w / sum);
}

/** 權重欄顯示：每項到小數一位的百分比；合計顯示 100%（除不盡時不補差，內部仍等重）。 */
export function formatWeights(weights: readonly number[]): { each: string[]; total: string } {
  return { each: weights.map((w) => `${round1(w * 100)}%`), total: weights.length === 0 ? '0%' : '100%' };
}

/** 手動輸入百分比權重時的檢查：合計不是 100 要指出差多少（正數＝還差、負數＝超出）。 */
export function weightShortfall(percents: readonly number[]): number {
  return round1(100 - percents.reduce((s, p) => s + p, 0));
}

export interface ItemStat {
  itemId: string;
  /** 他評分數的平均；沒有有效分數為 null。 */
  mean: number | null;
  /** 有效分數筆數（去極端值前）。 */
  n: number;
  /** 有套用去極端值（各去掉最高、最低 trim 個）；筆數不足時不去除，為 false。 */
  trimmed: boolean;
  /** 他評分數的人數分布：索引 0 ＝ 量表最低分，依序到最高分（整數分格；去極端值前、反向題換算後）。圖表的分布與堆疊用。 */
  dist: number[];
}

export interface TargetResult {
  key: string;
  person: PersonRef;
  /** 他評的筆數（不含自評）。 */
  raters: number;
  items: ItemStat[];
  /** 加權總分（只含有平均的項目，權重在這些項目間重新正規化）；沒有任何項目為 null。 */
  total: number | null;
  /** 自評（填寫者＝被評者）的各項分數，供「自評對他評」使用，不計入他評平均。 */
  selfScores: Record<string, number | null> | null;
  comments: { recordId: number; text: string }[];
  /** 自評的留言（只給老師看；沒有自評或沒寫留言時為 null，Issue #261）。 */
  selfComment: string | null;
  /** 平均列：各題平均到小數一位（個人回饋單最後一列）。 */
  averageRow: (number | null)[];
  rank: number | null;
}

export interface ScoreProblem {
  recordId: number;
  itemId: string;
  kind: 'notNumber' | 'outOfRange';
}

export interface FeedbackSummary {
  items: FeedbackItem[];
  weights: number[];
  targets: TargetResult[];
  problems: ScoreProblem[];
  /** 班均：各組加權總分的平均，包含自己這組（R-016）。 */
  classMean: { value: number | null; included: number; total: number | null; label: string };
  /** 班級各題平均（以各組該題平均再平均）。 */
  classItemMeans: (number | null)[];
  /** 資料不齊（已計入組數少於總組數）→ 排名可能改變。 */
  rankMayChange: boolean;
}

/**
 * 報告回饋彙整：以被評對象為單位。
 * - 自評（填寫者與被評者同一人）不計入他評平均，另存 selfScores
 * - 作答是標籤文字時依 labels 換成分數（沒給時 1～5 分認得常用標籤組，Issue #258）
 * - 無效分數（非數字、超出量表）不計入並列入 problems
 * - 權重預設等重；總分只在有分數的項目間正規化
 * - 反向題（item.reversed）在驗證範圍後換算；自評也同樣換算
 * - trim：每題各去掉最高、最低 trim 個後再平均（去極端值）；該題有效筆數 ≤ 2×trim 時不去除
 * - keyOf：被評者／填寫者的比對鍵，預設「班級＋姓名」；名單裡同班同名的人要帶座號才分得開（Issue #121）
 * - totalGroups：全班應有幾組（例如名單裡要報告的人數）；未提供時班均只寫「已計入」
 */
export function summarizeFeedback(
  records: readonly FeedbackRecord[],
  items: readonly FeedbackItem[],
  opts: { scale?: FeedbackScale; totalGroups?: number; trim?: number; keyOf?: (p: PersonRef) => string | null; labels?: readonly ScaleLabel[] | null } = {},
): FeedbackSummary {
  const scale = opts.scale ?? DEFAULT_SCALE;
  // 用文字標籤作答（「非常同意」）時換成分數（Issue #258）；沒給標籤時 1～5 分認得常用標籤組
  const labels = opts.labels ?? defaultLabelsFor(scale);
  const weights = effectiveWeights(items);
  const trim = Math.max(0, Math.floor(opts.trim ?? 0));
  const problems: ScoreProblem[] = [];
  type Acc = { person: PersonRef; vals: number[][]; raterCount: number; self: Record<string, number | null> | null; selfComment: string | null; comments: { recordId: number; text: string }[] };
  const byTarget = new Map<string, Acc>();
  const keyOf = opts.keyOf ?? personKey;

  for (const r of records) {
    const key = keyOf(r.target);
    if (key === null) continue;
    const acc = byTarget.get(key) ?? { person: r.target, vals: items.map(() => []), raterCount: 0, self: null, selfComment: null, comments: [] };
    byTarget.set(key, acc);
    const isSelf = isSamePerson(r.rater, r.target, keyOf);
    const parsed = items.map((it) => {
      const cell = r.scores[it.id];
      if (isBlankCell(cell)) return null;
      const n = parseNumber(cell) ?? labelValue(cell, labels);
      if (n === null) {
        problems.push({ recordId: r.id, itemId: it.id, kind: 'notNumber' });
        return null;
      }
      if (n < scale.min || n > scale.max) {
        problems.push({ recordId: r.id, itemId: it.id, kind: 'outOfRange' });
        return null;
      }
      return it.reversed ? scale.min + scale.max - n : n;
    });
    // 留言用 cellText：數字留言（如 100）也收（Issue #261）
    const text = cellText(r.comment);
    if (isSelf) {
      acc.self = Object.fromEntries(items.map((it, i) => [it.id, parsed[i] ?? null]));
      if (text !== '') acc.selfComment = text;
      continue;
    }
    acc.raterCount++;
    parsed.forEach((v, i) => {
      if (v !== null) acc.vals[i]?.push(v);
    });
    if (text !== '') acc.comments.push({ recordId: r.id, text });
  }

  const targets: TargetResult[] = [...byTarget].map(([key, a]) => {
    const itemStats: ItemStat[] = items.map((it, i) => {
      const t = trimExtremes(a.vals[i] ?? [], trim);
      const dist = Array.from({ length: Math.max(1, Math.round(scale.max) - Math.round(scale.min) + 1) }, () => 0);
      for (const v of a.vals[i] ?? []) {
        const at = Math.min(dist.length - 1, Math.max(0, Math.round(v) - Math.round(scale.min)));
        dist[at] = (dist[at] ?? 0) + 1;
      }
      return { itemId: it.id, n: (a.vals[i] ?? []).length, mean: mean(t.values), trimmed: t.trimmed, dist };
    });
    let wsum = 0;
    let total = 0;
    itemStats.forEach((s, i) => {
      if (s.mean !== null) {
        total += s.mean * (weights[i] ?? 0);
        wsum += weights[i] ?? 0;
      }
    });
    return {
      key,
      person: tidyName(a.person),
      raters: a.raterCount,
      items: itemStats,
      total: wsum > 0 ? total / wsum : null,
      selfScores: a.self,
      selfComment: a.selfComment,
      comments: a.comments,
      averageRow: itemStats.map((s) => (s.mean === null ? null : round1(s.mean))),
      rank: null,
    };
  });

  const ranked = targets.filter((t) => t.total !== null).sort((a, b) => (b.total as number) - (a.total as number));
  ranked.forEach((t, i) => {
    const prev = ranked[i - 1];
    t.rank = prev && Math.abs((prev.total as number) - (t.total as number)) < 1e-9 ? (prev.rank as number) : i + 1;
  });

  const totals = targets.map((t) => t.total).filter((v): v is number => v !== null);
  const included = totals.length;
  const total = opts.totalGroups ?? null;
  const classMean = {
    value: included === 0 ? null : totals.reduce((s, v) => s + v, 0) / included,
    included,
    total,
    label: total === null ? `班均（已計入 ${included} 組）` : `班均（已計入 ${included} 組／共 ${total} 組）`,
  };
  const classItemMeans = items.map((_, i) => {
    const ms = targets.map((t) => t.items[i]?.mean ?? null).filter((v): v is number => v !== null);
    return ms.length === 0 ? null : ms.reduce((s, v) => s + v, 0) / ms.length;
  });
  return {
    items: [...items],
    weights,
    targets,
    problems,
    classMean,
    classItemMeans,
    rankMayChange: total !== null && included < total,
  };
}
