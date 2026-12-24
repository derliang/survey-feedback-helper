// 老師審稿：學生留言要不要放進輸出（採用／隱藏／改寫）、給每位學生的老師評語、關鍵字提醒。
// 審稿進度存在使用者選的資料夾（硬規則 6），不寫入瀏覽器儲存空間。
import { parseJsonText } from '../storage/json';

export type CommentState = 'pending' | 'adopt' | 'hide' | 'rewrite';

export interface Review {
  version: 1;
  /** 這份審稿屬於哪份問卷設定（對應 SavedSurvey.id）。 */
  surveyId: string;
  /** 老師按過「採用」或「隱藏」的留言；沒有紀錄就是「未審」。 */
  status: Record<string, 'adopt' | 'hide'>;
  /** 改寫後的文字（有改寫就視為採用改寫後的版本）。 */
  rewrites: Record<string, string>;
  /** 老師評語：被評對象的比對鍵 → 文字。 */
  teacher: Record<string, string>;
  keywords: string[];
  /**
   * 審過留言的內容指紋（#271）：審稿鍵只有列號，試算表刪列或排序後會指到另一則留言；
   * 指紋對不上目前那則留言的內容時一律當「未審」，不放進學生版、家長版。舊檔沒有這個欄位。
   */
  fp?: Record<string, string>;
}

/** 留言內容指紋：空白正規化後的 FNV-1a 雜湊（只用來比對是不是同一則，不可逆推內容）。 */
export function textFp(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${h.toString(36)}.${t.length}`;
}

/** 指紋對不上目前內容（text 沒給或沒有指紋時視為對得上）。 */
const fpMismatch = (r: Review, key: string, text: string | undefined): boolean => text !== undefined && r.fp?.[key] !== undefined && r.fp[key] !== textFp(text);

/** 預設提醒用詞：只做字串比對，不做智慧判斷（可自訂）。 */
export const DEFAULT_KEYWORDS: readonly string[] = ['笨', '白痴', '智障', '爛', '垃圾', '討厭', '去死', '閉嘴', '很醜', '廢物'];

export function emptyReview(surveyId: string): Review {
  return { version: 1, surveyId, status: {}, rewrites: {}, teacher: {}, keywords: [...DEFAULT_KEYWORDS] };
}

export const reviewFileName = (surveyId: string): string => `審稿進度-${surveyId}.json`;

/** 留言的審稿狀態；給了 text 時會比對指紋，對不上目前內容就是「未審」（#271）。 */
export function commentState(r: Review, key: string, text?: string): CommentState {
  if (fpMismatch(r, key, text)) return 'pending';
  if (r.rewrites[key] !== undefined) return 'rewrite';
  return r.status[key] ?? 'pending';
}

/** 留言命中的提醒用詞（空陣列＝沒有）。 */
export function flaggedWords(text: string, keywords: readonly string[]): string[] {
  return keywords.filter((k) => k.trim() !== '' && text.includes(k));
}

/**
 * 輸出時的留言文字。
 * - 隱藏 → null
 * - 老師版：未審也留（老師自己看）
 * - 學生版、家長版：只放老師採用或改寫過的（未審不放）
 */
export function finalText(r: Review, key: string, text: string, audience: 'teacher' | 'student' | 'parent'): string | null {
  const st = commentState(r, key, text);
  if (st === 'hide') return null;
  if (st === 'rewrite') return (r.rewrites[key] ?? '').trim() === '' ? null : (r.rewrites[key] as string);
  if (st === 'pending' && audience !== 'teacher') return null;
  return text;
}

/** 拿掉某則的指紋：老師重新審過，存檔前由 stampReview 依目前資料補上新的。 */
function dropFp(r: Review, key: string): Pick<Review, 'fp'> {
  if (!r.fp || r.fp[key] === undefined) return r.fp ? { fp: r.fp } : {};
  const fp = { ...r.fp };
  delete fp[key];
  return { fp };
}

export function setComment(r: Review, key: string, state: 'adopt' | 'hide' | 'pending'): Review {
  const status = { ...r.status };
  const rewrites = { ...r.rewrites };
  delete rewrites[key];
  if (state === 'pending') delete status[key];
  else status[key] = state;
  return { ...r, status, rewrites, ...dropFp(r, key) };
}

export function setRewrite(r: Review, key: string, text: string): Review {
  // 空白改寫會讓這則從輸出裡無聲消失（#388）；要拿掉請用「隱藏」
  if (text.trim() === '') return r;
  const status = { ...r.status };
  delete status[key];
  return { ...r, status, rewrites: { ...r.rewrites, [key]: text }, ...dropFp(r, key) };
}

/**
 * 替審過但還沒有指紋的留言補上指紋（textOf 回傳該鍵目前的留言原文；找不到回傳 null）。
 * 已不在採用、隱藏、改寫裡的鍵拿掉指紋。沒有變化時回傳原物件。
 */
export function stampReview(r: Review, textOf: (key: string) => string | null): Review {
  const reviewed = new Set([...Object.keys(r.status), ...Object.keys(r.rewrites)]);
  const fp: Record<string, string> = {};
  let changed = false;
  for (const [k, v] of Object.entries(r.fp ?? {})) {
    if (reviewed.has(k)) fp[k] = v;
    else changed = true;
  }
  for (const k of reviewed) {
    if (fp[k] !== undefined) continue;
    const t = textOf(k);
    if (t === null) continue;
    fp[k] = textFp(t);
    changed = true;
  }
  return changed ? { ...r, fp } : r;
}

/**
 * 審稿鍵目前對到的留言原文（與 output.ts 的 feedbackKey「f列號」、openKey「o欄:列」對應）；空白或找不到回傳 null。
 * 報告回饋的留言欄是第一個「開放意見」欄（與 analysis.feedbackRecords 相同）。
 */
export function commentTextAt(s: { table: { rows: readonly (readonly unknown[])[] }; cols: readonly { role: string | null; index: number }[] }, key: string): string | null {
  const str = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
  let m = /^f(\d+)$/.exec(key);
  if (m) {
    const col = s.cols.find((c) => c.role === 'comment');
    const t = col ? str(s.table.rows[Number(m[1])]?.[col.index]) : '';
    return t === '' ? null : t;
  }
  m = /^o(\d+):(\d+)$/.exec(key);
  if (m) {
    const t = str(s.table.rows[Number(m[2])]?.[Number(m[1])]);
    return t === '' ? null : t;
  }
  return null;
}

/** 審稿紀錄對不上目前資料（試算表刪列或排序後）而被改回未審的則數。 */
export function staleReviews(r: Review, items: { key: string; text: string }[]): number {
  return items.filter((it) => fpMismatch(r, it.key, it.text) && (r.status[it.key] !== undefined || r.rewrites[it.key] !== undefined)).length;
}

/**
 * 批次採用（#286）：未審且沒有命中提醒用詞的留言全部設為採用；命中提醒用詞的仍留待逐筆處理。
 * keys 是這次改成採用的留言鍵（給「復原」用）。
 */
export function adoptClean(r: Review, items: { key: string; text: string }[]): { review: Review; count: number; keys: string[] } {
  const keys = items.filter((it) => commentState(r, it.key, it.text) === 'pending' && flaggedWords(it.text, r.keywords).length === 0).map((it) => it.key);
  const unique = [...new Set(keys)];
  return { review: unique.reduce((acc, k) => setComment(acc, k, 'adopt'), r), count: unique.length, keys: unique };
}

/** 復原批次採用：只把仍是「採用」且沒有改寫的鍵改回未審，之後逐筆做的決定不受影響。 */
export function undoAdoptClean(r: Review, keys: readonly string[]): Review {
  return keys.reduce((acc, k) => (acc.status[k] === 'adopt' ? setComment(acc, k, 'pending') : acc), r);
}

export function setTeacher(r: Review, targetKey: string, text: string): Review {
  const teacher = { ...r.teacher };
  if (text.trim() === '') delete teacher[targetKey];
  else teacher[targetKey] = text;
  return { ...r, teacher };
}

export function setKeywords(r: Review, keywords: string[]): Review {
  return { ...r, keywords: [...new Set(keywords.map((k) => k.trim()).filter((k) => k !== ''))] };
}

/** 未審留言數與命中提醒用詞但未審的筆數。 */
export function reviewCounts(r: Review, items: { key: string; text: string }[]): { total: number; pending: number; flaggedPending: number } {
  let pending = 0;
  let flaggedPending = 0;
  for (const it of items) {
    if (commentState(r, it.key, it.text) !== 'pending') continue;
    pending++;
    if (flaggedWords(it.text, r.keywords).length > 0) flaggedPending++;
  }
  return { total: items.length, pending, flaggedPending };
}

/**
 * 合併兩份審稿（#269、#270）：base 是資料夾裡的檔，newer 是記憶體中較新的修改。
 * 同一則留言以 newer 為準（採用／隱藏與改寫互斥，一併換掉）；老師評語逐人合併；提醒用詞 newer 改過才用它的。
 */
export function mergeReview(base: Review, newer: Review): Review {
  const status = { ...base.status };
  const rewrites = { ...base.rewrites };
  const fp = { ...(base.fp ?? {}) };
  for (const k of new Set([...Object.keys(newer.status), ...Object.keys(newer.rewrites)])) {
    delete status[k];
    delete rewrites[k];
    delete fp[k];
    if (newer.status[k] !== undefined) status[k] = newer.status[k];
    if (newer.rewrites[k] !== undefined) rewrites[k] = newer.rewrites[k];
    if (newer.fp?.[k] !== undefined) fp[k] = newer.fp[k];
  }
  const sameAsDefault = newer.keywords.length === DEFAULT_KEYWORDS.length && newer.keywords.every((k, i) => k === DEFAULT_KEYWORDS[i]);
  return { ...base, status, rewrites, teacher: { ...base.teacher, ...newer.teacher }, keywords: sameAsDefault ? base.keywords : newer.keywords, ...(Object.keys(fp).length ? { fp } : {}) };
}

export function serializeReview(r: Review): string {
  return JSON.stringify(r, null, 2);
}

function strMap(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof v === 'object' && v !== null) for (const [k, x] of Object.entries(v)) if (typeof x === 'string') out[k] = x;
  return out;
}

export function parseReview(text: string, surveyId: string): Review {
  const raw: unknown = parseJsonText(text);
  if (typeof raw !== 'object' || raw === null) throw new Error('not a review file');
  const o = raw as Record<string, unknown>;
  const status: Record<string, 'adopt' | 'hide'> = {};
  for (const [k, v] of Object.entries(strMap(o.status))) if (v === 'adopt' || v === 'hide') status[k] = v;
  const keywords = Array.isArray(o.keywords) ? o.keywords.filter((k): k is string => typeof k === 'string') : [...DEFAULT_KEYWORDS];
  const fp = strMap(o.fp);
  return { version: 1, surveyId, status, rewrites: strMap(o.rewrites), teacher: strMap(o.teacher), keywords, ...(Object.keys(fp).length ? { fp } : {}) };
}
