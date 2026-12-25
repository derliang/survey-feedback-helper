// 統計接線：把準備好的 Session（資料表＋欄位對應）轉成 src/core 的輸入，並呼叫三種統計。
// 全是純函式，不碰瀏覽器 API；被排除的列（資料檢查）一律不計入。
import {
  type Ballot,
  type Cell,
  type ChoiceSummary,
  type Election,
  type FeedbackItem,
  type FeedbackRecord,
  type FeedbackSummary,
  type Inclusion,
  type LikertSummary,
  type PositionTally,
  type VoteIssue,
  type VoteIssueKind,
  type PersonRef,
  type PickReader,
  type TallyRow,
  cellText,
  countVoteIssues,
  decideInclusion,
  normalizeSeat,
  personKey,
  normalizeName, pickNames,
  detectVoteIssues,
  elect,
  isBlankCell,
  groupMeans,
  type GroupMeans,
  splitMulti,
  summarizeChoice,
  summarizeFeedback,
  summarizeLikert,
  summarizeOpen,
  tallyPosition,
  textPickReader,
  listPickReader,
} from '../core';
import { type ColumnInfo, personRefs } from './columns';
import { respondentRefs, rosterStudents } from './progress';
import { type CandidateMode, type StatsOpts } from './stats-opts';
import type { Session } from './store';
import { pushTo } from '../core/util';

export { type CandidateChoice, type CandidateMode, type StatsOpts, defaultStatsOpts, newSeed } from './stats-opts';

/**
 * 報告回饋統計實際讀到的工作階段欄位（#288）。趨勢等地方只有資料表、沒有完整工作階段時，
 * 照這個型別組輸入，不必強轉成 Session；分析函式多讀一個欄位時 TypeScript 會擋下。
 */
export type AnalysisInput = Pick<Session, 'table' | 'cols' | 'scale' | 'excluded' | 'rosterRows' | 'resolutions' | 'kind'> & Partial<Pick<Session, 'scaleLabels'>>;

function activeRows(s: AnalysisInput): number[] {
  const out = new Set(s.excluded);
  return s.table.rows.map((_, i) => i).filter((i) => !out.has(i));
}

const colsOf = (s: AnalysisInput, role: ColumnInfo['role']): ColumnInfo[] => s.cols.filter((c) => c.role === role);
const cellAt = (s: AnalysisInput, row: number, col: number): Cell => s.table.rows[row]?.[col] ?? null;

/** 整欄沒有人填寫、又沒被當成任何題型的欄位（統計頁用它提示「這欄沒有列入」，Issue #94）。 */
export function blankColumns(s: Session): ColumnInfo[] {
  const rows = activeRows(s);
  return s.cols.filter((c) => c.role === 'ignore' && rows.every((i) => isBlankCell(cellAt(s, i, c.index))));
}

/* ───────── 報告回饋 ───────── */

export function feedbackItems(s: AnalysisInput, o: StatsOpts): FeedbackItem[] {
  return colsOf(s, 'score').map((c) => ({ id: String(c.index), label: c.label, reversed: o.reversed.includes(c.index) }));
}

export function feedbackRecords(s: AnalysisInput): FeedbackRecord[] {
  const resp = respondentRefs(s);
  const target = personRefs(s.table, s.cols, 'target');
  const scoreCols = colsOf(s, 'score');
  const commentCol = colsOf(s, 'comment')[0];
  return activeRows(s).map((i) => ({
    id: i,
    rater: resp[i]!,
    target: target[i]!,
    scores: Object.fromEntries(scoreCols.map((c) => [String(c.index), cellAt(s, i, c.index)])),
    comment: commentCol ? cellAt(s, i, commentCol.index) : null,
  }));
}

/**
 * 被評者比對鍵：預設「班級＋姓名」（座號常填錯，不單獨拿來分人）。
 * 名單裡同班同名的人（座號不同）才帶座號區分，否則會被併成同一人（Issue #121）；座號沒填或不是整數者仍用預設鍵。
 */
export function rosterKeyOf(s: AnalysisInput): (p: PersonRef) => string | null {
  const counts = new Map<string, number>();
  for (const st of rosterStudents(s)) {
    const k = personKey({ class: st.class, name: st.name });
    if (k !== null) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return (p) => {
    const k = personKey(p);
    if (k === null || (counts.get(k) ?? 0) < 2) return k;
    const seat = normalizeSeat(p.seat);
    return seat === null ? k : `${k}|${seat}`;
  };
}

export function runFeedback(s: AnalysisInput, o: StatsOpts): FeedbackSummary {
  return summarizeFeedback(feedbackRecords(s), feedbackItems(s, o), { scale: s.scale, trim: o.trim, keyOf: rosterKeyOf(s), labels: s.scaleLabels ?? null });
}

/* ───────── 意見調查 ───────── */

export type Question =
  /** reversed：老師勾成反向題，平均與分布已換算（Issue #365）。 */
  | { kind: 'score'; col: ColumnInfo; stat: LikertSummary; reversed: boolean }
  | { kind: 'choice'; col: ColumnInfo; multi: boolean; options: string[]; stat: ChoiceSummary }
  | { kind: 'comment'; col: ColumnInfo; stat: ReturnType<typeof summarizeOpen> & { rows: number[] } };

function colCells(s: Session, col: ColumnInfo, rows: number[]): Cell[] {
  return rows.map((i) => cellAt(s, i, col.index));
}

/** Google 表單的複選題只用半形逗號串接選項。 */
const AUTO_MULTI_SEP = /,/;
/** 全形逗號與頓號：老師手動指定複選、或自製資料明顯是複選時才當分隔。 */
const WIDE_MULTI_SEP = /[,，、]/;

/**
 * 選擇題自動判斷複選，回傳拆分用的分隔規則；不是複選回傳 null。
 * - 半形逗號（Google 表單）：有兩成以上的作答含逗號，而且拆開後的片段真的是「共用的選項」——
 *   片段本身也單獨出現在別人的作答，或同一片段出現在兩種以上不同的組合裡。
 * - 全形逗號、頓號：常是選項本身的文字（單選的「有，每天」「人文、社會」，Issue #245），
 *   只有某個作答拆開後「每一段都有人單獨選過」（如「國文，數學」與「國文」「數學」）才當複選。
 */
export function multiSeparator(cells: readonly Cell[]): RegExp | null {
  const filled = cells.map((c) => cellText(c)).filter((t) => t !== '');
  if (filled.length === 0) return null;
  const delimited = filled.filter((t) => WIDE_MULTI_SEP.test(t));
  if (delimited.length / filled.length < 0.2) return null;
  const whole = new Set(filled.filter((t) => !WIDE_MULTI_SEP.test(t)));
  const parts = (t: string, sep: RegExp) => t.split(sep).map((p) => p.trim()).filter((p) => p !== '');
  const partIn = new Map<string, Set<string>>();
  for (const t of new Set(delimited.filter((x) => AUTO_MULTI_SEP.test(x)))) {
    for (const part of parts(t, AUTO_MULTI_SEP)) {
      if (whole.has(part)) return AUTO_MULTI_SEP;
      const combos = partIn.get(part) ?? new Set<string>();
      combos.add(t);
      partIn.set(part, combos);
    }
  }
  if ([...partIn.values()].some((combos) => combos.size >= 2)) return AUTO_MULTI_SEP;
  for (const t of new Set(delimited)) {
    const ps = parts(t, WIDE_MULTI_SEP);
    if (ps.length >= 2 && ps.every((p) => whole.has(p))) return WIDE_MULTI_SEP;
  }
  return null;
}

export function looksMulti(cells: readonly Cell[]): boolean {
  return multiSeparator(cells) !== null;
}

/** 自動判斷複選的結果依資料表快取（統計頁與交叉分析的分組題清單各判斷一次，Issue #265）；鍵含被排除的列。 */
const autoMultiCache = new WeakMap<Session['table'], Map<string, RegExp | null>>();

function autoMultiSep(s: Session, col: ColumnInfo, cells: readonly Cell[]): RegExp | null {
  let byCol = autoMultiCache.get(s.table);
  if (!byCol) autoMultiCache.set(s.table, (byCol = new Map()));
  const key = `${col.index}|${s.excluded.join(',')}`;
  if (!byCol.has(key)) byCol.set(key, multiSeparator(cells));
  return byCol.get(key) ?? null;
}

/** 複選題的選項清單：所有作答依 sep 拆開後出現過的選項。 */
function multiOptions(cells: readonly Cell[], sep: RegExp): string[] {
  const seen = new Set<string>();
  for (const c of cells) {
    if (isBlankCell(c)) continue;
    for (const p of cellText(c).split(sep)) {
      const t = p.trim();
      if (t) seen.add(t);
    }
  }
  return [...seen];
}

export function opinionQuestions(s: Session, o: StatsOpts): Question[] {
  const rows = activeRows(s);
  const out: Question[] = [];
  for (const col of s.cols) {
    const cells = colCells(s, col, rows);
    if (col.role === 'score') {
      const reversed = o.reversed.includes(col.index);
      out.push({ kind: 'score', col, stat: summarizeLikert(cells, s.scale, s.scaleLabels, reversed), reversed });
    }
    else if (col.role === 'choice') {
      const manual = o.multi[col.index];
      const sep = manual === true ? WIDE_MULTI_SEP : manual === false ? null : autoMultiSep(s, col, cells);
      const multi = sep !== null;
      const options = sep !== null ? multiOptions(cells, sep) : [];
      const stat = summarizeChoice(cells, multi ? { multi: true, options } : {});
      out.push({ kind: 'choice', col, multi, options, stat });
    } else if (col.role === 'comment') {
      const stat = summarizeOpen(cells);
      out.push({ kind: 'comment', col, stat: { ...stat, answers: stat.answers.map((a) => ({ ...a, row: rows[a.row]! })), rows } });
    }
  }
  return out;
}

export { splitMulti };

/* ───────── 票選幹部 ───────── */

export interface PositionResult {
  col: ColumnInfo;
  tally: PositionTally;
  seats: number;
  election: Election;
  /** 限投一票：這個職位因為填了多人而視為無效的票數。 */
  multiPick: number;
  /** 這次計票用的候選人模式（DESIGN 5.48）。 */
  mode: CandidateMode;
  /** 模式是程式依作答判斷的（老師還沒改過）。 */
  auto: boolean;
  /** 候選人確定不是人（班規、地點、作品）：不做「同一人當選多個職位」的提示。 */
  notPeople: boolean;
  /** 回覆裡出現過的答案與票數（照原文，不比對名單）；「自己打候選人」用它先列好清單。 */
  answers: TallyRow[];
}

export interface VoteResult {
  ballots: Ballot[];
  issues: VoteIssue[];
  inclusion: Inclusion;
  positions: PositionResult[];
  /** 有沒有匯入學生名單（沒有就不能選「全班名單」）。 */
  hasRoster: boolean;
}

/** 結果的用字：選人的題目（全班名單）寫「當選」，其餘寫「最多票」（DESIGN 5.48）。 */
export const isElection = (p: Pick<PositionResult, 'mode'>): boolean => p.mode === 'roster';

/** 同一人當選多個職位（不阻擋，只提示；Issue #211）。依姓名在各職位當選名單中出現的次數判斷。 */
export function multiElected(positions: readonly PositionResult[]): { name: string; positions: string[] }[] {
  const map = new Map<string, string[]>();
  for (const p of positions.filter((x) => !x.notPeople)) for (const name of new Set(p.election.elected)) pushTo(map, name, p.col.label);
  return [...map].filter(([, ps]) => ps.length >= 2).map(([name, ps]) => ({ name, positions: ps }));
}

export function voteBallots(s: Session): Ballot[] {
  const resp = respondentRefs(s);
  const choiceCols = colsOf(s, 'choice');
  const ts = colsOf(s, 'timestamp')[0];
  return activeRows(s).map((i) => ({
    id: i,
    voter: resp[i]!,
    timestamp: ts ? cellAt(s, i, ts.index) : null,
    picks: Object.fromEntries(
      choiceCols.map((c) => {
        const v = cellAt(s, i, c.index);
        return [String(c.index), isBlankCell(v) ? null : cellText(v)];
      }),
    ),
  }));
}

/** 這一欄填的名字有不到一半在名單上；沒有名單或整欄沒人填是 false。 */
function mostlyOffRoster(picks: readonly (string | null | undefined)[], names: readonly string[]): boolean {
  const known = new Set(names.map((n) => normalizeName(n)));
  const all = picks.flatMap((v) => pickNames(v));
  const hit = all.filter((n) => known.has(n.key) || known.has(normalizeName(n.text))).length;
  return known.size > 0 && all.length > 0 && hit * 2 < all.length;
}

export function runVote(s: Session, o: StatsOpts, overrides: ReadonlyMap<string | number, boolean> | null = null): VoteResult {
  const raw = voteBallots(s);
  const names = rosterStudents(s).map((st) => st.name);
  const hasRoster = names.length > 0;
  const cols = colsOf(s, 'choice').map((col) => {
    const key = String(col.index);
    const picks = raw.map((b) => b.picks[key]);
    const chosen = o.candidates?.[col.index];
    // 老師選了「全班名單」之後名單又被移除時，退回自動判斷
    const usable = chosen && (chosen.mode !== 'roster' || hasRoster) ? chosen : undefined;
    const mode: CandidateMode = usable?.mode ?? (hasRoster && !mostlyOffRoster(picks, names) ? 'roster' : 'text');
    const list = usable?.list ?? [];
    const asText = textPickReader(picks);
    const read: PickReader = mode === 'roster' ? pickNames : mode === 'list' ? listPickReader(list) : hasRoster || usable ? asText : textPickReader(picks, true);
    const notPeople = mode === 'list' ? !hasRoster || mostlyOffRoster(list, names) : mode === 'text' && (hasRoster || usable !== undefined);
    return { col, key, mode, auto: usable === undefined, notPeople, read, asText, candidates: mode === 'roster' ? names : mode === 'list' ? list : undefined };
  });
  // 每人每職位限投一票：同一職位填了多個人，該職位視為沒投（並計入該職位的「無效」件數）。
  // 「1、王小明」這類編號寫法只算一人（Issue #243）；關閉時複選投票逐一計票（Issue #249）。
  const multiPicks = new Map<string, number>();
  const ballots = o.voteRules.oneVote
    ? raw.map((b) => {
        const picks = { ...b.picks };
        for (const { key, read } of cols) {
          if (read(picks[key]).length > 1) {
            picks[key] = null;
            multiPicks.set(key, (multiPicks.get(key) ?? 0) + 1);
          }
        }
        return { ...b, picks };
      })
    : raw;
  const issues = detectVoteIssues(ballots);
  const ov = overrides ?? new Map(Object.entries(o.ballotOverrides).map(([k, v]) => [Number(k), v] as const));
  const inclusion = decideInclusion(ballots, issues, o.voteRules, ov);
  const positions = cols.map(({ col, key, mode, auto, notPeople, read, asText, candidates }): PositionResult => {
    const tally = tallyPosition(ballots, inclusion, key, candidates, read);
    const answers = read === asText ? tally.rows : tallyPosition(ballots, inclusion, key, undefined, asText).rows;
    const seats = Math.max(1, o.seats[col.index] ?? 1);
    const election = elect(tally, seats, `${o.seed}|${col.index}`, { alternates: o.voteRules.alternates, tie: o.voteRules.tie, manual: o.tieManual[col.index] ?? [] });
    return { col, tally, seats, election, multiPick: multiPicks.get(key) ?? 0, mode, auto, notPeople, answers };
  });
  return { ballots, issues, inclusion, positions, hasRoster };
}

export const VOTE_GUARD_KINDS: readonly VoteIssueKind[] = ['multi', 'self', 'time', 'blank'];

/** 防弊四項中，有可疑票但老師還沒決定的類別；有的話正式結果不顯示（Issue #175）。 */
export function voteGuardPending(v: VoteResult, o: StatsOpts): VoteIssueKind[] {
  const c = countVoteIssues(v.issues);
  return VOTE_GUARD_KINDS.filter((k) => c[k] > 0 && !o.guardDone.includes(k));
}

/* ───────── 意見調查：交叉分析（稿 5g） ───────── */

/** 可當分組依據的題目：單選題（非複選）。 */
export function crossGroupCols(s: Session, o: StatsOpts): ColumnInfo[] {
  const rows = activeRows(s);
  return s.cols.filter((c) => c.role === 'choice' && !(o.multi[c.index] ?? autoMultiSep(s, c, colCells(s, c, rows)) !== null));
}

/** 依 groupCol 分組，各組在每一題量表（score）的平均；reversed 是反向題的欄位（Issue #365）。 */
export function crossMeans(s: Session, groupCol: ColumnInfo, reversed: readonly number[] = []): { scoreCols: ColumnInfo[]; result: GroupMeans } {
  const rows = activeRows(s);
  const scoreCols = colsOf(s, 'score');
  const result = groupMeans(
    colCells(s, groupCol, rows),
    scoreCols.map((c) => colCells(s, c, rows)),
    s.scale,
    s.scaleLabels,
    scoreCols.map((c) => reversed.includes(c.index)),
  );
  return { scoreCols, result };
}
