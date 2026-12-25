import { type Cell, cellText, isBlankCell, isDayFirstColumn, normalizeName, parseTimestamp } from './text';
import { type PersonRef } from './roster';
import { personKey, respondentKey } from './check';
import { seededShuffle } from './random';
import { pushTo } from './util';
import { DEFAULT_VOTE_RULES, type VoteRules } from './vote-rules';
export { DEFAULT_VOTE_RULES, type VoteRules };

/** 一張票（一份回覆）。picks：職位 → 投給誰（空白或 null 表示該職位沒投）。 */
export interface Ballot {
  id: string | number;
  voter: PersonRef;
  timestamp?: Cell;
  picks: Record<string, string | null>;
}

export type VoteIssueKind = 'multi' | 'self' | 'time' | 'blank';

export interface VoteIssue {
  kind: VoteIssueKind;
  ballotIds: (string | number)[];
  /** multi 與 self 才有：填寫者的比對鍵。 */
  voterKey?: string;
  /** self：自投的職位。time：原因。 */
  detail?: string;
}

export interface DetectOptions {
  /** 投票期間（毫秒，與 parseTimestamp 同一基準）；之外的票視為時間異常。 */
  window?: { start: number; end: number };
  /** 短時間湧入：withinMs 內同一批連續出現 count 張以上視為異常。 */
  burst?: { count: number; withinMs: number };
}

/**
 * 候選選項常寫成「座號＋姓名」（如「01 王小明」「301 01 王小明」）：去掉開頭的班級／座號數字與分隔符，
 * 只留姓名部分（姓名不會以數字開頭）。去不出姓名（整串都是數字）時回傳原樣。
 */
export function stripSeatPrefix(normalized: string): string {
  const t = normalized.replace(/^(?:[(（[【]?[0-9]+[號号]?[)）\]】]?[.\-、:：_]*)+/, '');
  return t === '' ? normalized : t;
}

function hasPick(v: string | null | undefined): boolean {
  return v !== null && v !== undefined && normalizeName(v) !== '';
}

/** 一格投票裡的一個名字：key 是比對用（正規化、去座號前綴），text 是原文（顯示用）。 */
export interface PickName {
  key: string;
  text: string;
  /** 前綴裡的座號；沒寫前綴是 null。 */
  seat: number | null;
}

/** 開頭「班級 座號」前綴的最後一個數字；班級座號連寫（30101）取末兩碼。 */
function prefixSeat(text: string): number | null {
  const m = /^\s*(?:[(（[【]?\s*[0-9]+\s*[號号]?\s*[)）\]】]?\s*[.\-、:：_]*\s*)+/.exec(text.normalize('NFKC'));
  const last = m?.[0].match(/[0-9]+/g)?.pop();
  if (last === undefined) return null;
  return last.length >= 4 ? Number(last) % 100 : Number(last);
}

/**
 * 去前綴後相同、座號卻不同的寫法不是同一個人，而是「1號方案／2號方案」「5月1日／6月1日」
 * 這類本身以數字開頭的選項（Issue #377）：回傳這些比對鍵，呼叫端改用完整原文比對。
 */
function clashingKeys(names: readonly PickName[]): Set<string> {
  const seats = new Map<string, number>();
  const out = new Set<string>();
  for (const { key, seat } of names) {
    if (seat === null) continue;
    if ((seats.get(key) ?? seat) !== seat) out.add(key);
    seats.set(key, seat);
  }
  return out;
}

/**
 * 一格投票填了哪些人（Issue #243、#249、#260）：依逗號、頓號、分號拆開，每段去掉座號前綴，
 * 丟掉只剩數字的段（「1、王小明」的「1」是編號，不是另一個人），同一人只算一次。
 * 整格只有數字（例如只寫座號）時保留原樣。
 */
export function pickNames(raw: string | null | undefined): PickName[] {
  const text = cellText(raw ?? null);
  if (text === '') return [];
  const names: PickName[] = [];
  for (const part of text.split(/[,，、;；\n]/)) {
    const t = part.trim();
    const key = stripSeatPrefix(normalizeName(t));
    if (key === '' || /^[0-9]+$/.test(key)) continue;
    names.push({ key, text: t, seat: prefixSeat(t) });
  }
  if (names.length === 0) {
    const key = stripSeatPrefix(normalizeName(text));
    if (key !== '') names.push({ key, text, seat: null });
  }
  const clash = clashingKeys(names);
  const out = new Map<string, PickName>();
  for (const n of names) {
    const key = clash.has(n.key) ? normalizeName(n.text) : n.key;
    if (!out.has(key)) out.set(key, { ...n, key });
  }
  return [...out.values()];
}

/** 一格投票怎麼讀成名字；預設 pickNames（人名），另有 textPickReader、listPickReader（DESIGN 5.48）。 */
export type PickReader = (raw: string | null | undefined) => PickName[];

const PICK_SEP = /[,，、;；\n]/;

function wholePick(raw: string | null | undefined): PickName[] {
  const text = cellText(raw ?? null);
  const key = normalizeName(text);
  return key === '' ? [] : [{ key, text, seat: null }];
}

/** 依分隔符號拆開、同一項只留一次；不去座號前綴。 */
function pieces(raw: string | null | undefined, sep: RegExp): PickName[] {
  const out = new Map<string, PickName>();
  for (const n of cellText(raw ?? null).split(sep).flatMap((p) => wholePick(p.trim()))) if (!out.has(n.key)) out.set(n.key, n);
  return [...out.values()];
}

/** 帶座號的寫法 → 別人填的同一個名字（比對鍵）；同一個名字配到兩種座號時不併。 */
function seatVariants(cells: readonly (string | null | undefined)[]): Map<string, string> {
  const plain = new Set(cells.flatMap(wholePick).map((n) => n.key));
  const variants = cells
    .flatMap((c) => [...wholePick(c), ...pieces(c, PICK_SEP)])
    .map((n) => ({ from: n.key, key: stripSeatPrefix(n.key), text: n.text, seat: prefixSeat(n.text) }))
    .filter((v) => v.key !== v.from && plain.has(v.key));
  const clash = clashingKeys(variants);
  return new Map(variants.filter((v) => !clash.has(v.key)).map((v) => [v.from, v.key]));
}

/**
 * 「不是人名」的題目：整格就是一個答案，不去座號前綴，也不因為答案裡有逗號就拆開（「同意，但要調整時間」是一個選項）。
 * 只有拆開後「每一段」都確定是別的選項時才當成選了好幾項：那一段有人單獨填過，或（Google 複選題的半形逗號）出現在兩種以上的組合裡。
 *
 * mergeSeat：「01 王小明」去掉座號後正好等於別人填的「王小明」就算同一人（沒有學生名單可比對時用，使用者 2026-12-26 裁示）；
 * 沒有對應的名字、或同名卻有兩種座號（「1號方案／2號方案」，#377）時照原文。
 */
export function textPickReader(cells: readonly (string | null | undefined)[], mergeSeat = false): PickReader {
  const known = new Set(cells.flatMap(wholePick).map((n) => n.key));
  const combos = new Map<string, Set<string>>();
  for (const c of cells) {
    const [whole] = wholePick(c);
    const ps = pieces(c, /,/);
    if (whole && ps.length > 1) for (const p of ps) combos.set(p.key, (combos.get(p.key) ?? new Set()).add(whole.key));
  }
  const merged = mergeSeat ? seatVariants(cells) : new Map<string, string>();
  for (const [key, inCombos] of combos) if (inCombos.size >= 2) known.add(key);
  const same = (n: PickName): PickName => ({ ...n, key: merged.get(n.key) ?? n.key });
  return (raw) => {
    const whole = wholePick(raw).map(same);
    // 「1、王小明」整格就是一個人，不看裡面的頓號
    if (whole.some((n) => merged.has(normalizeName(n.text)))) return whole;
    const ps = pieces(raw, PICK_SEP).map(same);
    if (ps.length < 2 || !ps.every((p) => known.has(p.key))) return whole;
    return [...new Map(ps.map((n) => [n.key, n] as const)).values()];
  };
}

/** 「自己打候選人」的題目：整格在清單上就是一項；否則拆開後至少一段在清單上才拆，都不在就保留整格原文（算無效票，畫面要寫出來）。 */
export function listPickReader(list: readonly string[]): PickReader {
  const known = new Set(list.map((c) => normalizeName(c)));
  return (raw) => {
    const whole = wholePick(raw);
    if (whole.some((n) => known.has(n.key))) return whole;
    const ps = pieces(raw, PICK_SEP);
    return ps.some((p) => known.has(p.key)) ? ps : whole;
  };
}

/**
 * 防弊偵測（純函式）：輸出「可疑項目 → 涉及的票」。
 * - multi：同一人多張票
 * - self：自己投自己（姓名比對，容忍空白與全半形）
 * - time：時間戳記缺失（別的票有時間、這張卻空白，#150）或無法解析、在投票期間之外、短時間大量湧入。
 *   整批票都沒有時間（沒有時間欄、紙本轉檔、自製試算表）不算異常，否則每張都會被擋（Issue #247）。
 * - blank：整張票沒有任何有效選擇
 */
export function detectVoteIssues(ballots: readonly Ballot[], opts: DetectOptions = {}): VoteIssue[] {
  const issues: VoteIssue[] = [];

  const byVoter = new Map<string, (string | number)[]>();
  for (const b of ballots) {
    const k = respondentKey(b.voter);
    if (k !== null) pushTo(byVoter, k, b.id);
  }
  for (const [voterKey, ids] of byVoter) if (ids.length > 1) issues.push({ kind: 'multi', ballotIds: ids, voterKey });

  for (const b of ballots) {
    const me = normalizeName(b.voter.name);
    if (me === '') continue;
    for (const [position, pick] of Object.entries(b.picks)) {
      if (pickNames(pick).some((n) => n.key === me || normalizeName(n.text) === me)) {
        issues.push({ kind: 'self', ballotIds: [b.id], voterKey: personKey(b.voter) ?? me, detail: position });
      }
    }
  }

  const stamped: { id: string | number; t: number }[] = [];
  const dayFirst = isDayFirstColumn(ballots.map((b) => b.timestamp));
  const anyStamped = ballots.some((b) => !isBlankCell(b.timestamp));
  for (const b of ballots) {
    if (!anyStamped) break;
    const t = parseTimestamp(b.timestamp, dayFirst);
    if (t === null) {
      issues.push({ kind: 'time', ballotIds: [b.id], detail: 'unparsable' });
      continue;
    }
    stamped.push({ id: b.id, t });
    if (opts.window && (t < opts.window.start || t > opts.window.end)) {
      issues.push({ kind: 'time', ballotIds: [b.id], detail: 'outsideWindow' });
    }
  }
  if (opts.burst) {
    const { withinMs, count } = opts.burst;
    const sorted = [...stamped].sort((a, b) => a.t - b.t);
    const times = sorted.map((x) => x.t);
    const ids = sorted.map((x) => x.id);
    const flagged = new Set<string | number>();
    let lo = 0;
    times.forEach((t, hi) => {
      while (t - (times[lo] ?? t) > withinMs) lo++;
      if (hi - lo + 1 >= count) ids.slice(lo, hi + 1).forEach((id) => flagged.add(id));
    });
    if (flagged.size > 0) issues.push({ kind: 'time', ballotIds: [...flagged], detail: 'burst' });
  }

  for (const b of ballots) {
    if (!Object.values(b.picks).some(hasPick)) issues.push({ kind: 'blank', ballotIds: [b.id] });
  }
  return issues;
}

/**
 * 各類可疑票的件數（同人多票以「人」計，其餘以「票」計）；防弊檢查四項的件數來源。
 * 同一張票在兩個職位都自投、或同時是期間外與湧入，只算一張（Issue #251）。
 */
export function countVoteIssues(issues: readonly VoteIssue[]): Record<VoteIssueKind, number> {
  const c: Record<VoteIssueKind, number> = { multi: 0, self: 0, time: 0, blank: 0 };
  const seen: Record<Exclude<VoteIssueKind, 'multi'>, Set<string | number>> = { self: new Set(), time: new Set(), blank: new Set() };
  for (const i of issues) {
    if (i.kind === 'multi') c.multi++;
    else for (const id of i.ballotIds) seen[i.kind].add(id);
  }
  c.self = seen.self.size;
  c.time = seen.time.size;
  c.blank = seen.blank.size;
  return c;
}

export interface BallotDecision {
  ballotId: string | number;
  included: boolean;
  /** 被剔除的職位（self=excludePick）。 */
  droppedPositions: string[];
  reasons: VoteIssueKind[];
  /** 老師逐張覆寫過，且結果與整類規則的預設不同。 */
  manual: boolean;
}

export interface Inclusion {
  decisions: BallotDecision[];
  /** 「X 位為手動調整」的 X。 */
  manualCount: number;
  /** 同人多票但有票的時間無法解析，這幾張是依資料列順序（而非時間）決定保留哪張；UI 應提示老師確認。 */
  rowOrderBallots: (string | number)[];
}

/**
 * 依整類規則算出每張票是否計入，再套用老師的逐張覆寫（overrides：票 id → 是否計入）。
 * 覆寫 true 表示整張照算（含自投）。排序依輸入順序（同人多票的「最後」＝輸入中較後者；
 * 時間戳記可解析時以時間為準，同時間以輸入順序）。
 */
export function decideInclusion(
  ballots: readonly Ballot[],
  issues: readonly VoteIssue[],
  rules: VoteRules = DEFAULT_VOTE_RULES,
  overrides: ReadonlyMap<string | number, boolean> = new Map(),
): Inclusion {
  const order = new Map(ballots.map((b, i) => [b.id, i] as const));
  const dayFirst = isDayFirstColumn(ballots.map((b) => b.timestamp));
  const time = new Map(ballots.map((b) => [b.id, parseTimestamp(b.timestamp, dayFirst)] as const));
  const byOrder = (a: string | number, b: string | number): number => (order.get(a) ?? 0) - (order.get(b) ?? 0);
  // 同人多票的先後：全部時間都能解析才以時間為準（同時間看輸入順序）；
  // 只要有一張時間缺失或無法解析，整組退回輸入順序（Issue #126），不把缺時間當成 1970 年。
  const sortGroup = (ids: readonly (string | number)[]): { sorted: (string | number)[]; byRow: boolean } => {
    const byRow = ids.some((id) => time.get(id) == null);
    const cmp = byRow ? byOrder : (a: string | number, b: string | number) => (time.get(a) as number) - (time.get(b) as number) || byOrder(a, b);
    return { sorted: [...ids].sort(cmp), byRow };
  };
  const rowOrderBallots = new Set<string | number>();

  const excluded = new Map<string | number, Set<VoteIssueKind>>();
  const drop = (id: string | number, k: VoteIssueKind) => excluded.set(id, (excluded.get(id) ?? new Set()).add(k));
  const dropped = new Map<string | number, Set<string>>();
  const reasons = new Map<string | number, Set<VoteIssueKind>>();
  const mark = (id: string | number, k: VoteIssueKind) => reasons.set(id, (reasons.get(id) ?? new Set()).add(k));

  for (const issue of issues) {
    for (const id of issue.ballotIds) mark(id, issue.kind);
    if (issue.kind === 'blank') issue.ballotIds.forEach((id) => drop(id, 'blank'));
    else if (issue.kind === 'time' && rules.time === 'exclude') issue.ballotIds.forEach((id) => drop(id, 'time'));
    else if (issue.kind === 'multi' && rules.multi !== 'all') {
      const { sorted, byRow } = sortGroup(issue.ballotIds);
      if (byRow && (rules.multi === 'last' || rules.multi === 'first')) sorted.forEach((id) => rowOrderBallots.add(id));
      const keep = rules.multi === 'last' ? sorted[sorted.length - 1] : rules.multi === 'first' ? sorted[0] : undefined;
      sorted.filter((id) => id !== keep).forEach((id) => drop(id, 'multi'));
    } else if (issue.kind === 'self') {
      const id = issue.ballotIds[0] as string | number;
      if (rules.self === 'excludeBallot') drop(id, 'self');
      else if (rules.self === 'excludePick' && issue.detail !== undefined) {
        dropped.set(id, (dropped.get(id) ?? new Set()).add(issue.detail));
      }
    }
  }

  let manualCount = 0;
  const decisions = ballots.map((b): BallotDecision => {
    const ruleIncluded = !excluded.has(b.id);
    const override = overrides.get(b.id);
    const included = override ?? ruleIncluded;
    const manual = override !== undefined && override !== ruleIncluded;
    if (manual) manualCount++;
    // 覆寫為「計入」時整張照算；覆寫為「不計入」時不看 droppedPositions
    const droppedPositions = override === true ? [] : [...(dropped.get(b.id) ?? [])];
    return { ballotId: b.id, included, droppedPositions, reasons: [...(reasons.get(b.id) ?? [])], manual };
  });
  return { decisions, manualCount, rowOrderBallots: [...rowOrderBallots] };
}

export interface TallyRow {
  name: string;
  votes: number;
  /** 競賽排名：同票同名次，下一名跳號（1,1,3）。 */
  rank: number;
}

export interface PositionTally {
  position: string;
  rows: TallyRow[];
  /** 計入的票中，此職位投了名單以外的人（無效票）。 */
  invalid: number;
  /** 上面那些無效票填了什麼、各幾張（依張數排序）。 */
  offList: { name: string; votes: number }[];
  /** 計入的票中，此職位沒投（棄權）。 */
  abstain: number;
  validBallots: number;
}

/** 這個職位的「計入票數」：不含名單（清單）以外的無效票；沒投的仍算在內。 */
export const countedBallots = (t: Pick<PositionTally, 'validBallots' | 'invalid'>): number => t.validBallots - t.invalid;

/**
 * 計某職位得票。candidates 給定時，名單內 0 票者也列出，名單外的名字算無效票。
 * 一格填了多人（限投一票關閉時的複選投票）逐一計票（Issue #249）；
 * 沒有名單時「01 王小明」與「王小明」算同一人，顯示出現較多的寫法（Issue #260）。
 */
export function tallyPosition(
  ballots: readonly Ballot[],
  inclusion: Inclusion,
  position: string,
  candidates?: readonly string[],
  read: PickReader = pickNames,
): PositionTally {
  const display = new Map<string, string>();
  const counts = new Map<string, number>();
  /** 沒有名單時，每個人各種寫法出現的次數（取最多的當顯示名稱）。 */
  const spellings = new Map<string, Map<string, number>>();
  for (const c of candidates ?? []) {
    const k = normalizeName(c);
    if (!display.has(k)) {
      display.set(k, cellText(c));
      counts.set(k, 0);
    }
  }
  const byId = new Map(inclusion.decisions.map((d) => [d.ballotId, d] as const));
  let invalid = 0;
  let abstain = 0;
  let validBallots = 0;
  const off = new Map<string, { name: string; votes: number }>();
  const clash = clashingKeys(ballots.flatMap((b) => (byId.get(b.id)?.included ? read(b.picks[position]) : [])));
  for (const b of ballots) {
    const d = byId.get(b.id);
    if (!d?.included) continue;
    validBallots++;
    const raw = b.picks[position];
    const names = hasPick(raw) && !d.droppedPositions.includes(position) ? read(raw) : [];
    if (names.length === 0) {
      abstain++;
      continue;
    }
    let counted = 0;
    for (const n of names) {
      let k = n.key;
      if (candidates !== undefined) {
        const whole = normalizeName(n.text);
        if (display.has(whole)) k = whole;
        else if (!display.has(k)) continue;
      } else {
        if (clash.has(k)) k = normalizeName(n.text);
        const sp = spellings.get(k) ?? new Map<string, number>();
        sp.set(n.text, (sp.get(n.text) ?? 0) + 1);
        spellings.set(k, sp);
      }
      counts.set(k, (counts.get(k) ?? 0) + 1);
      counted++;
    }
    if (counted > 0) continue;
    invalid++;
    for (const n of names) {
      const k = normalizeName(n.text);
      const o = off.get(k) ?? { name: n.text, votes: 0 };
      o.votes++;
      off.set(k, o);
    }
  }
  for (const [k, sp] of spellings) {
    let best = '';
    let bestN = 0;
    for (const [t, n] of sp) if (n > bestN) [best, bestN] = [t, n];
    display.set(k, best);
  }
  const sorted = [...counts].sort((a, b) => b[1] - a[1] || (display.get(a[0]) as string).localeCompare(display.get(b[0]) as string, 'zh-Hant', { numeric: true }));
  const rows: TallyRow[] = [];
  sorted.forEach(([k, votes], i) => {
    const prev = rows[i - 1];
    rows.push({ name: display.get(k) as string, votes, rank: prev && prev.votes === votes ? prev.rank : i + 1 });
  });
  return { position, rows, invalid, offList: [...off.values()].sort((a, b) => b.votes - a.votes), abstain, validBallots };
}

export interface DrawRecord {
  seed: string;
  /** 參與抽籤的同票者，依抽出順序排列。 */
  order: string[];
  /** 抽籤依據（同票者與票數）。手動調整票數後依據改變，UI 應提示重新確認。 */
  basis: string;
}

export interface Election {
  seats: number;
  /** 不需抽籤即確定當選者。 */
  certain: string[];
  /** 抽籤後當選者（含 certain）。 */
  elected: string[];
  /** 名額邊界同票的所有人（含中籤與落選）；無同票時為 []。 */
  tied: string[];
  draw: DrawRecord | null;
  /** 候補（依票數排在當選者之後，最多 alternates 人）。 */
  alternates: string[];
  /** 同票改由老師指定、但還沒指定夠：當選名單暫不含同票者。 */
  pendingManual: boolean;
}

export interface ElectOptions {
  alternates?: number;
  /** 'manual' 時不抽籤；manual 為老師指定的當選者（同票者之中）。 */
  tie?: 'draw' | 'manual';
  manual?: readonly string[];
}

/**
 * 依名額決定當選者；名額邊界同票時以種子抽籤（同一種子、同一組同票者永遠同一結果）。
 * 0 票者不當選（名額多於有票者時空缺不補）。
 */
export function elect(tally: Pick<PositionTally, 'rows'>, seats: number, seed: string, opts: ElectOptions = {}): Election {
  const rows = tally.rows.filter((r) => r.votes > 0);
  const nAlt = Math.max(0, opts.alternates ?? 0);
  const withAlt = (e: Omit<Election, 'alternates' | 'pendingManual'>, pendingManual = false): Election => {
    const out = new Set(e.elected);
    const alt = rows.map((r) => r.name).filter((n) => !out.has(n)).slice(0, nAlt);
    return { ...e, alternates: alt, pendingManual };
  };
  if (seats <= 0 || rows.length === 0) return withAlt({ seats, certain: [], elected: [], tied: [], draw: null });
  if (rows.length <= seats) {
    const all = rows.map((r) => r.name);
    return withAlt({ seats, certain: all, elected: all, tied: [], draw: null });
  }
  const cutVotes = (rows[seats - 1] as TallyRow).votes;
  const nextVotes = (rows[seats] as TallyRow).votes;
  if (cutVotes !== nextVotes) {
    const win = rows.slice(0, seats).map((r) => r.name);
    return withAlt({ seats, certain: win, elected: win, tied: [], draw: null });
  }
  const certain = rows.filter((r) => r.votes > cutVotes).map((r) => r.name);
  const tiedRows = rows.filter((r) => r.votes === cutVotes);
  const base = tiedRows.map((r) => r.name).sort((a, b) => a.localeCompare(b, 'zh-Hant', { numeric: true }));
  const slots = seats - certain.length;
  if (opts.tie === 'manual') {
    const picked = (opts.manual ?? []).filter((n) => base.includes(n)).slice(0, slots);
    return withAlt({ seats, certain, elected: [...certain, ...picked], tied: base, draw: null }, picked.length < slots);
  }
  const order = seededShuffle(base, seed);
  const draw: DrawRecord = { seed, order, basis: `${cutVotes}|${base.join(',')}` };
  const elected = [...certain, ...order.slice(0, slots)];
  // 候補：落選的同票者依抽籤順序先補，再接票數較低者
  const alt = [...order.slice(slots), ...rows.filter((r) => r.votes < cutVotes).map((r) => r.name)].slice(0, nAlt);
  return { seats, certain, elected, tied: base, draw, alternates: alt, pendingManual: false };
}
