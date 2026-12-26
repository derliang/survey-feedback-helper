// 統計選項與預設值。與 analysis.ts 分開：首頁（store）只需要預設值，統計核心留到進統計頁才載入（Issue #349）。
import { type VoteIssueKind } from '../core/vote';
import { DEFAULT_VOTE_RULES, type VoteRules } from '../core/vote-rules';
import type { CandidateChoice } from '../storage';

export type { CandidateChoice, CandidateMode } from '../storage';

/** 統計畫面上老師可調的選項；換問卷時重設，隨問卷設定存起來（stats-memory.ts、DESIGN 5.50）。 */
export interface StatsOpts {
  /** 去極端值：每題各去掉最高、最低幾個（0 ＝ 不去）。 */
  trim: number;
  /** 反向題（欄位 index）。 */
  reversed: number[];
  /** 選擇題強制當複選（欄位 index → true／false）；沒設定時自動判斷。 */
  multi: Record<number, boolean>;
  voteRules: VoteRules;
  /** 各職位名額（欄位 index → 名額，預設 1）。 */
  seats: Record<number, number>;
  /** 抽籤種子：同一種子永遠同一結果，要記錄。 */
  seed: string;
  /** 票選防弊：老師已「確認這樣處理」的類別（全部決定後才看得到正式結果）。 */
  guardDone: VoteIssueKind[];
  /** 確認當下那一類可疑票的內容指紋；下次開啟時有沒看過的可疑票就要重新確認。 */
  guardSeen?: Partial<Record<VoteIssueKind, string[]>>;
  /** 票選防弊逐張覆寫：票的資料列 → 是否計入（與整類規則不同的才記）。 */
  ballotOverrides: Record<number, boolean>;
  /** 同票改由老師指定時：職位欄位 index → 指定的當選者。 */
  tieManual: Record<number, string[]>;
  /** 老師指定的候選人（欄位 index）；沒指定時依作答自動判斷（Issue #378、DESIGN 5.48）。 */
  candidates?: Record<number, CandidateChoice>;
}

export function defaultStatsOpts(): StatsOpts {
  return { trim: 0, reversed: [], multi: {}, voteRules: { ...DEFAULT_VOTE_RULES }, seats: {}, seed: newSeed(), guardDone: [], ballotOverrides: {}, tieManual: {} };
}

export function newSeed(): string {
  return `draw-${Date.now().toString(36)}`;
}
