// 票選整類規則與預設值。與 vote.ts 分開：首頁只需要預設值，票選核心留到用到時才載入（Issue #349）。

/** 整類規則：決定每一類可疑票預設怎麼算（R-015：逐人勾選是例外）。 */
export interface VoteRules {
  /** 同人多票：只算最後一張／只算第一張／都不算／全部計入。 */
  multi: 'last' | 'first' | 'none' | 'all';
  /** 自投：照算／只剔除自投那一格／整張票不算。 */
  self: 'count' | 'excludePick' | 'excludeBallot';
  /** 時間異常：保留／不算。 */
  time: 'keep' | 'exclude';
  /** 每人每職位限投一票：同一職位填了多個人的，該職位視為無效（D49）。 */
  oneVote: boolean;
  /** 候補名額（0～2）：當選者之後依票數排的人。 */
  alternates: number;
  /** 名額邊界同票：抽籤（記錄種子，可重現）或由老師手動指定。 */
  tie: 'draw' | 'manual';
}

export const DEFAULT_VOTE_RULES: VoteRules = { multi: 'last', self: 'count', time: 'keep', oneVote: true, alternates: 0, tie: 'draw' };
