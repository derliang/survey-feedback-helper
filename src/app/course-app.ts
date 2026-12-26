// 選課分組志願：把問卷資料表接到 src/core/course.ts 的分配核心（純函式，不碰瀏覽器 API）。
import {
  type AllocationSummary,
  type Applicant,
  type Assignment,
  type Course,
  allocate,
  type Cell,
  type Table,
  cellText,
  matchCourseNames,
  normalizeTitle,
  moveApplicant,
  readPrefs,
  readPrefSlots,
  splitClassSeat,
  summarize,
} from '../core';
import { prefColumns } from './columns';
import { newSeed } from './stats-opts';
import { rosterComparison } from './progress';
import type { Session } from './store';
import { extra } from '../ui/strings-extra';
import { parseJsonText } from '../storage/json';
import { textFp } from './review';

/** 名額頁與結果的狀態；只屬於目前這份問卷，存在使用者選的資料夾（不進 repo）。 */
export interface CourseState {
  /** 課程名 → 名額輸入文字（沒填是空字串） */
  capacity: Record<string, string>;
  minSize: Record<string, string>;
  /** 表單選項原文 → 合併到的課程名 */
  merges: Record<string, string>;
  /** 老師按了「不合併」的選項 */
  declined: string[];
  /** 優先名單（學生編號＝資料列索引） */
  priority: string[];
  seed: string;
  /** 還沒按「開始分配」前是 null */
  result: Assignment[] | null;
  ranAt: string | null;
  /** 分配當時的輸入快照（名額、優先名單、各人志願）；舊檔沒有時是 null，只比對報名者 */
  basis: string | null;
  /** 按了「固定結果」：不能再重新抽籤 */
  fixed: boolean;
  /** 老師按了「納入」的名單外填答者（資料列索引）；沒按的不進分配 */
  included: string[];
  /**
   * 優先名單與納入名單每一列的內容指紋（#271）：鍵是資料列索引，試算表刪列或排序後會指到別人；
   * 指紋對不上目前那一列就不算數。舊檔沒有這個欄位（照舊信任）。
   */
  fp?: Record<string, string>;
}

export function emptyCourseState(): CourseState {
  return { capacity: {}, minSize: {}, merges: {}, declined: [], priority: [], seed: newSeed(), result: null, ranAt: null, basis: null, fixed: false, included: [] };
}

export const courseFileName = (surveyId: string): string => `選課分組-${surveyId}.json`;

export function serializeCourse(c: CourseState): string {
  return JSON.stringify({ version: 1, ...c });
}

export function parseCourse(text: string): CourseState {
  const base = emptyCourseState();
  const raw = parseJsonText(text);
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('not a course file');
  const o = raw as Partial<CourseState>;
  const rec = (v: unknown): Record<string, string> =>
    v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, x]) => typeof x === 'string')) as Record<string, string> : {};
  const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const result = Array.isArray(o.result)
    ? o.result.filter((a): a is Assignment => !!a && typeof a === 'object' && typeof (a as Assignment).id === 'string')
    : null;
  return {
    capacity: rec(o.capacity),
    minSize: rec(o.minSize),
    merges: rec(o.merges),
    declined: strs(o.declined),
    priority: strs(o.priority),
    seed: typeof o.seed === 'string' && o.seed !== '' ? o.seed : base.seed,
    result,
    ranAt: typeof o.ranAt === 'string' ? o.ranAt : null,
    basis: typeof o.basis === 'string' ? o.basis : null,
    fixed: o.fixed === true,
    included: strs(o.included),
    ...(o.fp && typeof o.fp === 'object' ? { fp: rec(o.fp) } : {}),
  };
}

/** 一列資料的內容指紋（整列文字）。 */
export function rowFp(s: Pick<Session, 'table'>, id: string): string | null {
  const row = s.table.rows[Number(id)];
  return row ? textFp(row.map((c) => cellText(c)).join('\t')) : null;
}

/** 替優先名單、納入名單補上指紋；已不在兩份名單裡的拿掉。沒有變化時回傳原物件。 */
export function stampCourse(c: CourseState, s: Pick<Session, 'table'>): CourseState {
  const marked = new Set([...c.priority, ...c.included]);
  const fp: Record<string, string> = {};
  let changed = false;
  for (const [k, v] of Object.entries(c.fp ?? {})) {
    if (marked.has(k)) fp[k] = v;
    else changed = true;
  }
  for (const id of marked) {
    if (fp[id] !== undefined) continue;
    const f = rowFp(s, id);
    if (f === null) continue;
    fp[id] = f;
    changed = true;
  }
  return changed ? { ...c, fp } : c;
}

/**
 * 資料列異動後（試算表刪列、排序）把優先名單、納入名單對回原本那一位（#271）：
 * 指紋對不上目前那一列時，找內容相同的另一列（唯一一列才算）；找不到就拿掉，不會指到別人。
 */
export function reconcileCourse(c: CourseState, s: Pick<Session, 'table'>): CourseState {
  if (!c.fp || Object.keys(c.fp).length === 0) return c;
  const byFp = new Map<string, string[]>();
  s.table.rows.forEach((_, i) => {
    const f = rowFp(s, String(i));
    if (f !== null) byFp.set(f, [...(byFp.get(f) ?? []), String(i)]);
  });
  const fp = { ...c.fp };
  let changed = false;
  const fix = (ids: string[]): string[] =>
    ids.flatMap((id) => {
      const want = c.fp?.[id];
      if (want === undefined || rowFp(s, id) === want) return [id];
      changed = true;
      delete fp[id];
      const hit = byFp.get(want);
      if (hit?.length !== 1) return [];
      fp[hit[0]!] = want;
      return [hit[0]!];
    });
  const priority = [...new Set(fix(c.priority))];
  const included = [...new Set(fix(c.included))];
  return changed ? { ...c, priority, included, fp } : c;
}

/** 名單上這一列還是當初那一位（沒有指紋的舊資料照舊信任）。 */
const sameRow = (s: Pick<Session, 'table'>, c: CourseState, id: string): boolean => c.fp?.[id] === undefined || c.fp[id] === rowFp(s, id);
/** 目前仍有效的優先名單與納入名單。 */
export const validPriority = (s: Pick<Session, 'table'>, c: CourseState): string[] => c.priority.filter((id) => sameRow(s, c, id));
export const validIncluded = (s: Pick<Session, 'table'>, c: CourseState): string[] => c.included.filter((id) => sameRow(s, c, id));

/**
 * 合併兩份選課狀態（#270「重試讀取」用）：base 是資料夾裡的檔，newer 是讀不到檔期間在記憶體做的修改。
 * 名額、最低人數、合併逐項以 newer 為準；名單取聯集；分配結果 newer 有就用 newer 的（連同種子與快照）。
 */
export function mergeCourse(base: CourseState, newer: CourseState): CourseState {
  const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];
  const res = newer.result !== null ? newer : base;
  return {
    capacity: { ...base.capacity, ...newer.capacity },
    minSize: { ...base.minSize, ...newer.minSize },
    merges: { ...base.merges, ...newer.merges },
    declined: union(base.declined, newer.declined),
    priority: union(base.priority, newer.priority),
    included: union(base.included, newer.included),
    seed: res.seed,
    result: res.result,
    ranAt: res.ranAt,
    basis: res.basis,
    fixed: res.fixed,
    ...(base.fp || newer.fp ? { fp: { ...(base.fp ?? {}), ...(newer.fp ?? {}) } } : {}),
  };
}

export interface Person {
  id: string;
  /** 班級（表單的班級欄；比對到名單時用名單的班級，#274）。沒有就是空字串。 */
  cls: string;
  seat: string;
  name: string;
}

/** 顯示用：「03 王小明」；有班級時「101-03 王小明」（#274）。 */
export function personLabel(p: Person | undefined): string {
  if (!p) return '';
  const seat = /^\d+$/.test(p.seat) ? p.seat.padStart(2, '0') : p.seat;
  const head = p.cls !== '' && seat !== '' ? `${p.cls}-${seat}` : p.cls !== '' ? p.cls : seat;
  return `${head} ${p.name}`.trim();
}

function colOf(s: Session, role: 'respondentSeat' | 'respondentClassSeat' | 'respondentName' | 'respondentClass'): number | null {
  return s.cols.find((c) => c.role === role)?.index ?? null;
}

/** 志願欄裡出現過的課程選項（原文）與第 1 志願人數，依人數多到少。 */
export function rawOptions(s: Session): { option: string; count: number }[] {
  const cols = prefColumns(s.cols);
  const counts = new Map<string, number>();
  const gone = new Set(s.excluded);
  s.table.rows.forEach((r, i) => {
    if (gone.has(i)) return;
    for (const v of readPrefs(r, cols.map((c) => c.index))) counts.set(v, (counts.get(v) ?? 0) + 1);
  });
  return [...counts].map(([option, count]) => ({ option, count })).sort((a, b) => b.count - a.count || (a.option < b.option ? -1 : 1));
}

/** 套用合併後的課程名。 */
export function mergedName(c: CourseState, option: string): string {
  return c.merges[option] ?? option;
}

/** 課程名對不上的選項：與人數較多的課程名相似，建議合併。已合併或按過「不合併」的不再出現。 */
export function mergeSuggestions(s: Session, c: CourseState): { option: string; into: string }[] {
  const opts = rawOptions(s);
  const out: { option: string; into: string }[] = [];
  const earlier: Course[] = [];
  for (const { option } of opts) {
    if (c.merges[option] === undefined && !c.declined.includes(option) && earlier.length > 0) {
      const m = matchCourseNames([option], earlier)[0];
      if (m?.course) out.push({ option, into: m.course });
    }
    if (c.merges[option] === undefined && !out.some((x) => x.option === option)) earlier.push({ name: option, capacity: 0 });
  }
  return out;
}

/** 目前的課程：合併後的課程名，依第 1 志願人數排序。 */
export function courseNames(s: Session, c: CourseState): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const { option } of rawOptions(s)) {
    const n = mergedName(c, option);
    if (!seen.has(n)) {
      seen.add(n);
      names.push(n);
    }
  }
  return names;
}

export function parseCount(text: string | undefined): number | null {
  const t = (text ?? '').trim();
  if (t === '' || !/^\d+$/.test(t)) return null;
  return Number(t);
}

/** 名額欄打的字（#386）：只把全形轉半形，不刪掉負號或小數點，讓老師看得到打錯。 */
export const countInput = (text: string): string => text.normalize('NFKC');

export interface CapacityImport {
  /** 對到的課程 → 名額文字（只含讀得成整數的）。 */
  capacity: Record<string, string>;
  /** 對到的課程 → 最少開班人數文字（有填才有）。 */
  minSize: Record<string, string>;
  /** 寫法不完全一樣、靠相似度對上的（請老師確認）。 */
  fuzzy: { from: string; to: string }[];
  /** 名額檔裡對不上任何課程的名稱。 */
  unmatched: string[];
  /** 對到課程、但名額不是整數的列。 */
  bad: string[];
  /** 名額檔裡寫了兩次以上的課程。 */
  repeated: string[];
  /** 表單裡有、名額檔沒有（或名額讀不出來）的課程。 */
  missing: string[];
}

const CAP_COURSE = /課程|課名|科目|選修|名稱|course|subject|name/i;
const CAP_MIN = /最少|最低|下限|門檻|開班|min/i;
const CAP_MAX = /名額|上限|容量|人數|capacity|quota|max|seats/i;

/**
 * 名額檔（xlsx／csv 讀成的表）→ 各課名額與最少開班人數（Issue #368）。
 * 欄：課程、名額，可選最少開班人數；欄名猜不到時，第一欄當課程、之後的欄依序當名額與最少人數。
 * 課程名稱用表單選項比對（正規化後相同，或相似度夠高且唯一）；對不上、名額不是整數的都列出來。找不到課程或名額欄回 null。
 */
export function capacityFromTable(table: Table, names: readonly string[]): CapacityImport | null {
  const h = table.headers;
  const find = (re: RegExp, skip: number[]) => h.findIndex((x, i) => !skip.includes(i) && re.test(x.normalize('NFKC')));
  let course = find(CAP_COURSE, []);
  let min = find(CAP_MIN, [course]);
  let cap = find(CAP_MAX, [course, min]);
  let body: readonly (readonly Cell[])[] = table.rows;
  if (course < 0 && cap < 0 && h.length >= 2) {
    // 沒有欄名（第一列就是資料，如「文學與電影,18,8」）：第一欄課程、第二欄名額、第三欄最少人數；第二欄要多半是整數
    const all = [h, ...table.rows];
    if (all.filter((r) => parseCount(cellText(r[1]).normalize('NFKC')) !== null).length * 2 < all.length) return null;
    [course, cap, min] = [0, 1, h.length >= 3 ? 2 : -1];
    body = parseCount(cellText(h[1]).normalize('NFKC')) !== null ? all : table.rows;
  }
  if (course < 0 || cap < 0) return null;
  const rows = body.map((r) => ({ name: cellText(r[course]), cap: cellText(r[cap]).normalize('NFKC'), min: min >= 0 ? cellText(r[min]).normalize('NFKC') : '' })).filter((r) => r.name !== '');
  const courses: Course[] = names.map((name) => ({ name, capacity: 0 }));
  const out: CapacityImport = { capacity: {}, minSize: {}, fuzzy: [], unmatched: [], bad: [], repeated: [], missing: [] };
  /** 課程 → 名額檔裡寫這門課的列（同一個寫法）。 */
  const byCourse = new Map<string, typeof rows>();
  matchCourseNames(
    rows.map((r) => r.name),
    courses,
  ).forEach((m, i) => {
    const row = rows[i]!;
    const same = m.course === null ? undefined : byCourse.get(m.course);
    // 對不上，或另一種寫法也像這門課（可能是別門課）：列為對不上
    if (m.course === null || (same && normalizeTitle(same[0]!.name) !== normalizeTitle(row.name))) out.unmatched.push(row.name);
    else if (same) same.push(row);
    else {
      byCourse.set(m.course, [row]);
      if (m.fuzzy && normalizeTitle(m.option) !== normalizeTitle(m.course)) out.fuzzy.push({ from: row.name, to: m.course });
    }
  });
  for (const [course, same] of byCourse) {
    if (same.length > 1) out.repeated.push(course);
    // 寫了兩次以上：用第一個讀得成整數的那一列（#442）
    const row = same.find((r) => parseCount(r.cap) !== null);
    if (!row) {
      out.bad.push(course);
      continue;
    }
    out.capacity[course] = String(parseCount(row.cap));
    if (parseCount(row.min) !== null) out.minSize[course] = String(parseCount(row.min));
  }
  out.missing = names.filter((n) => out.capacity[n] === undefined);
  return out;
}

export function courseList(s: Session, c: CourseState): Course[] {
  return courseNames(s, c).map((name) => {
    const min = parseCount(c.minSize[name]);
    return { name, capacity: parseCount(c.capacity[name]) ?? 0, ...(min !== null && min > 0 ? { minSize: min } : {}) };
  });
}

/** 不在名單上、而且老師還沒按「納入」的填答者（資料列索引）；沒有名單時是空集合。 */
export function outsideIds(s: Session, c: CourseState): Set<string> {
  const inc = new Set(validIncluded(s, c));
  return new Set((rosterComparison(s)?.unknown ?? []).map((u) => String(u.id)).filter((id) => !inc.has(id)));
}

/** 不在名單上、但老師已按「納入」的人數。 */
export function includedCount(s: Session, c: CourseState): number {
  const inc = new Set(validIncluded(s, c));
  return (rosterComparison(s)?.unknown ?? []).filter((u) => inc.has(String(u.id))).length;
}

export interface Applicants {
  list: Applicant[];
  people: Map<string, Person>;
}

/**
 * 每位填答者（排除資料檢查排除的列）與其志願；志願套用合併。
 * 選課頁同一次繪製會從多處（規則、名單、結果、摘要、是否過期）呼叫，每次都掃整張回覆表；
 * 這裡依「真正用到的欄位」記住上一次的結果（#321）。回傳值是共用的，呼叫端不可修改。
 */
export function courseApplicants(s: Session, c: CourseState): Applicants {
  const deps = applicantDeps(s, c);
  const hit = applicantCache.get(s);
  if (hit && hit.deps.length === deps.length && hit.deps.every((d, i) => d === deps[i])) return hit.value;
  const value = computeApplicants(s, c);
  applicantCache.set(s, { deps, value });
  return value;
}

const applicantCache = new WeakMap<Session, { deps: unknown[]; value: Applicants }>();
const applicantDeps = (s: Session, c: CourseState): unknown[] => [s.table, s.cols, s.excluded, s.kind, s.rosterRows, s.resolutions, c.priority, c.merges, c.included];
/** 測試用：實際掃表的次數。 */
export const applicantStats = { computed: 0 };

function computeApplicants(s: Session, c: CourseState): Applicants {
  applicantStats.computed++;
  const cols = prefColumns(s.cols).map((x) => x.index);
  const seatCol = colOf(s, 'respondentSeat');
  // 沒有單獨的座號欄、只有「班級座號」合一欄時，取末兩碼當座號（Issue #357）
  const classSeatCol = seatCol === null ? colOf(s, 'respondentClassSeat') : null;
  const nameCol = colOf(s, 'respondentName');
  const clsCol = colOf(s, 'respondentClass');
  const rosterCls = new Map<string, string>();
  for (const r of rosterComparison(s)?.results ?? []) if (r.match.student) rosterCls.set(String(r.id), r.match.student.class);
  const gone = new Set(s.excluded);
  const pri = new Set(validPriority(s, c));
  const outside = outsideIds(s, c);
  const list: Applicant[] = [];
  const people = new Map<string, Person>();
  s.table.rows.forEach((r, i) => {
    if (gone.has(i) || outside.has(String(i))) return;
    const id = String(i);
    const prefs = readPrefSlots(r, cols).map((v) => (v === '' ? v : mergedName(c, v)));
    while (prefs.length > 0 && prefs[prefs.length - 1] === '') prefs.pop();
    list.push({ id, prefs, ...(pri.has(id) ? { priority: true } : {}) });
    const cls = rosterCls.get(id) || (clsCol !== null ? cellText(r[clsCol]) : classSeatCol !== null ? String(splitClassSeat(r[classSeatCol])?.class ?? '') : '');
    const seat = seatCol !== null ? cellText(r[seatCol]) : classSeatCol !== null ? String(splitClassSeat(r[classSeatCol])?.seat ?? '') : '';
    people.set(id, { id, cls, seat, name: nameCol === null ? '' : cellText(r[nameCol]) });
  });
  // 排序：班級 → 座號 → 姓名（跨班選修時同號的人不會穿插，#274）
  const num = (p: Person) => (/^\d+$/.test(p.seat) ? Number(p.seat) : Number.POSITIVE_INFINITY);
  const byCls = (a: Person, b: Person) => (a.cls === b.cls ? 0 : a.cls === '' ? 1 : b.cls === '' ? -1 : a.cls.localeCompare(b.cls, 'zh-Hant', { numeric: true }));
  list.sort((a, b) => {
    const pa = people.get(a.id) as Person;
    const pb = people.get(b.id) as Person;
    return byCls(pa, pb) || num(pa) - num(pb) || pa.name.localeCompare(pb.name, 'zh-Hant') || Number(a.id) - Number(b.id);
  });
  return { list, people };
}

export interface CourseIssues {
  /** 沒有任何志願欄 */
  noPrefCols: boolean;
  /** 還有課程名額沒填 */
  missing: string[];
  /** 名額或最少人數填了但不是 0 以上整數的課程。 */
  invalid: string[];
  /** 名額全為 0 或沒填 */
  allZero: boolean;
  /** 總名額少於填答人數時差幾人 */
  shortfall: number;
  /** 最少開班大於名額的課程 */
  minOverCap: string[];
  total: number;
  totalCap: number;
}

export function courseIssues(s: Session, c: CourseState): CourseIssues {
  const names = courseNames(s, c);
  const missing = names.filter((n) => parseCount(c.capacity[n]) === null);
  const caps = names.map((n) => parseCount(c.capacity[n]) ?? 0);
  const totalCap = caps.reduce((a, b) => a + b, 0);
  const total = courseApplicants(s, c).list.length;
  return {
    noPrefCols: prefColumns(s.cols).length === 0,
    missing,
    invalid: names.filter((n) => [c.capacity[n], c.minSize[n]].some((v) => (v ?? '').trim() !== '' && parseCount(v) === null)),
    allZero: totalCap === 0,
    shortfall: Math.max(0, total - totalCap),
    minOverCap: names.filter((n) => {
      const m = parseCount(c.minSize[n]);
      return m !== null && m > (parseCount(c.capacity[n]) ?? 0);
    }),
    total,
    totalCap,
  };
}

/** 能不能按「開始分配」，不能的話一句原因。 */
export function cannotRun(i: CourseIssues): string | null {
  if (i.noPrefCols) return extra().course.noPref;
  if (i.invalid.length > 0) return extra().course.badNumber;
  if (i.missing.length > 0) return extra().course.missing(i.missing.length);
  if (i.allZero) return extra().course.allZero;
  if (i.minOverCap.length > 0) return extra().course.minOver;
  return null;
}

export function runAllocation(s: Session, c: CourseState): CourseState {
  const { list } = courseApplicants(s, c);
  const r = allocate(list, courseList(s, c), c.seed);
  return { ...c, result: r.assignments, ranAt: new Date().toISOString(), basis: allocationBasis(s, c) };
}

/** 影響分配結果的輸入快照：各課程名額、優先名單、每人（合併後）志願。最少人數不影響分配，不列入。 */
export function allocationBasis(s: Session, c: CourseState): string {
  const { list } = courseApplicants(s, c);
  return JSON.stringify([
    courseList(s, c).map((x) => [x.name, x.capacity]),
    list.map((a) => [a.id, a.priority === true, a.prefs]),
  ]);
}

export function moveTo(s: Session, c: CourseState, id: string, course: string | null): CourseState {
  if (!c.result) return c;
  const { list } = courseApplicants(s, c);
  return { ...c, result: moveApplicant(c.result, list, id, course, courseList(s, c)) };
}

export function courseSummary(s: Session, c: CourseState): AllocationSummary | null {
  if (!c.result) return null;
  return summarize(c.result, courseApplicants(s, c).list, courseList(s, c));
}

/** 結果是否還對得上目前的資料（新增了回覆，或改了名額、優先名單、合併、志願後要重新分配）。 */
export function resultStale(s: Session, c: CourseState): boolean {
  if (!c.result) return false;
  const ids = new Set(courseApplicants(s, c).list.map((a) => a.id));
  if (c.result.length !== ids.size || c.result.some((a) => !ids.has(a.id))) return true;
  return c.basis !== null && c.basis !== allocationBasis(s, c);
}

/** 一門課的學生（座號小到大）；null＝待安排。 */
export function studentsOf(c: CourseState, course: string | null): Assignment[] {
  return (c.result ?? []).filter((a) => a.course === course);
}

/** 台北時間的「2026/11/01 14:20」；沒有時間回傳空字串。 */
export const stampTaipei = (iso: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  const t = new Date(d.getTime() + 8 * 3600 * 1000); // 台北時間
  const p = (n: number) => String(n).padStart(2, '0');
  return `${t.getUTCFullYear()}/${p(t.getUTCMonth() + 1)}/${p(t.getUTCDate())} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`;
};

