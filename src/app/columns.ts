import {
  type Cell,
  type CheckRecord,
  type FieldRole,
  type PersonRef,
  type SavedMapping,
  type Table,
  type ScaleLabel,
  buildMapping,
  cellText,
  detectLabelPreset,
  guessRank,
  isBlankCell,
  parseNumber,
  resolveMapping,
  splitClassSeat,
  suggestRoles,
} from '../core';
import type { SurveyKind } from '../storage';
import { extra } from '../ui/strings-extra';
import { pushTo } from '../core/util';

export type Role = FieldRole;

/** 顯示名稱預設：去掉欄名結尾的冒號（半形／全形）與空白；原欄名仍保留給比對（Issue #164）。 */
export function defaultLabel(header: string): string {
  const t = header.replace(/[\s:：]+$/u, '');
  return t === '' ? header : t;
}

export interface ColumnInfo {
  index: number;
  header: string;
  /** 老師看到的名稱（可改）；沒改就等於原標題。 */
  label: string;
  role: Role | null;
  /** 系統沒把握或老師還沒看過，需要確認。 */
  confirm: boolean;
  samples: string[];
  /** 志願欄才有：第幾志願（1 起算）。 */
  rank?: number;
  /** 只靠內容猜、拿不準的欄（例如只有兩種長句答案）：按「完成對應」也不清掉「請確認」，老師自己改過用途才算確認（Issue #226）。 */
  uncertain?: boolean;
  /** 系統看不出題型但有內容的欄（「待分類」）。老師還沒決定前 `confirm` 為 true；決定後 `confirm` 變 false，這個旗標留著，用來列「已處理」。 */
  unsorted?: boolean;
}

export interface Scale {
  min: number;
  max: number;
}

function samplesOf(table: Table, index: number, n = 5): string[] {
  const out: string[] = [];
  for (const r of table.rows) {
    const c = r[index];
    if (!isBlankCell(c)) out.push(cellText(c));
    if (out.length >= n) break;
  }
  return out;
}

function columnValues(table: Table, index: number): Cell[] {
  return table.rows.map((r) => r[index] ?? null).filter((c) => !isBlankCell(c));
}

/** 像完整句子的答案：含句末標點或全形逗號（不含頓號與半形逗號，避免把「國文、數學」「手機, 平板」複選答案判成句子），或長度達 15 字。 */
export function isSentenceLike(text: string): boolean {
  const t = text.trim();
  return /[。！？!?，；]/.test(t) || t.length >= 15;
}

/** 明確的句子：含句末標點（。！？；）或長度達 15 字。全形逗號不算：選項本身常含逗號（「有，但一週不到三次」，Issue #360）。 */
function isStrongSentence(text: string): boolean {
  const t = text.trim();
  return /[。！？!?；]/.test(t) || t.length >= 15;
}

/** 答案種類少、重複率高（不同答案 ≤ 10 種、不超過作答數的三成）：像選擇題的選項（Issue #360）。 */
function isRepetitive(texts: readonly string[], distinct: number): boolean {
  return texts.length >= 5 && distinct <= 10 && distinct <= texts.length * 0.3;
}

/**
 * Google 表單的複選：答案用半形逗號串接選項。拆開後的選項種類少（≤ 12 種、不超過拆開片段的兩成），
 * 而且片段都不像句子，就是複選題，不因串接後字數多被當成開放意見（Issue #360）。
 */
function looksLikeJoinedOptions(texts: readonly string[]): boolean {
  const joined = texts.filter((t) => t.includes(','));
  if (joined.length < Math.max(2, texts.length * 0.2)) return false;
  const atoms = texts.flatMap((t) => t.split(',').map((p) => p.trim()).filter((p) => p !== ''));
  const kinds = new Set(atoms);
  return kinds.size <= 12 && kinds.size <= atoms.length * 0.2 && !atoms.some(isStrongSentence);
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** 只靠內容猜：整欄都是 0～10 的數字 → 評分；選項很少 → 選擇題；文字很長 → 開放意見。 */
function guessByContent(values: Cell[]): { role: Role; confirm: boolean; uncertain?: boolean } | null {
  if (values.length === 0) return null;
  // 九成以上是電子郵件：當身分欄，不當開放意見（學生信箱不該出現在統計與輸出，Issue #257）
  if (values.filter((v) => EMAIL.test(cellText(v))).length / values.length >= 0.9) return { role: 'respondentEmail', confirm: true };
  const nums = values.map((v) => parseNumber(v));
  // 九成以上是 0～10 的整數就當評分：偶有打錯的 11 或混入一筆文字（如「五分」）不該讓整欄被當成選擇題
  // （資料檢查會再標出超出範圍或無法讀成數字的那一列）
  const inRange = nums.filter((n) => n !== null && n >= 0 && n <= 10 && Number.isInteger(n)).length;
  if (inRange / nums.length >= 0.9) {
    return { role: 'score', confirm: true };
  }
  // 百分制（85、90、78，Issue #246）：九成以上是 0～100 的整數也當評分，但拿不準（可能是分鐘數之類），完成對應後仍請確認
  const inHundred = nums.filter((n) => n !== null && n >= 0 && n <= 100 && Number.isInteger(n)).length;
  if (inHundred / nums.length >= 0.9) return { role: 'score', confirm: true, uncertain: true };
  // 用文字作答的量表（非常同意／同意／普通…，Issue #258）：當評分、量表 1～5，請老師確認
  if (detectLabelPreset(values) !== null) return { role: 'score', confirm: true };
  const texts = values.map((v) => cellText(v));
  const distinct = new Set(texts);
  const avgLen = texts.reduce((a, t) => a + t.length, 0) / texts.length;
  if (looksLikeJoinedOptions(texts)) return { role: 'choice', confirm: true };
  if (avgLen >= 12) return { role: 'comment', confirm: true, ...(distinct.size <= 3 ? { uncertain: true } : {}) };
  // 完整句子傾向開放題：兩成以上的答案像句子，即使只有兩三種答案也不當選擇題（Issue #226）。
  // 答案種類少又重複出現時，只看句末標點與長度，全形逗號不算（選項本身常含逗號，Issue #360）。
  const sentence = isRepetitive(texts, distinct.size) ? isStrongSentence : isSentenceLike;
  const sentenceShare = texts.filter(sentence).length / texts.length;
  if (sentenceShare >= 0.2) return { role: 'comment', confirm: true, uncertain: true };
  // 不同答案超過 15 種、又不是人名長度（票選）的短文字，多半是開放題，不當選擇題（Issue #363）
  const tooMany = distinct.size > 15 && avgLen >= 5;
  if (!tooMany && distinct.size <= Math.max(6, texts.length / 4) && avgLen <= 12) {
    // 選項偏長或混有個別句子：仍當選擇題，但標「請確認」，完成對應後也保留
    return { role: 'choice', confirm: true, ...(sentenceShare > 0 || avgLen >= 8 ? { uncertain: true } : {}) };
  }
  return null;
}

/** 欄位智慧判斷：標題優先，再看內容；沒把握的標「請確認」。標題只猜到開放意見、內容卻是分數時以內容為準（Issue #361）。 */
export function analyzeColumns(table: Table): ColumnInfo[] {
  const sug = suggestRoles(table.headers);
  const cols = table.headers.map((header, index) => {
    const s = sug[index];
    let role: Role | null = s?.role ?? null;
    let confirm = s?.confidence === 'low' && role !== null;
    let unsorted = false;
    let uncertain = false;
    // 欄名像開放題（回饋、建議…）但內容是分數或量表標籤：先看內容，判成評分題（Issue #361）
    if (role === 'comment') {
      const g = guessByContent(columnValues(table, index));
      if (g?.role === 'score') {
        role = 'score';
        confirm = true;
        uncertain = g.uncertain === true;
      }
    }
    if (role === null) {
      // 同一欄的值只取一次（Issue #265）
      const values = columnValues(table, index);
      const g = guessByContent(values);
      if (g) {
        role = g.role;
        confirm = g.confirm;
        uncertain = g.uncertain === true;
      } else {
        // 標題是「1.班長」「2、副班長」這類編號開頭（票選幹部的職位欄）：視為選擇題，仍請老師確認（Issue #208）
        if (/^\d{1,2}\s*[.、．]\s*\S/.test(header.normalize('NFKC')) && values.length > 0) {
          return { index, header, label: defaultLabel(header), role: 'choice' as Role, confirm: true, samples: samplesOf(table, index) } as ColumnInfo;
        }
        // 有內容卻猜不出題型：標「請確認」，不默默當成不分析
        role = 'ignore';
        confirm = values.length > 0;
        unsorted = confirm;
      }
    }
    const col: ColumnInfo = { index, header, label: defaultLabel(header), role, confirm, samples: samplesOf(table, index) };
    if (unsorted) col.unsorted = true;
    if (uncertain) col.uncertain = true;
    return col;
  });
  return assignRanks(cols);
}

/** 志願欄的順序：欄名猜得到就用，猜不到或重複的接在最後；一律標「請確認」（順序由老師把關）。 */
export function assignRanks(cols: ColumnInfo[]): ColumnInfo[] {
  const prefs = cols.filter((c) => c.role === 'preference');
  const taken = new Set<number>();
  const guessed = new Map<number, number>();
  for (const c of prefs) {
    const g = guessRank(c.header);
    if (g !== null && !taken.has(g)) {
      taken.add(g);
      guessed.set(c.index, g);
    }
  }
  let next = 1;
  return cols.map((c) => {
    if (c.role !== 'preference') {
      if (c.rank === undefined) return c;
      const rest = { ...c };
      delete rest.rank;
      return rest;
    }
    let r = guessed.get(c.index);
    if (r === undefined) {
      while (taken.has(next)) next++;
      r = next;
      taken.add(r);
    }
    return { ...c, rank: r };
  });
}

/** 依第幾志願排序的志願欄。 */
export function prefColumns(cols: readonly ColumnInfo[]): ColumnInfo[] {
  return cols.filter((c) => c.role === 'preference').sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.index - b.index);
}

/** 套用已存的對應（認得讀過）：標題比對成功的欄位直接帶入且免確認，新增的欄位仍需確認。 */
export function applySavedMapping(table: Table, saved: SavedMapping, labels: Record<string, string> = {}): ColumnInfo[] {
  const base = analyzeColumns(table);
  const { columns } = resolveMapping(table.headers, saved);
  for (const [role, idxs] of Object.entries(columns)) {
    idxs.forEach((i, n) => {
      const col = base[i];
      if (col) {
        col.role = role as Role;
        col.confirm = false;
        delete col.unsorted;
        // 志願欄存檔時依第幾志願排序，順序即志願
        if (role === 'preference') col.rank = n + 1;
        else delete col.rank;
      }
    });
  }
  return base.map((c) => ({ ...c, label: labels[c.header] ?? defaultLabel(c.header) }));
}

/** 由目前的欄位選擇建立可存的對應（角色 → 欄位原標題）。 */
export function toSavedMapping(cols: readonly ColumnInfo[]): SavedMapping {
  const byRole: Record<string, number[]> = {};
  for (const c of cols) {
    if (c.role === null || c.role === 'preference') continue;
    (byRole[c.role] ??= []).push(c.index);
  }
  const prefs = prefColumns(cols);
  if (prefs.length > 0) byRole.preference = prefs.map((c) => c.index);
  return buildMapping(
    cols.map((c) => c.header),
    byRole,
  );
}

export function toSavedLabels(cols: readonly ColumnInfo[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of cols) if (c.label.trim() !== '' && c.label !== defaultLabel(c.header)) out[c.header] = c.label.trim();
  return out;
}

const has = (cols: readonly ColumnInfo[], role: Role) => cols.some((c) => c.role === role);

const VOTE_WORDS = /班長|幹部|股長|票選|投票|當選/;
/** 「推薦」後面接職位或人選才算票選字樣（「推薦班長」「推薦人選」）；「我會推薦學弟妹參加」不算（Issue #362）。 */
const RECOMMEND_PICK = /推薦.*(班長|幹部|股長|人選|候選|代表)/;
/** 像人名的答案：2～4 個漢字（可帶座號前綴，如「12 王小明」）。 */
const NAME_LIKE = /^\d{0,2}[\s.、]*\p{Script=Han}{2,4}$/u;
/** 常見的意見作答字（不是人名）：會、不會、推薦、非常同意… */
const ANSWER_WORDS = /不|會|是|否|推薦|願意|可能|沒有|非常|普通|同意|滿意|還好|一定/;

/**
 * 票選的職位欄：只看選擇題或還沒分類的欄（評分、開放題的欄名不算）。
 * 欄名有「班長、幹部、投票」等字，或欄名有「推薦」且接職位／人選、或答案像人名（Issue #362）。
 */
function isVoteColumn(c: ColumnInfo): boolean {
  if (c.role !== 'choice' && c.role !== 'ignore' && c.role !== null) return false;
  const h = c.header.normalize('NFKC');
  if (VOTE_WORDS.test(h) || RECOMMEND_PICK.test(h)) return true;
  // 問句（「你會推薦這門課嗎？」）是意見題，不是推薦人選
  if (!/推薦/.test(h) || /[嗎?]\s*$/.test(h) || c.samples.length === 0) return false;
  const nameLike = (v: string) => NAME_LIKE.test(v) && !ANSWER_WORDS.test(v);
  return c.samples.filter((v) => nameLike(v.normalize('NFKC').trim())).length / c.samples.length >= 0.8;
}

/** 問卷類型建議與判斷依據。 */
export function inferKind(cols: readonly ColumnInfo[]): { kind: SurveyKind; reason: string } {
  const names = cols.filter((c) => c.role === 'respondentName' || c.role === 'targetName').length;
  const scores = cols.filter((c) => c.role === 'score').length;
  if (has(cols, 'targetName') && names >= 2 && scores >= 1) {
    return { kind: 'feedback', reason: extra().columns.feedback(scores) };
  }
  if (has(cols, 'preference')) {
    return { kind: 'course', reason: extra().columns.course };
  }
  if (cols.some(isVoteColumn)) {
    return { kind: 'vote', reason: extra().columns.vote };
  }
  return { kind: 'opinion', reason: extra().columns.opinion };
}

/** 欄位對應還缺什麼；空陣列代表可以往下。 */
export function mappingProblems(kind: SurveyKind, cols: readonly ColumnInfo[]): string[] {
  const out: string[] = [];
  const content = cols.filter((c) => c.role === 'score' || c.role === 'choice' || c.role === 'comment').length;
  if (kind === 'course') {
    if (!has(cols, 'preference')) out.push(extra().columns.needPref);
    if (!has(cols, 'respondentName') && !has(cols, 'respondentSeat') && !has(cols, 'respondentClassSeat')) out.push(extra().columns.needWho);
  } else if (kind === 'vote') {
    if (!has(cols, 'choice')) out.push(extra().columns.needChoice);
  } else if (kind === 'feedback') {
    if (!has(cols, 'respondentName')) out.push(extra().columns.needRespondent);
    if (!has(cols, 'targetName')) out.push(extra().columns.needTarget);
    if (!has(cols, 'score')) out.push(extra().columns.needScore);
  } else if (content === 0) {
    out.push(extra().columns.needContent);
  }
  return out;
}

/** 還在「待分類」的欄：猜不出題型、老師還沒決定。 */
export function isPending(c: ColumnInfo): boolean {
  return c.unsorted === true && c.confirm && c.role === 'ignore';
}

export function pendingCols(cols: readonly ColumnInfo[]): ColumnInfo[] {
  return cols.filter(isPending);
}

/** 老師已處理過的待分類欄（分到某個類型或選了「不使用」）。 */
export function sortedCols(cols: readonly ColumnInfo[]): ColumnInfo[] {
  return cols.filter((c) => c.unsorted === true && !c.confirm);
}

/** 「N 欄請確認」：待分類欄另列，不算在內。 */
export function countToConfirm(cols: readonly ColumnInfo[]): number {
  return cols.filter((c) => c.confirm && !isPending(c)).length;
}

/** 待分類欄的判斷依據：幾人有填、幾種答案。 */
export function pendingFacts(table: Table, index: number): { filled: number; distinct: number } {
  const texts = columnValues(table, index).map((v) => cellText(v));
  return { filled: texts.length, distinct: new Set(texts).size };
}

/** 改回「待分類」：角色回到不使用、標待確認。 */
export function withPending(cols: readonly ColumnInfo[], index: number): ColumnInfo[] {
  return compactRanks(cols.map((c) => (c.index === index ? { ...c, role: 'ignore' as Role, confirm: true, unsorted: true } : c)));
}

/** 待分類欄一次設成同一種題型（老師明確按下，算已處理；Issue #208「全部設為選擇題」）。 */
export function setAllPendingRole(cols: readonly ColumnInfo[], role: Role): ColumnInfo[] {
  return cols.map((c) => (isPending(c) ? { ...c, role, confirm: false } : c));
}

/** 其餘待分類欄一次設成「不使用」（老師明確按下，算已處理）。 */
export function ignoreAllPending(cols: readonly ColumnInfo[]): ColumnInfo[] {
  return cols.map((c) => (isPending(c) ? { ...c, role: 'ignore' as Role, confirm: false } : c));
}

/**
 * 量表範圍：評分欄的最大值 ≤5 當 1～5，否則 0～10（樣本是 0～10）；含 0 一律 0～10。
 * 例外：最大值 ≤5 而 0 只有零星一兩筆（不到 5%）時，視為 1～5 的輸入異常，不因此擴成 0～10；那幾筆由資料檢查標成超出範圍。
 */
export function detectScale(table: Table, cols: readonly ColumnInfo[]): Scale {
  return headerScale(cols) ?? judgeScale(scoreStats(table, cols)).scale;
}

/** 欄名寫明的分數範圍：「（0~100分）」「1～4 分」「0-10分」。 */
const HEADER_RANGE = /(\d{1,3})\s*分?\s*[~～〜\-－–至到]\s*(\d{1,3})\s*分/;

/**
 * 評分欄的欄名寫明範圍（「內容（0~100分）」）而且寫的都一樣時，照欄名判量表，不看分數分布（Issue #246）。
 * 有的欄寫、有的沒寫也照寫的；寫的範圍互相矛盾時回 null（改看分數）。
 */
export function headerScale(cols: readonly ColumnInfo[]): Scale | null {
  let found: Scale | null = null;
  for (const c of cols) {
    if (c.role !== 'score') continue;
    const m = HEADER_RANGE.exec(c.header.normalize('NFKC'));
    if (!m) continue;
    const r = { min: Number(m[1]), max: Number(m[2]) };
    if (r.min >= r.max) return null;
    if (found && (found.min !== r.min || found.max !== r.max)) return null;
    found = r;
  }
  return found;
}

export interface ScoreStats {
  max: number;
  min: number;
  total: number;
  zeros: number;
  /** 各分數出現幾筆（只算讀得成數字的）。 */
  counts: Map<number, number>;
  /** 每個評分欄各有幾筆 0 分。 */
  zeroByCol: { index: number; n: number }[];
  /** 評分欄的數量。 */
  scoreCols: number;
}

export function scoreStats(table: Table, cols: readonly ColumnInfo[]): ScoreStats {
  const st: ScoreStats = { max: 0, min: Infinity, total: 0, zeros: 0, counts: new Map(), zeroByCol: [], scoreCols: 0 };
  for (const c of cols) {
    if (c.role !== 'score') continue;
    st.scoreCols++;
    let zeros = 0;
    for (const v of columnValues(table, c.index)) {
      const n = parseNumber(v);
      if (n === null) continue;
      st.total++;
      if (n === 0) zeros++;
      st.max = Math.max(st.max, n);
      st.min = Math.min(st.min, n);
      st.counts.set(n, (st.counts.get(n) ?? 0) + 1);
    }
    st.zeros += zeros;
    if (zeros > 0) st.zeroByCol.push({ index: c.index, n: zeros });
  }
  return st;
}

/**
 * 判定量表；有疑慮時 `doubt` 寫出為什麼（'sporadic'＝判 1～5 但有零星 0 分；'many'＝最大值 ≤5、0 分不零星而判成 0～10）。
 * 過半分數超過 10、九成五以上在 0～100（百分制，如 85、90，容許零星誤填的 105）判 0～100；1～7 分（最大值剛好 7、沒有 0 分、至少 10 筆）判 1～7（Issue #246）。
 * 1～4、1～6 分（最高剛好 4 或 6、沒有 0 分、至少 20 筆；6、7 分要至少佔 5%）判 1～4、1～6。
 * 這些都會在量表選項上顯示，老師可以改。
 */
export function judgeScale(st: ScoreStats): { scale: Scale; doubt: 'sporadic' | 'many' | null } {
  const { max, min, total, zeros } = st;
  if (max === 0 && min === Infinity) return { scale: { min: 1, max: 5 }, doubt: null };
  // 1～4 分：至少 20 筆、最高剛好 4 都沒人給 5 分，才當四點量表（筆數少時可能只是沒人給 5 分，Issue #246）
  if (max === 4 && min >= 1 && total >= 20) return { scale: { min: 1, max: 4 }, doubt: null };
  if (max <= 5 && min >= 1) return { scale: { min: 1, max: 5 }, doubt: null };
  if (max <= 5 && min === 0) {
    if (zeros <= 2 && zeros / total < 0.05) return { scale: { min: 1, max: 5 }, doubt: 'sporadic' };
    return { scale: { min: 0, max: 10 }, doubt: 'many' };
  }
  // 百分制：過半的分數超過 10（零星打錯的 11、15 仍當 0～10，由資料檢查標出超出範圍）。
  // 與 0～10 一樣容錯：九成五以上落在 0～100 就好，零星誤填的 105 交給資料檢查標超出範圍（Issue #364）
  let over10 = 0;
  let inHundred = 0;
  for (const [score, n] of st.counts) {
    if (score > 10 && score <= 100) over10 += n;
    if (score >= 0 && score <= 100) inHundred += n;
  }
  if (inHundred / total >= 0.95 && over10 / total >= 0.5) return { scale: { min: 0, max: 100 }, doubt: null };
  // 最高分要不是零星一兩筆（至少 5%）：1～5 分裡打錯的一個 6、7 仍當 0～10，交給「量表疑似不符」提示
  const topShare = (st.counts.get(max) ?? 0) / total;
  if (max === 7 && min >= 1 && total >= 10 && topShare >= 0.05) return { scale: { min: 1, max: 7 }, doubt: null };
  if (max === 6 && min >= 1 && total >= 20 && topShare >= 0.05) return { scale: { min: 1, max: 6 }, doubt: null };
  return { scale: { min: 0, max: 10 }, doubt: null };
}

/** 量表選項（欄位對應頁的分段選擇）：三種常用的，加上目前判定或設定的其他範圍（如 1～7）。 */
export function scaleChoices(current: Scale): Scale[] {
  const base: Scale[] = [{ min: 1, max: 5 }, { min: 0, max: 10 }, { min: 0, max: 100 }];
  return base.some((b) => b.min === current.min && b.max === current.max) ? base : [...base, current];
}

export interface ScaleDoubt {
  kind: 'sporadic' | 'many';
  /** 系統的判斷（只標「建議」，不預選）。 */
  suggested: Scale;
  cols: number;
  total: number;
  zeros: number;
  /** 各分數筆數，分數由大到小。 */
  hist: { score: number; n: number; pct: number }[];
  /** 0 分出現在哪幾欄。 */
  where: { col: string; n: number }[];
}

/** 評分欄用文字標籤作答時（Issue #258），回傳那一組標籤，給統計頁顯示與換算；沒有回傳 null。 */
export function detectScaleLabels(table: Table, cols: readonly ColumnInfo[]): ScaleLabel[] | null {
  for (const c of cols) {
    if (c.role !== 'score') continue;
    const p = detectLabelPreset(columnValues(table, c.index));
    if (p) return [...p];
  }
  return null;
}

/** 量表有沒有需要老師確認的疑慮；沒有就回 null（維持現狀的分段選擇）。 */
export function scaleDoubt(table: Table, cols: readonly ColumnInfo[]): ScaleDoubt | null {
  if (headerScale(cols)) return null;
  const st = scoreStats(table, cols);
  const j = judgeScale(st);
  if (!j.doubt) return null;
  const hist = [...st.counts]
    .sort((a, b) => b[0] - a[0])
    .map(([score, n]) => ({ score, n, pct: Math.round((n / st.total) * 100) }));
  const where = st.zeroByCol.map((z) => ({ col: cols.find((c) => c.index === z.index)?.label ?? '', n: z.n }));
  return { kind: j.doubt, suggested: j.scale, cols: st.scoreCols, total: st.total, zeros: st.zeros, hist, where };
}

/** 評分欄的組合（改了評分欄就要重新判斷量表）。 */
export function scoreSignature(cols: readonly ColumnInfo[]): string {
  return cols
    .filter((c) => c.role === 'score')
    .map((c) => c.index)
    .join(',');
}

function pick(row: readonly Cell[], cols: readonly ColumnInfo[], role: Role): Cell {
  const c = cols.find((x) => x.role === role);
  return c ? (row[c.index] ?? null) : null;
}

/**
 * 某一組人（填寫者或被評對象）每列的班級、座號、姓名。
 * 「班級座號」合成一欄時拆成班級與座號；另有單獨的班級或座號欄時以單獨欄為準（Issue #357）。
 */
export function personRefs(table: Table, cols: readonly ColumnInfo[], who: 'respondent' | 'target'): PersonRef[] {
  const merged = cols.some((c) => c.role === `${who}ClassSeat`);
  return table.rows.map((r) => {
    const ref: PersonRef = {
      class: pick(r, cols, `${who}Class` as Role),
      seat: pick(r, cols, `${who}Seat` as Role),
      name: pick(r, cols, `${who}Name` as Role),
    };
    if (who === 'respondent') {
      const mail = pick(r, cols, 'respondentEmail');
      if (!isBlankCell(mail)) ref.email = mail;
    }
    if (!merged) return ref;
    const raw = pick(r, cols, `${who}ClassSeat` as Role);
    const cs = splitClassSeat(raw);
    if (isBlankCell(ref.class)) ref.class = cs ? cs.class : raw;
    if (isBlankCell(ref.seat) && cs) ref.seat = cs.seat;
    return ref;
  });
}

/** 資料檢查的輸入：只含檢查需要的欄位。 */
export function buildCheckRecords(table: Table, cols: readonly ColumnInfo[]): CheckRecord[] {
  const resp = personRefs(table, cols, 'respondent');
  const target = personRefs(table, cols, 'target');
  const scoreCols = cols.filter((c) => c.role === 'score');
  return table.rows.map((r, i) => ({
    id: i,
    timestamp: pick(r, cols, 'timestamp'),
    respondent: resp[i],
    target: target[i],
    bookTitle: pick(r, cols, 'bookTitle'),
    scores: Object.fromEntries(scoreCols.map((c) => [String(c.index), r[c.index] ?? null])),
    required: Object.fromEntries(
      cols.filter((c) => c.role === 'score' || c.role === 'choice').map((c) => [String(c.index), r[c.index] ?? null]),
    ),
  }));
}

/** 志願順序整理成 1、2、3…（中間有空缺就補齊）。 */
export function compactRanks(cols: readonly ColumnInfo[]): ColumnInfo[] {
  const order = new Map(prefColumns(cols).map((c, i) => [c.index, i + 1]));
  return cols.map((c) => {
    if (c.role !== 'preference') {
      if (c.rank === undefined) return c;
      const rest = { ...c };
      delete rest.rank;
      return rest;
    }
    return { ...c, rank: order.get(c.index) ?? 1 };
  });
}

/** 改某欄的角色；改成「志願」時接在最後一個志願後面，離開「志願」時順序自動補齊。 */
export function withRole(cols: readonly ColumnInfo[], index: number, role: Role): ColumnInfo[] {
  const used = prefColumns(cols).filter((c) => c.index !== index).length;
  return compactRanks(
    cols.map((c) => {
      if (c.index !== index) return c;
      const next: ColumnInfo = { ...c, role, confirm: false };
      delete next.uncertain;
      if (role === 'preference') next.rank = used + 1;
      return next;
    }),
  );
}

/** 指定某欄為第幾志願；原本佔著該順位的欄跟它對調。 */
export function withRank(cols: readonly ColumnInfo[], index: number, rank: number): ColumnInfo[] {
  const me = cols.find((c) => c.index === index);
  if (!me || me.role !== 'preference') return [...cols];
  const mine = me.rank ?? 1;
  return cols.map((c) => {
    if (c.index === index) return { ...c, rank, confirm: false };
    if (c.role === 'preference' && c.rank === rank) return { ...c, rank: mine };
    return c;
  });
}

/** 志願順序上移或下移一格。 */
export function movePref(cols: readonly ColumnInfo[], index: number, dir: -1 | 1): ColumnInfo[] {
  const order = prefColumns(cols);
  const at = order.findIndex((c) => c.index === index);
  const to = at + dir;
  if (at < 0 || to < 0 || to >= order.length) return [...cols];
  const a = order[at] as ColumnInfo;
  const b = order[to] as ColumnInfo;
  return cols.map((c) => {
    if (c.index === a.index) return { ...c, rank: to + 1, confirm: false };
    if (c.index === b.index) return { ...c, rank: at + 1, confirm: false };
    return c;
  });
}

export interface GridGroup {
  /** 題目名稱（欄名「題目 [列名]」方括號前的部分） */
  question: string;
  /** 已當成志願的欄，依志願順序 */
  members: ColumnInfo[];
  /** 同一題但沒當成志願的欄 */
  unmatched: ColumnInfo[];
}

const GRID = /^(.*?)\s*[[［]\s*(.+?)\s*[\]］]\s*$/;

/** 「單選方格」匯出的志願：欄名都是「題目 [列名]」且至少兩欄是志願，就合併成一組。欄名格式已於 2026-11-07 對照真實匯出（docs/design/Google介面核對紀錄.md）。 */
export function gridGroup(cols: readonly ColumnInfo[]): GridGroup | null {
  const prefs = prefColumns(cols);
  const byQ = new Map<string, ColumnInfo[]>();
  for (const c of prefs) {
    const m = GRID.exec(c.header.normalize('NFKC'));
    if (!m) continue;
    const q = (m[1] as string).trim();
    pushTo(byQ, q, c);
  }
  const best = [...byQ].sort((a, b) => b[1].length - a[1].length)[0];
  if (!best || best[1].length < 2) return null;
  const [question, members] = best;
  const unmatched = cols.filter((c) => c.role !== 'preference' && (GRID.exec(c.header.normalize('NFKC'))?.[1] ?? '').trim() === question);
  return { question, members, unmatched };
}

/**
 * 報告回饋：被判成選擇題、但多數答案其實是數字的欄位（疑似評分欄，Issue #145）。
 * 例如評分欄混了「缺」「五分」或 11 這類值，內容猜測就退成選擇題，統計頁會少一欄、名次全部並列。
 */
export function suspectScoreColumns(table: Table, cols: readonly ColumnInfo[]): ColumnInfo[] {
  return cols.filter((c) => {
    if (c.role !== 'choice') return false;
    const vals = columnValues(table, c.index);
    if (vals.length < 3) return false;
    return vals.filter((v) => parseNumber(v) !== null).length / vals.length >= 0.5;
  });
}

export interface ScaleSuspect {
  /** 目前量表上限是 10，但幾乎所有分數都在 1～5。 */
  outliers: number;
  total: number;
}

/**
 * 量表疑似不符：目前是 0～10（含預設），但 95% 以上的分數都落在 1～5，只有零星超過 5（Issue #145）。
 * 老師已確認量表時不再提醒。
 */
export function scaleSuspect(table: Table, cols: readonly ColumnInfo[], scale: Scale, confirmed: boolean): ScaleSuspect | null {
  if (confirmed || scale.max !== 10) return null;
  const st = scoreStats(table, cols);
  if (st.total === 0 || st.min < 1) return null;
  let outliers = 0;
  for (const [score, n] of st.counts) if (score > 5) outliers += n;
  if (outliers === 0 || (st.total - outliers) / st.total < 0.95) return null;
  return { outliers, total: st.total };
}
