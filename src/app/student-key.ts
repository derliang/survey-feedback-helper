// 個別學生版本的鍵（#268）：範本編輯器（以名單列為準）與輸出（以統計的被評者為準）共用同一個組法。
// 純函式，不碰瀏覽器 API。
import { type Cell, classKey, normalizeClass, normalizeName, normalizeSeat } from '../core/text';

export interface KeyPerson {
  class?: Cell | undefined;
  seat?: Cell | undefined;
  name?: Cell | undefined;
}

/** 班級＋座號（座號正規化：「05」「5號」都是 5）；沒有班級或座號時改用姓名。 */
export function studentKey(p: KeyPerson): string {
  const cls = normalizeClass(p.class);
  const seat = normalizeSeat(p.seat);
  if (cls !== '' && seat !== null) return `${cls}-${seat}`;
  const name = normalizeName(p.name);
  if (name !== '') return `${cls}|${name}`;
  return `${cls}-${seat ?? ''}`;
}

/**
 * 被評者對到名單上的哪一位：表單常沒有被評者班級欄、座號也可能寫成「05」，
 * 所以先以「班級＋座號」找，再以姓名（有班級就同班）找；找不到或分不出來就回傳 null。
 */
export function matchRoster<T extends KeyPerson>(p: KeyPerson, roster: readonly T[]): T | null {
  // 比對時班級寫法統一（301、301班是同一班，Issue #366）；個別版本的鍵（studentKey）照舊，以免已存的修改對不上
  const cls = classKey(p.class);
  const seat = normalizeSeat(p.seat);
  const name = normalizeName(p.name);
  if (cls !== '' && seat !== null) {
    const hit = roster.filter((r) => classKey(r.class) === cls && normalizeSeat(r.seat) === seat);
    if (hit.length === 1) return hit[0]!;
  }
  if (name === '') return null;
  let hit = roster.filter((r) => normalizeName(r.name) === name && (cls === '' || classKey(r.class) === cls));
  if (hit.length > 1 && seat !== null) hit = hit.filter((r) => normalizeSeat(r.seat) === seat);
  return hit.length === 1 ? hit[0]! : null;
}

/** 輸出時這位被評者的個別版本鍵：對得到名單就用名單上的班級座號，否則用問卷資料本身。 */
export function overrideKeyFor(p: KeyPerson, roster: readonly KeyPerson[]): string {
  return studentKey(matchRoster(p, roster) ?? p);
}

/**
 * 舊版編輯器用名單原文組鍵（`${班級}-${座號}`，座號沒正規化）。讀到舊鍵就改成新鍵；
 * 新鍵已有資料時不動，避免蓋掉較新的修改。沒有需要搬的就回傳原物件。
 */
export function migrateStudentKeys<V>(map: Record<string, V>, rows: readonly { class: string; seat: string; name: string }[]): Record<string, V> {
  let out: Record<string, V> | null = null;
  for (const r of rows) {
    const legacy = `${r.class}-${r.seat}`;
    const key = studentKey(r);
    if (legacy === key || !Object.hasOwn(map, legacy) || Object.hasOwn(out ?? map, key)) continue;
    out ??= { ...map };
    out[key] = out[legacy]!;
    delete out[legacy];
  }
  return out ?? map;
}
