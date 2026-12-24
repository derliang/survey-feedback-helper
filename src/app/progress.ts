import { type CheckReport, type PersonRef, type RosterComparison, type Student, compareRoster, personKey, runChecks } from '../core';
import { buildCheckRecords, countToConfirm, mappingProblems, pendingCols, personRefs, scaleDoubt } from './columns';
import { rosterFromRows } from './roster-input';
import type { Session } from './store';
import type { AnalysisInput } from './analysis';
import { extra } from '../ui/strings-extra';

export type ItemState = 'done' | 'todo' | 'attention' | 'locked' | 'optional';

export interface PrepItem {
  key: 'type' | 'mapping' | 'roster' | 'check';
  state: ItemState;
  /** 鎖住時寫出缺什麼；其他狀態是一句狀態說明。 */
  note: string;
}

/**
 * 依 Session 快取純函式的結果（Issue #264：資料檢查頁每次重繪、其他頁的 pendingChecks 都會整份重算）。
 * Session 由 setSession 整個換新，但測試等處會直接換掉某個欄位，所以另外比對用到的欄位是否仍是同一個物件。
 */
function memoBySession<S extends object, T>(fn: (s: S) => T, deps: (s: S) => readonly unknown[]): (s: S) => T {
  const cache = new WeakMap<S, { deps: readonly unknown[]; value: T }>();
  return (s) => {
    const d = deps(s);
    const hit = cache.get(s);
    if (hit && hit.deps.length === d.length && hit.deps.every((x, i) => x === d[i])) return hit.value;
    const value = fn(s);
    cache.set(s, { deps: d, value });
    return value;
  };
}

const identityDeps = (s: AnalysisInput): readonly unknown[] => [s.table, s.cols, s.excluded, s.resolutions, s.rosterRows, s.kind];

export function rosterStudents(s: Pick<Session, 'rosterRows'>): Student[] {
  return s.rosterRows ? rosterFromRows(s.rosterRows).students : [];
}

/** 老師在名單對照按「是同一人」的列 → 名單上那位學生（Issue #117：統計與資料檢查也要用）。 */
function acceptedStudents(s: AnalysisInput, students: Student[]): Map<number, Student> {
  const accepted = new Map<number, Student>();
  if (students.length === 0 || Object.keys(s.resolutions).length === 0) return accepted;
  const refs = personRefs(s.table, s.cols, 'respondent');
  const entries = refs.map((person, id) => ({ id, person })).filter((e) => !s.excluded.includes(e.id));
  for (const r of compareRoster(students, entries).results) {
    const target = r.match.student ?? r.match.suggestion;
    if (s.resolutions[r.id as number] === 'accept' && target) accepted.set(r.id as number, target);
  }
  return accepted;
}

/**
 * 填寫者身分：照問卷填的，但老師確認過「是同一人」的列改用名單上那位的班級、座號、姓名。
 * 統計（票選去重、自投、互評自評判斷）與資料檢查都用它；原始資料表不動，「復原」後自動還原。
 */
export const respondentRefs: (s: AnalysisInput) => PersonRef[] = memoBySession(respondentRefsOf, identityDeps);

function respondentRefsOf(s: AnalysisInput): PersonRef[] {
  const refs = personRefs(s.table, s.cols, 'respondent');
  const accepted = acceptedStudents(s, rosterStudents(s));
  return refs.map((p, i) => {
    const st = accepted.get(i);
    return st ? { ...p, class: st.class, seat: st.seat, name: st.name } : p;
  });
}

export const rosterComparison: (s: Session) => RosterComparison | null = memoBySession(rosterComparisonOf, identityDeps);

function rosterComparisonOf(s: Session): RosterComparison | null {
  const students = rosterStudents(s);
  if (students.length === 0) return null;
  const refs = personRefs(s.table, s.cols, 'respondent');
  // 報告回饋：同一填寫者對不同被評者本來就會填多份，只有「同填寫者＋同被評者」才算重複（Issue #147）
  const targets = s.kind === 'feedback' ? personRefs(s.table, s.cols, 'target') : null;
  const entries = refs
    .map((person, id) => ({ id, person, ...(targets ? { dupGroup: personKey(targets[id]) ?? `#${id}` } : {}) }))
    .filter((e) => !s.excluded.includes(e.id));
  const first = compareRoster(students, entries);
  // 老師按「是同一人」的列，改用名單上那位的資料再比一次
  const accepted = acceptedStudents(s, students);
  if (accepted.size === 0) return first;
  return compareRoster(
    students,
    entries.map((e) => {
      const st = accepted.get(e.id);
      return st ? { ...e, person: { class: st.class, seat: st.seat, name: st.name } } : e;
    }),
  );
}

export const checkReport: (s: Session) => CheckReport = memoBySession(checkReportOf, (s) => [...identityDeps(s), s.titleMerges, s.scale, s.scaleLabels]);

function checkReportOf(s: Session): CheckReport {
  const resolved = respondentRefs(s);
  const records = buildCheckRecords(s.table, s.cols)
    .filter((r) => !s.excluded.includes(r.id))
    .map((r) => ({ ...r, respondent: resolved[r.id] ?? r.respondent }))
    .map((r) => {
      const title = typeof r.bookTitle === 'string' ? r.bookTitle.trim() : '';
      const merged = s.titleMerges[title];
      return merged === undefined ? r : { ...r, bookTitle: merged };
    });
  return runChecks(records, { withTarget: s.kind === 'feedback', scale: s.scale, scaleLabels: s.scaleLabels ?? null });
}

export type CheckKey = 'duplicates' | 'timestamps' | 'scores' | 'blanks' | 'titles' | 'targets';

export function checkCounts(r: CheckReport): Record<CheckKey, number> {
  return {
    duplicates: r.duplicates.length,
    timestamps: r.badTimestamps.length,
    scores: r.invalidScores.length,
    blanks: r.blanks.length,
    titles: r.titleClusters.length,
    targets: r.singleTargets.length,
  };
}

/** 這份問卷實際會跑的檢查（沒有對應欄位的不算，資料檢查頁的「其餘 N 項」用）。 */
export function applicableChecks(s: Session): CheckKey[] {
  const has = (role: string) => s.cols.some((c) => c.role === role);
  const on: Record<CheckKey, boolean> = {
    duplicates: true,
    timestamps: has('timestamp'),
    scores: has('score') && !!s.scale,
    blanks: has('score') || has('choice'),
    titles: has('bookTitle'),
    targets: s.kind === 'feedback',
  };
  const counts = checkCounts(checkReport(s));
  return (Object.keys(on) as CheckKey[]).filter((k) => on[k] || counts[k] > 0);
}

/** 有問題而且老師還沒處理或忽略的類別。 */
export function pendingChecks(s: Session): CheckKey[] {
  const counts = checkCounts(checkReport(s));
  return (Object.keys(counts) as CheckKey[]).filter((k) => counts[k] > 0 && !s.checkHandled.includes(k));
}

/** 名單對照要老師看的筆數（座號對不上、班級對不上、不在名單、同名分不出）。 */
export function rosterToConfirm(s: Session): number {
  const c = rosterComparison(s);
  return c ? c.unknown.length + c.seatMismatches.length + c.classMismatches.length + c.ambiguous.length : 0;
}

/** 量表有疑慮、老師還沒確認。 */
export function scaleUnconfirmed(s: Session): boolean {
  return !s.scaleConfirmed && scaleDoubt(s.table, s.cols) !== null;
}

export function mappingReady(s: Session): boolean {
  return s.mappingConfirmed && mappingProblems(s.kind, s.cols).length === 0 && pendingCols(s.cols).length === 0 && !scaleUnconfirmed(s);
}

export function prepItems(s: Session): PrepItem[] {
  const mappingOk = mappingReady(s);
  const front = s.kindConfirmed && mappingOk;
  const X = extra().progress;
  const locked = X.locked;
  const toConfirm = countToConfirm(s.cols);
  const problems = mappingProblems(s.kind, s.cols);
  const pend = pendingCols(s.cols).length;
  const students = rosterStudents(s);
  const rosterDone = students.length > 0 || s.rosterSkipped;
  const pending = pendingChecks(s).length;
  return [
    {
      key: 'type',
      state: s.kindConfirmed ? 'done' : 'todo',
      note: s.kindConfirmed ? X.kindDone : X.kindTodo,
    },
    {
      key: 'mapping',
      state: mappingOk ? 'done' : !s.kindConfirmed ? 'locked' : 'attention',
      note: !s.kindConfirmed
        ? X.mappingKind
        : problems.length > 0
          ? problems[0]!
          : pend > 0
            ? X.mappingPending(s.cols.length, pend)
            : scaleUnconfirmed(s)
              ? X.mappingScale
              : mappingOk
            ? X.mappingOk(s.cols.length)
            : X.mappingSome(s.cols.length, toConfirm),
    },
    {
      key: 'roster',
      state: !front ? 'locked' : rosterDone ? 'done' : 'optional',
      note: !front
        ? `${locked}${X.rosterLocked}`
        : students.length > 0
          ? X.rosterCount(students.length, rosterToConfirm(s))
          : s.rosterSkipped
            ? X.rosterSkipped
            : X.rosterOptional,
    },
    {
      key: 'check',
      state: !front ? 'locked' : pending === 0 ? 'done' : 'attention',
      note: !front ? `${locked}${X.checkLocked}` : pending === 0 ? X.checkNone : X.checkPending(pending),
    },
  ];
}

export function doneCount(items: PrepItem[]): number {
  return items.filter((i) => i.state === 'done').length;
}

/** 欄位對應完成就能看統計；名單與檢查之後再做也可以。 */
export function canGoStats(s: Session): boolean {
  return s.kindConfirmed && mappingReady(s);
}
