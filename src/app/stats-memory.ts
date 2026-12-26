// 統計設定隨問卷存起來、下次開啟時沿用（DESIGN 5.50）。純函式，不碰瀏覽器 API。
// 首頁（store）會載入這個檔，所以不可匯入統計核心；要重算票數才知道的檢查在 stats-check.ts（Issue #349）。
import { type Cell, normalizeHeader, rowFingerprint } from '../core';
import type { VoteIssueKind } from '../core/vote';
import { DEFAULT_VOTE_RULES } from '../core/vote-rules';
import type { SavedStats, SavedStatsCol, SurveyKind } from '../storage';
import { type StatsOpts, defaultStatsOpts } from './stats-opts';

interface TableLike {
  headers: readonly string[];
  rows: readonly (readonly Cell[])[];
}

/** 沒有沿用的部分（給提示用）。 */
export interface StatsLost {
  /** 對不到原本那張票的逐張決定數。 */
  ballots: number;
  /** 出現上次沒看過的可疑票、要重新確認的防弊類別。 */
  guard: VoteIssueKind[];
  /** 上次指定的當選人對不上目前同票名單的職位。 */
  tie: string[];
  /** 這份檔案裡找不到的題目。 */
  cols: string[];
}

/** 這份問卷的統計設定是從上次存的帶回來的。 */
export interface StatsCarry {
  /** 上次存的內容；老師還沒改任何選項前，存檔時原樣寫回。 */
  saved: SavedStats;
  /** 資料和上次不同，防弊確認與指定當選人還沒對過（要重算票數，進統計頁或輸出頁時才對）。 */
  pending: boolean;
  /** 沿用當下的選項（明細用，不隨之後的修改變動）。 */
  applied: StatsOpts;
  lost: StatsLost;
  /** 老師這次改過選項。 */
  touched: boolean;
}

export const hasLost = (l: StatsLost): boolean => l.ballots + l.guard.length + l.tie.length + l.cols.length > 0;

/**
 * 每一列的內容指紋：依欄位標題排序、略過空白格，所以欄位換順序或表單多加一題都不影響。
 * 只存指紋，不存內容（硬規則 5、6）。
 */
export function rowPrints(t: TableLike, rows: readonly number[]): string[] {
  const order = t.headers.map((h, i) => ({ h: normalizeHeader(h), i })).sort((a, b) => (a.h < b.h ? -1 : a.h > b.h ? 1 : a.i - b.i));
  return rows.map((r) =>
    rowFingerprint(
      order.flatMap(({ h, i }): Cell[] => {
        const v = t.rows[r]?.[i] ?? null;
        return v === null || v === '' ? [] : [h, v];
      }),
    ),
  );
}

/** 計入統計的資料的整體指紋（與列順序無關）：一樣就代表資料和上次相同。 */
export function dataPrint(t: TableLike, excluded: readonly number[]): string {
  const out = new Set(excluded);
  return rowFingerprint(rowPrints(t, t.rows.map((_, i) => i).filter((i) => !out.has(i))).sort());
}

/** 欄位 index → 標題與第幾個同名標題（Google 表單可以有兩題同名）。 */
function colRef(headers: readonly string[], index: number): { header: string; nth: number } {
  const want = normalizeHeader(headers[index]);
  return { header: headers[index] ?? '', nth: headers.slice(0, index).filter((h) => normalizeHeader(h) === want).length };
}

function findCol(headers: readonly string[], c: { header: string; nth: number }): number {
  const want = normalizeHeader(c.header);
  let n = 0;
  return headers.findIndex((h) => normalizeHeader(h) === want && n++ === c.nth);
}

/** 目前的選項轉成存檔格式；沒有值得存的（全是預設值、選課分組）回傳 undefined。票選一定有抽籤編號，所以一定存。 */
export function toSavedStats(kind: SurveyKind, t: TableLike, excluded: readonly number[], o: StatsOpts, savedAt: string): SavedStats | undefined {
  if (kind === 'course') return undefined;
  const vote = kind === 'vote';
  const cols = t.headers.flatMap((_, i): SavedStatsCol[] => {
    const c: Omit<SavedStatsCol, 'header' | 'nth'> = vote
      ? {
          ...((o.seats[i] ?? 1) !== 1 ? { seats: o.seats[i]! } : {}),
          ...(o.tieManual[i]?.length ? { tie: o.tieManual[i] } : {}),
          ...(o.candidates?.[i] ? { candidates: o.candidates[i] } : {}),
        }
      : { ...(o.reversed.includes(i) ? { reversed: true } : {}), ...(o.multi[i] !== undefined ? { multi: o.multi[i] } : {}) };
    return Object.keys(c).length > 0 ? [{ ...colRef(t.headers, i), ...c }] : [];
  });
  if (!vote) {
    if (o.trim === 0 && cols.length === 0) return undefined;
    return { savedAt, ...(o.trim !== 0 ? { trim: o.trim } : {}), ...(cols.length > 0 ? { cols } : {}) };
  }
  const guard: NonNullable<SavedStats['guard']> = {};
  for (const k of o.guardDone) guard[k] = o.guardSeen?.[k] ?? [];
  const touched = Object.keys(o.ballotOverrides).map(Number);
  let ballots: NonNullable<SavedStats['ballots']> = [];
  if (touched.length > 0) {
    const prints = rowPrints(t, t.rows.map((_, i) => i));
    ballots = touched.flatMap((row) => {
      const fp = prints[row];
      return fp === undefined ? [] : [{ fp, nth: prints.slice(0, row).filter((p) => p === fp).length, include: o.ballotOverrides[row]! }];
    });
  }
  return {
    savedAt,
    seed: o.seed,
    voteRules: o.voteRules,
    data: dataPrint(t, excluded),
    ...(Object.keys(guard).length > 0 ? { guard } : {}),
    ...(ballots.length > 0 ? { ballots } : {}),
    ...(cols.length > 0 ? { cols } : {}),
  };
}

/** 把上次存的設定套到這份檔案：欄位用標題對回，逐張決定用內容指紋對回。 */
export function restoreStats(saved: SavedStats, t: TableLike): { stats: StatsOpts; carry: StatsCarry } {
  const stats: StatsOpts = { ...defaultStatsOpts(), trim: saved.trim ?? 0, voteRules: { ...DEFAULT_VOTE_RULES, ...saved.voteRules }, ...(saved.seed ? { seed: saved.seed } : {}) };
  const lost: StatsLost = { ballots: 0, guard: [], tie: [], cols: [] };
  for (const c of saved.cols ?? []) {
    const i = findCol(t.headers, c);
    if (i < 0) {
      lost.cols.push(c.header);
      continue;
    }
    if (c.reversed) stats.reversed.push(i);
    if (c.multi !== undefined) stats.multi[i] = c.multi;
    if (c.seats !== undefined) stats.seats[i] = c.seats;
    if (c.tie) stats.tieManual[i] = c.tie;
    if (c.candidates) stats.candidates = { ...stats.candidates, [i]: c.candidates };
  }
  if (saved.ballots) {
    const prints = rowPrints(t, t.rows.map((_, i) => i));
    for (const b of saved.ballots) {
      let n = 0;
      const row = prints.findIndex((p) => p === b.fp && n++ === b.nth);
      if (row < 0) lost.ballots++;
      else stats.ballotOverrides[row] = b.include;
    }
  }
  stats.guardDone = Object.keys(saved.guard ?? {}) as VoteIssueKind[];
  if (saved.guard) stats.guardSeen = saved.guard;
  const needCheck = stats.guardDone.length > 0 || Object.keys(stats.tieManual).length > 0;
  const pending = needCheck && saved.data !== dataPrint(t, []);
  const applied = stats;
  // 還沒對過之前當作沒確認：寧可多問一次，也不能把沒看過的可疑票直接算進正式結果
  return { stats: pending ? { ...stats, guardDone: [], tieManual: {} } : stats, carry: { saved, pending, applied, lost, touched: false } };
}
