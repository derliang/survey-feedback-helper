import { type Cell, type PersonRef, type Student, buildRoster, classKey, normalizeHeader, tableFromRows } from '../core';

/** 名單編輯中的一列（文字，讓老師可以直接改）。 */
export interface RosterRow {
  class: string;
  seat: string;
  name: string;
}

/** 被分隔符號切開的姓名接回來：含中文的直接相連（「王 小明」），其他（如英文）保留空格（#443）。 */
function joinName(parts: readonly string[]): string {
  return parts.join(HAS_HAN.test(parts.join('')) ? '' : ' ');
}
const HAS_HAN = /\p{Script=Han}/u;

/**
 * 貼上的名單：一列一位，「座號 姓名」；混班為「班級 座號 姓名」；
 * 同班格式沒有座號只有姓名時，依序補 1、2、3…；混班格式不補，缺的欄位留空待確認。分隔可為空白、Tab、逗號。
 */
export function parsePastedRoster(text: string, mixed: boolean, defaultClass = '', taken: readonly number[] = []): RosterRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '');
  const rows: RosterRow[] = [];
  // 自動編號接在前一個座號後面，並跳過任何一列已經用掉的座號（#387）
  const used = new Set(taken);
  if (!mixed) for (const l of lines) {
    const m = /^(\d+)[\s,，、]+\S/.exec(l);
    if (m) used.add(Number(m[1]));
  }
  let auto = Math.max(0, ...taken);
  for (const line of lines) {
    const parts = line.split(/[\s,，、\t]+/).filter((p) => p !== '');
    if (mixed) {
      if (parts.length >= 3) rows.push({ class: parts[0] as string, seat: parts[1] as string, name: joinName(parts.slice(2)) });
      // 混班格式不完整的行（缺班級、座號或姓名）不自動補值，留空讓名單檢查標出「請確認」（Issue #225）
      else if (parts.length === 2 && /^\d+$/.test(parts[1] as string)) rows.push({ class: parts[0] as string, seat: parts[1] as string, name: '' });
      else if (parts.length === 2) rows.push({ class: parts[0] as string, seat: '', name: parts[1] as string });
      else rows.push({ class: defaultClass, seat: '', name: parts[0] as string });
    } else if (parts.length >= 2 && /^\d+$/.test(parts[0] as string)) {
      rows.push({ class: defaultClass, seat: parts[0] as string, name: joinName(parts.slice(1)) });
      auto = Number(parts[0]);
    } else {
      do auto++;
      while (used.has(auto));
      used.add(auto);
      rows.push({ class: defaultClass, seat: String(auto), name: joinName(parts) });
    }
  }
  return rows;
}

/** 貼上的列接在現有名單後面（#385）；班級、座號、姓名都相同的列不重複加。 */
export function appendRosterRows(rows: readonly RosterRow[], added: readonly RosterRow[]): RosterRow[] {
  const key = (r: RosterRow) => `${r.class}\u0000${r.seat}\u0000${r.name}`;
  const have = new Set(rows.map(key));
  return [...rows, ...added.filter((r) => !have.has(key(r)))];
}

/**
 * 「同一班」模式的班級欄要顯示的值（#314）：已有名單列時取第一列的班級；還沒有名單時取使用者先打好的草稿，
 * 不能從空名單推回空字串，否則每打一個字就被清掉。
 */
export function rosterClassValue(rows: readonly RosterRow[], draft: string): string {
  return rows.length > 0 ? (rows[0] as RosterRow).class : draft;
}

/** 刪除第 i 列（#332）；刪到沒有列時回傳 null（等同沒有名單）。 */
export function removeRosterRow(rows: readonly RosterRow[], i: number): RosterRow[] | null {
  const next = rows.filter((_, n) => n !== i);
  return next.length > 0 ? next : null;
}

/** 在最後加一列空白列（#332）；「同一班」模式帶入目前的班級。 */
export function addRosterRow(rows: readonly RosterRow[], cls: string): RosterRow[] {
  return [...rows, { class: cls, seat: '', name: '' }];
}

/** 名單檔（xlsx／csv 轉出的資料表）：找「班級」「座號」「姓名」欄。 */
export function rosterRowsFromTable(headers: readonly string[], rows: readonly (readonly Cell[])[]): RosterRow[] | null {
  const norm = headers.map(normalizeHeader);
  const find = (re: RegExp) => norm.findIndex((h) => re.test(h));
  const name = find(/姓名|名字/);
  const seat = find(/座號|號碼/);
  const cls = find(/班級|班別|班$/);
  if (name < 0) return null;
  const t = tableFromRows([headers as Cell[], ...(rows as Cell[][])]);
  return t.rows.map((r, i) => ({
    class: cls >= 0 ? String(r[cls] ?? '').trim() : '',
    seat: seat >= 0 ? String(r[seat] ?? '').trim() : String(i + 1),
    name: String(r[name] ?? '').trim(),
  }));
}

export function rosterFromRows(rows: readonly RosterRow[]): { students: Student[]; problems: ReturnType<typeof buildRoster>['problems'] } {
  const refs: PersonRef[] = rows.map((r) => ({ class: r.class, seat: r.seat, name: r.name }));
  return buildRoster(refs);
}

/** 名單是否含超過一個班級（「301」「301班」算同一班，Issue #366）。 */
export function isMixedClasses(students: readonly Student[]): boolean {
  return new Set(students.map((s) => classKey(s.class))).size > 1;
}
