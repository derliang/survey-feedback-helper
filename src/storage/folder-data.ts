import { type Student, sanitizeScaleLabels, sanitizeThemes } from '../core';
import { DEFAULT_VOTE_RULES, type VoteRules } from '../core/vote-rules';
import type { CandidateChoice, FolderData, PhraseCategory, SavedRoster, SavedStats, SavedStatsCol, SavedSurvey, SurveyKind } from './types';
import { parseJsonText } from './json';

/** 資料夾裡存設定與名單的檔名；副檔名 .sfh 為「設定檔」，內容是 JSON。 */
export const SETTINGS_FILE = '問卷小幫手設定.sfh';

export function emptyFolderData(): FolderData {
  return { version: 1, surveys: [], rosters: [] };
}

const KINDS: SurveyKind[] = ['vote', 'opinion', 'feedback', 'course'];

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function parseSurvey(v: unknown): SavedSurvey | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !Array.isArray(o.headers)) return null;
  const mapping: Record<string, string[]> = {};
  if (typeof o.mapping === 'object' && o.mapping !== null) {
    for (const [role, titles] of Object.entries(o.mapping)) {
      if (Array.isArray(titles)) mapping[role] = titles.filter((t): t is string => typeof t === 'string');
    }
  }
  const labels: Record<string, string> = {};
  if (typeof o.labels === 'object' && o.labels !== null) {
    for (const [k, l] of Object.entries(o.labels)) if (typeof l === 'string') labels[k] = l;
  }
  const stats = parseStats(o.stats);
  const scale = o.scale as { min?: unknown; max?: unknown } | undefined;
  return {
    id: o.id,
    name: str(o.name, '未命名問卷'),
    kind: KINDS.includes(o.kind as SurveyKind) ? (o.kind as SurveyKind) : 'opinion',
    sourceLabel: str(o.sourceLabel, 'Excel 檔'),
    headers: o.headers.filter((h): h is string => typeof h === 'string'),
    mapping,
    labels,
    ...(sanitizeScaleLabels(o.scaleLabels) ? { scaleLabels: sanitizeScaleLabels(o.scaleLabels) as { value: number; label: string }[] } : {}),
    ...(sanitizeThemes(o.themes).length > 0 ? { themes: sanitizeThemes(o.themes) } : {}),
    scale: { min: typeof scale?.min === 'number' ? scale.min : 1, max: typeof scale?.max === 'number' ? scale.max : 5 },
    lastUsed: str(o.lastUsed),
    rowCount: typeof o.rowCount === 'number' ? o.rowCount : 0,
    rosterId: typeof o.rosterId === 'string' ? o.rosterId : null,
    ...(stats ? { stats } : {}),
  };
}

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const count = (v: unknown, min: number, max: number): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : undefined);

const RULE_VALUES: { [K in keyof VoteRules]: readonly VoteRules[K][] } = {
  multi: ['last', 'first', 'none', 'all'],
  self: ['count', 'excludePick', 'excludeBallot'],
  time: ['keep', 'exclude'],
  oneVote: [true, false],
  alternates: [0, 1, 2],
  tie: ['draw', 'manual'],
};

function parseStatsCol(v: unknown): SavedStatsCol | null {
  const o = obj(v);
  if (typeof o.header !== 'string') return null;
  const seats = count(o.seats, 1, 20);
  const tie = strs(o.tie);
  const c = obj(o.candidates);
  const mode = (['roster', 'list', 'text'] as const).find((m) => m === c.mode);
  const candidates: CandidateChoice | undefined = mode && { mode, ...(Array.isArray(c.list) ? { list: strs(c.list) } : {}) };
  return {
    header: o.header,
    nth: count(o.nth, 0, Infinity) ?? 0,
    ...(o.reversed === true ? { reversed: true } : {}),
    ...(typeof o.multi === 'boolean' ? { multi: o.multi } : {}),
    ...(seats !== undefined ? { seats } : {}),
    ...(tie.length > 0 ? { tie } : {}),
    ...(candidates ? { candidates } : {}),
  };
}

/** 統計設定（DESIGN 5.50）：看不懂的項目略過、退回預設值，不讓整份設定檔打不開。 */
function parseStats(v: unknown): SavedStats | undefined {
  const o = obj(v);
  if (typeof o.savedAt !== 'string') return undefined;
  const trim = count(o.trim, 1, 1);
  const rules = obj(o.voteRules);
  const voteRules = { ...DEFAULT_VOTE_RULES } as Record<string, unknown>;
  for (const [k, allowed] of Object.entries(RULE_VALUES)) if ((allowed as readonly unknown[]).includes(rules[k])) voteRules[k] = rules[k];
  const guard: NonNullable<SavedStats['guard']> = {};
  for (const k of ['multi', 'self', 'time', 'blank'] as const) if (Array.isArray(obj(o.guard)[k])) guard[k] = strs(obj(o.guard)[k]);
  const ballots = (Array.isArray(o.ballots) ? o.ballots : []).map(obj).flatMap((b) => (typeof b.fp === 'string' && typeof b.include === 'boolean' ? [{ fp: b.fp, nth: count(b.nth, 0, Infinity) ?? 0, include: b.include }] : []));
  const cols = (Array.isArray(o.cols) ? o.cols : []).map(parseStatsCol).filter((c): c is SavedStatsCol => c !== null);
  return {
    savedAt: o.savedAt,
    ...(trim !== undefined ? { trim } : {}),
    ...(typeof o.seed === 'string' && o.seed !== '' ? { seed: o.seed } : {}),
    ...(o.voteRules !== undefined ? { voteRules: voteRules as unknown as VoteRules } : {}),
    ...(typeof o.data === 'string' ? { data: o.data } : {}),
    ...(Object.keys(guard).length > 0 ? { guard } : {}),
    ...(ballots.length > 0 ? { ballots } : {}),
    ...(cols.length > 0 ? { cols } : {}),
  };
}

function parseRoster(v: unknown): SavedRoster | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !Array.isArray(o.students)) return null;
  const students: Student[] = [];
  for (const s of o.students) {
    if (typeof s !== 'object' || s === null) continue;
    const r = s as Record<string, unknown>;
    if (typeof r.name === 'string' && typeof r.seat === 'number') {
      students.push({ class: str(r.class), seat: r.seat, name: r.name });
    }
  }
  return { id: o.id, name: str(o.name, '名單'), students };
}

/** 讀設定檔文字；格式不對時丟出錯誤（呼叫端顯示「這不是設定檔」）。 */
export function parseFolderData(text: string): FolderData {
  const raw: unknown = parseJsonText(text);
  if (typeof raw !== 'object' || raw === null || (raw as { version?: unknown }).version !== 1) {
    throw new Error('not a settings file');
  }
  const o = raw as { surveys?: unknown; rosters?: unknown };
  const surveys = (Array.isArray(o.surveys) ? o.surveys : []).map(parseSurvey).filter((x): x is SavedSurvey => x !== null);
  const rosters = (Array.isArray(o.rosters) ? o.rosters : []).map(parseRoster).filter((x): x is SavedRoster => x !== null);
  const phrases = parsePhrases((raw as { phrases?: unknown }).phrases);
  return phrases ? { version: 1, surveys, rosters, phrases } : { version: 1, surveys, rosters };
}

function parsePhrases(v: unknown): PhraseCategory[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: PhraseCategory[] = [];
  for (const c of v) {
    if (typeof c !== 'object' || c === null) continue;
    const o = c as Record<string, unknown>;
    if (typeof o.id !== 'string' || typeof o.name !== 'string' || !Array.isArray(o.phrases)) continue;
    const phrases = o.phrases
      .filter((p): p is { title: string; text: string } => typeof p === 'object' && p !== null && typeof (p as { text?: unknown }).text === 'string')
      .map((p) => ({ title: typeof p.title === 'string' ? p.title : p.text.slice(0, 6), text: p.text }));
    out.push({ id: o.id, name: o.name, phrases });
  }
  return out;
}

export function serializeFolderData(data: FolderData): string {
  return JSON.stringify(data, null, 2);
}

/** 合併兩份設定：問卷同 id 以 lastUsed 較新者為準，名單同 id 以 incoming 為準。 */
export function mergeFolderData(base: FolderData, incoming: FolderData): FolderData {
  const surveys = new Map(base.surveys.map((s) => [s.id, s]));
  for (const s of incoming.surveys) {
    const cur = surveys.get(s.id);
    if (!cur || cur.lastUsed <= s.lastUsed) surveys.set(s.id, s);
  }
  const rosters = new Map(base.rosters.map((r) => [r.id, r]));
  for (const r of incoming.rosters) rosters.set(r.id, r);
  const phrases = mergePhrases(base.phrases, incoming.phrases);
  return { version: 1, surveys: [...surveys.values()], rosters: [...rosters.values()], ...(phrases ? { phrases } : {}) };
}

/**
 * 評語庫合併（#284）：依分類 id 合併，同一類以 incoming 為準（名稱與句子順序），
 * base 有而 incoming 沒有的句子（以整句文字判斷）補在後面；只有一邊有的分類照留。
 * 與名單「incoming 為準」的規則一致，兩邊的評語都不會被整包丟掉。
 */
export function mergePhrases(base: PhraseCategory[] | undefined, incoming: PhraseCategory[] | undefined): PhraseCategory[] | undefined {
  if (!base) return incoming;
  if (!incoming) return base;
  const byId = new Map(base.map((c) => [c.id, c]));
  const out: PhraseCategory[] = incoming.map((c) => {
    const old = byId.get(c.id);
    if (!old) return c;
    const texts = new Set(c.phrases.map((p) => p.text));
    return { ...c, phrases: [...c.phrases, ...old.phrases.filter((p) => !texts.has(p.text))] };
  });
  const seen = new Set(incoming.map((c) => c.id));
  for (const c of base) if (!seen.has(c.id)) out.push(c);
  return out;
}

/** 沒有任何問卷設定、名單與評語。 */
export function isEmptyFolderData(d: FolderData): boolean {
  return !d.surveys.length && !d.rosters.length && !d.phrases?.some((c) => c.phrases.length);
}

/** 同一個學生：班級、座號、姓名都相同。 */
const studentKey = (s: Student): string => JSON.stringify([s.class ?? '', s.seat, s.name]);

/**
 * 把雲端那份讀回本機（DESIGN 5.49、5.51）：同 mergeFolderData，但同一份名單兩邊的學生都留——以雲端為主，補上這台多出的人。
 * 只給「從雲端讀回」用：資料夾存檔若也這樣合併，老師刪掉的學生會在下次存檔時復活。
 */
export function mergeFromCloud(local: FolderData, cloud: FolderData): FolderData {
  const merged = mergeFolderData(local, cloud);
  const mine = new Map(local.rosters.map((r) => [r.id, r.students]));
  const rosters = merged.rosters.map((r) => {
    const has = new Set(r.students.map(studentKey));
    const extra = (mine.get(r.id) ?? []).filter((s) => !has.has(studentKey(s)));
    return extra.length > 0 ? { ...r, students: [...r.students, ...extra] } : r;
  });
  return { ...merged, rosters };
}

/**
 * 雲端那份有沒有「這台沒有的資料」（DESIGN 5.49）。任一成立就要先問，不能直接蓋掉：
 * 本機沒有的問卷設定或名單、同一份問卷雲端較新、同一份名單裡本機沒有的學生、本機沒有的評語。
 */
export function cloudHasMore(local: FolderData, cloud: FolderData): boolean {
  const surveys = new Map(local.surveys.map((s) => [s.id, s]));
  if (cloud.surveys.some((s) => !surveys.has(s.id) || s.lastUsed > surveys.get(s.id)!.lastUsed)) return true;
  const rosters = new Map(local.rosters.map((r) => [r.id, new Set(r.students.map(studentKey))]));
  if (cloud.rosters.some((r) => !rosters.has(r.id) || r.students.some((s) => !rosters.get(r.id)!.has(studentKey(s))))) return true;
  const texts = (d: FolderData) => (d.phrases ?? []).flatMap((c) => c.phrases.map((p) => p.text));
  const mine = new Set(texts(local));
  return texts(cloud).some((t) => !mine.has(t));
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** 依 id 三方合併：以 theirs 為底，只套用 mine 相對 base 的增、改、刪。 */
function applyById<T extends { id: string }>(base: T[], theirs: T[], mine: T[], both: (b: T | undefined, t: T, m: T) => T = (_b, _t, m) => m): T[] {
  const was = new Map(base.map((x) => [x.id, x]));
  const now = new Map(mine.map((x) => [x.id, x]));
  const has = new Set(theirs.map((x) => x.id));
  const out: T[] = mine.filter((m) => !has.has(m.id) && !same(m, was.get(m.id)));
  for (const t of theirs) {
    const b = was.get(t.id);
    const m = now.get(t.id);
    if (same(m, b)) out.push(t);
    else if (m) out.push(same(t, b) ? m : both(b, t, m));
  }
  return out;
}

/** 同一類評語兩邊都改過：雙方新增的都留，任一方刪掉的不復活。 */
function mergeCategory(base: PhraseCategory | undefined, theirs: PhraseCategory, mine: PhraseCategory): PhraseCategory {
  const texts = (c: PhraseCategory | undefined) => new Set(c?.phrases.map((p) => p.text));
  const was = texts(base);
  const t = texts(theirs);
  const m = texts(mine);
  return {
    ...mine,
    name: mine.name === base?.name ? theirs.name : mine.name,
    phrases: [...mine.phrases.filter((p) => !was.has(p.text) || t.has(p.text)), ...theirs.phrases.filter((p) => !m.has(p.text) && !was.has(p.text))],
  };
}

/**
 * 寫設定檔前，檔案已被別的分頁或電腦改過時用（#380）。
 * base：這一頁上次讀到或寫出的內容；theirs：檔案現在的內容；mine：這一頁要寫的內容。
 * 只用 mergeFolderData 會讓已刪除的項目復活、舊內容蓋掉別人的新內容，所以要看 base。
 */
export function applyFolderChanges(base: FolderData, theirs: FolderData, mine: FolderData): FolderData {
  const [b, t, m] = [base, theirs, mine].map((d) => parseFolderData(serializeFolderData(d))) as [FolderData, FolderData, FolderData];
  if (same(t, b)) return mine;
  const phrases = same(m.phrases, b.phrases)
    ? t.phrases
    : same(t.phrases, b.phrases)
      ? m.phrases
      : applyById(b.phrases ?? [], t.phrases ?? [], m.phrases ?? [], mergeCategory);
  return {
    version: 1,
    surveys: applyById(b.surveys, t.surveys, m.surveys, (_b, x, y) => (x.lastUsed > y.lastUsed ? x : y)),
    rosters: applyById(b.rosters, t.rosters, m.rosters),
    ...(phrases ? { phrases } : {}),
  };
}

/** 新增或更新一份問卷設定。 */
export function upsertSurvey(data: FolderData, survey: SavedSurvey): FolderData {
  return { ...data, surveys: [survey, ...data.surveys.filter((s) => s.id !== survey.id)] };
}

export function upsertRoster(data: FolderData, roster: SavedRoster): FolderData {
  return { ...data, rosters: [roster, ...data.rosters.filter((r) => r.id !== roster.id)] };
}

/** 最近的問卷：依上次使用日期新到舊。 */
export function recentSurveys(data: FolderData): SavedSurvey[] {
  return [...data.surveys].sort((a, b) => b.lastUsed.localeCompare(a.lastUsed));
}
