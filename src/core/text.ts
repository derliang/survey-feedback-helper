/** 文字與儲存格的正規化工具（純函式，無瀏覽器相依）。 */

export type Cell = string | number | boolean | Date | null;

/** 儲存格轉成去頭尾空白的文字；null 與 undefined 為空字串。 */
export function cellText(c: Cell | undefined): string {
  if (c === null || c === undefined) return '';
  if (c instanceof Date) return dateText(c);
  return String(c).trim();
}

/**
 * 日期儲存格的文字：試算表的日期是牆上時間（讀檔時存成 UTC 欄位），所以用 UTC 欄位取值，
 * 輸出 yyyy/m/d（時分秒都是 0 時）或 yyyy/m/d HH:mm:ss（Issue #261）。無效日期回空字串。
 */
function dateText(d: Date): string {
  if (Number.isNaN(d.getTime())) return '';
  const day = `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
  const [h, m, sec] = [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()];
  if (h === 0 && m === 0 && sec === 0) return day;
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${day} ${p2(h)}:${p2(m)}:${p2(sec)}`;
}

export function isBlankCell(c: Cell | undefined): boolean {
  return cellText(c) === '';
}

/** 名單上顯示的姓名：含中文的照比對用寫法（去掉空白與間隔號）；其他保留詞與詞之間的空格（Amy Chen，#443）。 */
export function displayName(v: Cell | undefined): string {
  const text = cellText(v).normalize('NFKC');
  return /\p{Script=Han}/u.test(text) ? normalizeName(text) : text.trim().replace(/\s+/g, ' ');
}

/** 姓名比對用：全半形統一、移除所有空白與間隔號。 */
export function normalizeName(v: Cell | undefined): string {
  return cellText(v).normalize('NFKC').replace(/[\s·・‧•]/g, '');
}

/** 座號：取第一段數字（容忍「05」「5號」「５」）；沒有數字或小於 1 回傳 null。 */
export function normalizeSeat(v: Cell | undefined): number | null {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 1 ? v : null;
  const m = /\d+/.exec(cellText(v).normalize('NFKC'));
  if (!m) return null;
  const n = Number(m[0]);
  return n >= 1 ? n : null;
}

export function normalizeClass(v: Cell | undefined): string {
  return cellText(v).normalize('NFKC').replace(/\s/g, '');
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
 * 班級的比對鍵：全半形統一、去空白、去掉結尾的「班」，「三年一班」「3年1班」改成「301」（Issue #244）。
 * 名單比對、被評者比對鍵（personKey）、混班判斷都用它，「301」「301班」「３０１」是同一班（Issue #366）。
 */
export function classKey(v: Cell | undefined): string {
  const c = normalizeClass(v);
  const m = /^(?:高|國)?([一二三四五六七八九0-9])年(?:級)?([一二三四五六七八九十0-9]{1,3})班?$/.exec(c);
  if (m) {
    const y = smallNumber(m[1] as string);
    const k = smallNumber(m[2] as string);
    if (y !== null && k !== null) return `${y}${String(k).padStart(2, '0')}`;
  }
  return c.replace(/班$/, '');
}

/** 書名比對用：全半形統一、小寫，移除空白、標點與書名號。 */
export function normalizeTitle(v: Cell | undefined): string {
  return cellText(v)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s《》〈〉「」『』“”"'`~!?,.;:()[\]{}\-_—–、，。；：！？·・]/g, '');
}

export function levenshtein(a: string, b: string): number {
  const s = [...a];
  const t = [...b];
  if (s.length === 0) return t.length;
  if (t.length === 0) return s.length;
  let prev = Array.from({ length: t.length + 1 }, (_, i) => i);
  for (let i = 1; i <= s.length; i++) {
    const cur = [i];
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      cur[j] = Math.min((prev[j] ?? 0) + 1, (cur[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
    }
    prev = cur;
  }
  return prev[t.length] ?? 0;
}

/** 字串的二字組（bigram）次數與總數；單字元字串視為整個字串一組。大量兩兩比較時先算好再用 diceOfBigrams。 */
export interface Bigrams {
  grams: Map<string, number>;
  total: number;
}

export function bigramsOf(x: string): Bigrams {
  const chars = [...x];
  const grams = new Map<string, number>();
  if (chars.length === 1) grams.set(x, 1);
  for (let i = 0; i < chars.length - 1; i++) {
    const g = (chars[i] ?? '') + (chars[i + 1] ?? '');
    grams.set(g, (grams.get(g) ?? 0) + 1);
  }
  return { grams, total: Math.max(0, chars.length - 1) || (chars.length === 1 ? 1 : 0) };
}

/** 兩組二字組的 Dice 係數，0～1。 */
export function diceOfBigrams(a: Bigrams, b: Bigrams): number {
  const total = a.total + b.total;
  if (total === 0) return 0;
  const [small, big] = a.grams.size <= b.grams.size ? [a, b] : [b, a];
  let inter = 0;
  for (const [g, n] of small.grams) inter += Math.min(n, big.grams.get(g) ?? 0);
  return (2 * inter) / total;
}

/** 二字組（bigram）Dice 係數，0～1。單字元字串視為整個字串一組。 */
export function diceSimilarity(a: string, b: string): number {
  if (a === b) return a === '' ? 0 : 1;
  return diceOfBigrams(bigramsOf(a), bigramsOf(b));
}

/** 四捨五入到小數 1 位（避開 0.05 的浮點誤差）。 */
export function round1(n: number): number {
  return Math.round((n + Number.EPSILON) * 10) / 10;
}

/** 平均分數顯示：先照 round1 進位再補到 1 位。全部畫面與輸出都用這一個（Issue #379）。 */
export function fixed1(n: number): string {
  return round1(n).toFixed(1);
}

/** 數值解析：接受數字與數字文字（含全形、前後空白）；其他回傳 null。 */
export function parseNumber(c: Cell | undefined): number | null {
  if (typeof c === 'number') return Number.isFinite(c) ? c : null;
  const t = cellText(c).normalize('NFKC');
  if (t === '' || !/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  return Number(t);
}

const TAIPEI_OFFSET_MS = 8 * 3600000;

/**
 * 時間字串的寫法統一（Issue #248）：「2026年3月5日」改成「2026/3/5」、美式「3/5/2026」改成年先，
 * 結尾的「GMT+8」「UTC-05:30」改成「+08:00」。dayFirst：「月/日/年」的前兩段改讀成「日/月」。
 * 只有一段大於 12 時不看 dayFirst，照那一段一定是「日」處理。
 */
function canonicalTimestamp(t: string, dayFirst: boolean): string {
  let s = t.replace(/^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/, '$1/$2/$3');
  s = s.replace(/\s*\(?(?:GMT|UTC)\s*(?:([+-])(\d{1,2})(?::?(\d{2}))?)?\)?$/i, (_, sign?: string, h?: string, m?: string) =>
    sign === undefined ? 'Z' : `${sign}${(h as string).padStart(2, '0')}:${m ?? '00'}`,
  );
  const us = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?=$|[ T])/.exec(s);
  if (us) {
    const a = Number(us[1]);
    const b = Number(us[2]);
    const swap = a > 12 ? true : b > 12 ? false : dayFirst;
    const [mo, d] = swap ? [us[2], us[1]] : [us[1], us[2]];
    s = `${us[3]}/${mo}/${d}${s.slice(us[0].length)}`;
  }
  return s;
}

/**
 * 一整欄時間是不是「日/月/年」（英國等地區的寫法）：任一筆「X/Y/年」的第一段大於 12 就是。
 * 預設（沒有任何線索）採美式「月/日/年」。
 */
export function isDayFirstColumn(cells: readonly (Cell | undefined)[]): boolean {
  for (const c of cells) {
    if (typeof c !== 'string') continue;
    const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-]\d{4}(?:$|[ T])/.exec(c.normalize('NFKC'));
    if (m && Number(m[1]) > 12) return true;
  }
  return false;
}

/**
 * 解析時間戳記為「牆上時間」的毫秒（以 UTC 計，不受時區影響）。無法解析回傳 null。
 * 接受年先（2026/3/5、2026-03-05）、美式月先（3/5/2026，dayFirst 時讀成日/月）、「2026年3月5日」，
 * 上午／下午或 AM／PM，以及結尾的 Z、+08:00、GMT+8。
 */
export function parseTimestamp(c: Cell | undefined, dayFirst = false): number | null {
  if (c instanceof Date) return Number.isNaN(c.getTime()) ? null : c.getTime();
  if (typeof c === 'number') {
    // Excel 序號（1900 日期系統）
    if (c > 20000 && c < 80000) return Math.round((c - 25569) * 86400000);
    return null;
  }
  const t = canonicalTimestamp(cellText(c).normalize('NFKC'), dayFirst);
  if (t === '') return null;
  const m =
    /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?:[ T]+(上午|下午|AM|PM|am|pm)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(AM|PM|am|pm)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/.exec(
      t,
    );
  if (!m) return null;
  const [, y, mo, d, ap1, hh, mm, ss, ap2, tz] = m;
  let hour = hh === undefined ? 0 : Number(hh);
  const min = mm === undefined ? 0 : Number(mm);
  const sec = ss === undefined ? 0 : Number(ss);
  const ap = (ap1 ?? ap2 ?? '').toLowerCase();
  if (ap === '下午' || ap === 'pm') {
    if (hour < 12) hour += 12;
  } else if ((ap === '上午' || ap === 'am') && hour === 12) hour = 0;
  const month = Number(mo);
  const day = Number(d);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || min > 59 || sec > 59) return null;
  const ms = Date.UTC(Number(y), month - 1, day, hour, min, sec);
  // 擋掉 2 月 31 日這類溢位
  const back = new Date(ms);
  if (back.getUTCMonth() !== month - 1 || back.getUTCDate() !== day) return null;
  if (tz === undefined) return ms;
  // 明確時區（Z、+08:00、-05:00）：先換成真實瞬間，再換成台北牆上時間（UTC+8），
  // 才能與沒有時區的 Google 表單時間（本來就是台北牆上時間）放在同一條時間軸上比較。
  let offset = 0;
  if (tz !== 'Z') {
    const digits = tz.slice(1).replace(':', '');
    const oh = Number(digits.slice(0, 2));
    const om = digits.length > 2 ? Number(digits.slice(2)) : 0;
    if (oh > 14 || om > 59) return null;
    offset = (tz.startsWith('-') ? -1 : 1) * (oh * 60 + om) * 60000;
  }
  return ms - offset + TAIPEI_OFFSET_MS;
}
