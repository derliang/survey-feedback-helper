import { type Cell, levenshtein, normalizeClass, normalizeName, normalizeSeat } from './text';

/** 名單上的一位學生。明細一律輸出「班級、座號、姓名」三欄（R-013）。 */
export interface Student {
  class: string;
  seat: number;
  name: string;
}

/** 問卷裡填的一個人：三欄都可能缺或寫錯。 */
export interface PersonRef {
  class?: Cell;
  seat?: Cell;
  name?: Cell;
  /** 表單收集的電子郵件（只有填寫者有）；有的話是最可靠的身分鍵（Issue #257）。 */
  email?: Cell;
}

/**
 * 「班級座號」合成一格（Issue #357）：5 碼「30105」＝301 班 5 號，6 碼取前 4 碼為班級，4 碼「3105」取前 2 碼為班級。
 * 看不出來（不是 4～6 碼數字）回傳 null，由呼叫端維持原樣。
 */
export function splitClassSeat(c: Cell | undefined): { class: string; seat: number } | null {
  const t = (typeof c === 'number' ? String(c) : String(c ?? '')).normalize('NFKC').replace(/[\s\-_.]/g, '');
  const m = /^([0-9]{2,4})([0-9]{2})$/.exec(t);
  if (!m) return null;
  const seat = Number(m[2]);
  return seat >= 1 ? { class: m[1] as string, seat } : null;
}

export interface RosterProblem {
  kind: 'duplicateSeat' | 'duplicateName' | 'badSeat' | 'blankName';
  /** 對應輸入列（從 0 起算）。 */
  rows: number[];
}

/** 由原始名單列建立名單，並回報名單本身的問題（同班座號重複、同班同名、座號無效、姓名空白）。 */
export function buildRoster(input: readonly PersonRef[]): { students: Student[]; problems: RosterProblem[] } {
  const students: Student[] = [];
  const problems: RosterProblem[] = [];
  const seatSeen = new Map<string, number[]>();
  const nameSeen = new Map<string, number[]>();
  input.forEach((p, i) => {
    const name = normalizeName(p.name);
    const seat = normalizeSeat(p.seat);
    const cls = normalizeClass(p.class);
    if (name === '') {
      problems.push({ kind: 'blankName', rows: [i] });
      return;
    }
    if (seat === null) {
      problems.push({ kind: 'badSeat', rows: [i] });
      return;
    }
    students.push({ class: cls, seat, name });
    const sk = `${cls}|${seat}`;
    const nk = `${cls}|${name}`;
    seatSeen.set(sk, [...(seatSeen.get(sk) ?? []), i]);
    nameSeen.set(nk, [...(nameSeen.get(nk) ?? []), i]);
  });
  for (const rows of seatSeen.values()) if (rows.length > 1) problems.push({ kind: 'duplicateSeat', rows });
  for (const rows of nameSeen.values()) if (rows.length > 1) problems.push({ kind: 'duplicateName', rows });
  return { students, problems };
}

export type MatchStatus =
  /** 姓名（與座號，若有填）都對得上。 */
  | 'ok'
  /** 姓名在名單上，但填的座號與名單不同。 */
  | 'seatMismatch'
  /** 填的班級不在名單上，改用全名單才對到這個人（Issue #244）：請老師確認。 */
  | 'classMismatch'
  /** 姓名不在名單上（冒名或打錯字）；suggestion 為最接近的人。 */
  | 'unknownName'
  /** 姓名對到多位（混班同名），無法判斷。 */
  | 'ambiguous'
  /** 沒填姓名但座號對得到唯一一人。 */
  | 'seatOnly'
  /** 姓名與座號都沒填。 */
  | 'blank';

export interface PersonMatch {
  status: MatchStatus;
  student: Student | null;
  suggestion: Student | null;
}

function nearest(candidates: readonly Student[], name: string): Student | null {
  let best: Student | null = null;
  let bestD = Infinity;
  for (const s of candidates) {
    const d = levenshtein(s.name, name);
    if (d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best !== null && bestD <= 1 ? best : null;
}

const CN_DIGIT: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

/** 國字或阿拉伯數字（到九十九）轉數字；看不懂回傳 null。 */
function smallNumber(t: string): number | null {
  if (/^[0-9]+$/.test(t)) return Number(t);
  const m = /^([一二三四五六七八九])?(十)?([一二三四五六七八九])?$/.exec(t);
  if (!m || t === '') return null;
  const [, tens, ten, ones] = m;
  if (ten === undefined) return tens !== undefined && ones === undefined ? (CN_DIGIT[tens] as number) : null;
  return (tens === undefined ? 1 : (CN_DIGIT[tens] as number)) * 10 + (ones === undefined ? 0 : (CN_DIGIT[ones] as number));
}

/**
 * 名單比對用的班級寫法統一（Issue #244）：去掉結尾的「班」，「三年一班」「3年1班」改成「301」。
 * 這條規則可能因校而異，所以只用在名單比對；統計的比對鍵（personKey）不受影響。
 */
export function rosterClassKey(v: Cell | undefined): string {
  const c = normalizeClass(v);
  const m = /^(?:高|國)?([一二三四五六七八九0-9])年(?:級)?([一二三四五六七八九十0-9]{1,3})班?$/.exec(c);
  if (m) {
    const y = smallNumber(m[1] as string);
    const k = smallNumber(m[2] as string);
    if (y !== null && k !== null) return `${y}${String(k).padStart(2, '0')}`;
  }
  return c.replace(/班$/, '');
}

/**
 * 把問卷裡的一個人對到名單。有填班級時只在該班比對（名單上沒寫班級的學生不分班）；姓名優先於座號。
 * 填的班級名單上沒有時，改用全名單比對，對到的人標 classMismatch 請老師確認（Issue #244）。
 */
export function matchPerson(roster: readonly Student[], ref: PersonRef): PersonMatch {
  let name = normalizeName(ref.name);
  let seat = normalizeSeat(ref.seat);
  const cls = rosterClassKey(ref.class);
  // 填寫者把「座號＋姓名」連寫在姓名欄（如「12乙生」「5號王小明」）：拆成座號與姓名（Issue #207）。
  const glued = /^(\d{1,3})號?[.、\-:：]?(\D.*)$/.exec(name);
  if (glued) {
    name = glued[2] as string;
    if (seat === null) seat = Number(glued[1]) >= 1 ? Number(glued[1]) : null;
  }
  let pool = cls === '' ? roster : roster.filter((s) => s.class === '' || rosterClassKey(s.class) === cls);
  const classFallback = cls !== '' && pool.length === 0;
  if (classFallback) pool = roster;

  if (name === '' && seat === null) return { status: 'blank', student: null, suggestion: null };

  if (name === '') {
    // 班級對不上時，只有座號分不出是哪一班的誰
    const holders = classFallback ? [] : pool.filter((s) => s.seat === seat);
    if (holders.length === 1) return { status: 'seatOnly', student: holders[0] as Student, suggestion: null };
    return { status: holders.length > 1 ? 'ambiguous' : 'unknownName', student: null, suggestion: null };
  }

  const byName = pool.filter((s) => s.name === name);
  if (byName.length === 1) {
    const s = byName[0] as Student;
    const status: MatchStatus = classFallback ? 'classMismatch' : seat !== null && seat !== s.seat ? 'seatMismatch' : 'ok';
    return { status, student: s, suggestion: null };
  }
  if (byName.length > 1) {
    const withSeat = seat === null ? [] : byName.filter((s) => s.seat === seat);
    if (withSeat.length === 1) return { status: classFallback ? 'classMismatch' : 'ok', student: withSeat[0] as Student, suggestion: null };
    return { status: 'ambiguous', student: null, suggestion: null };
  }
  const holder = seat === null || classFallback ? [] : pool.filter((s) => s.seat === seat);
  const suggestion = nearest(pool, name) ?? (holder.length === 1 ? (holder[0] as Student) : null);
  return { status: 'unknownName', student: null, suggestion };
}

export interface RosterEntry {
  /** 回覆的識別（通常是資料列索引）。 */
  id: number | string;
  person: PersonRef;
  /**
   * 判斷「重複」的附加分組：有給時，同一位學生只有「分組相同」的多份才算重複
   * （報告回饋：同一填寫者對不同被評者本來就會填多份，分組用被評者；Issue #147）。
   * 沒給（undefined）時，同一位學生出現多份就算重複。
   */
  dupGroup?: string | null;
}

export interface RosterComparison {
  results: { id: number | string; match: PersonMatch }[];
  /** 名單上有、問卷沒有（誰沒填）。 */
  missing: Student[];
  /** 同一位學生出現在多份回覆。 */
  duplicates: { student: Student; ids: (number | string)[] }[];
  /** 姓名不在名單（冒名或打錯字）。 */
  unknown: { id: number | string; match: PersonMatch }[];
  /** 姓名對得上、座號對不上。 */
  seatMismatches: { id: number | string; match: PersonMatch }[];
  /** 填的班級名單上沒有，改用全名單才對到人（Issue #244）。 */
  classMismatches: { id: number | string; match: PersonMatch }[];
  ambiguous: (number | string)[];
  blank: (number | string)[];
}

/** 名單對照：誰沒填、重複、冒名、座號姓名對不上。 */
export function compareRoster(roster: readonly Student[], entries: readonly RosterEntry[]): RosterComparison {
  const results = entries.map((e) => ({ id: e.id, match: matchPerson(roster, e.person) }));
  const seen = new Map<Student, (number | string)[]>();
  const groupOf = new Map(entries.map((e) => [e.id, e.dupGroup] as const));
  const grouped = entries.some((e) => e.dupGroup !== undefined);
  const dupSeen = new Map<string, { student: Student; ids: (number | string)[] }>();
  const studentNo = new Map<Student, number>();
  for (const r of results) {
    const { status, student } = r.match;
    if (student !== null && (status === 'ok' || status === 'seatMismatch' || status === 'classMismatch' || status === 'seatOnly')) {
      seen.set(student, [...(seen.get(student) ?? []), r.id]);
      const g = groupOf.get(r.id);
      if (g !== undefined && g !== null) {
        if (!studentNo.has(student)) studentNo.set(student, studentNo.size);
        const k = `${studentNo.get(student)}\u0000${g}`;
        const cur = dupSeen.get(k) ?? { student, ids: [] };
        cur.ids.push(r.id);
        dupSeen.set(k, cur);
      }
    }
  }
  return {
    results,
    missing: roster.filter((s) => !seen.has(s)),
    duplicates: grouped
      ? [...dupSeen.values()].filter((d) => d.ids.length > 1)
      : [...seen].filter(([, ids]) => ids.length > 1).map(([student, ids]) => ({ student, ids })),
    unknown: results.filter((r) => r.match.status === 'unknownName'),
    seatMismatches: results.filter((r) => r.match.status === 'seatMismatch'),
    classMismatches: results.filter((r) => r.match.status === 'classMismatch'),
    ambiguous: results.filter((r) => r.match.status === 'ambiguous').map((r) => r.id),
    blank: results.filter((r) => r.match.status === 'blank').map((r) => r.id),
  };
}
