// 中文換行（PDF 輸出器自己排版；Word 交給 Word 排，靠相同的固定行高與行首禁則達到一致）。

/** 行首禁則：這些標點不可出現在行首。 */
const NO_LINE_START = new Set('，。、；：！？）」』》〉】〕］｝〗…‥—～．・,.;:!?)]}%');
/** 行尾禁則：這些開頭符號不可留在行尾（#301）。 */
const NO_LINE_END = new Set('（「『《〈【〔［｛〖([{');
/** 英數連續字元視為不可拆開的一個單位。 */
const isLatin = (c: string) => /[A-Za-z0-9.%+\-_/@#]/.test(c);

function tokenize(text: string): string[] {
  const out: string[] = [];
  let buf = '';
  for (const ch of text) {
    if (isLatin(ch)) {
      buf += ch;
      continue;
    }
    if (buf) {
      out.push(buf);
      buf = '';
    }
    out.push(ch);
  }
  if (buf) out.push(buf);
  return out;
}

export type Measure = (text: string) => number;

/** 依寬度換行；`\n` 強制換行。 */
export function wrap(text: string, measure: Measure, maxW: number): string[] {
  const lines: string[] = [];
  for (const para of text.split(/\r\n?|\n/)) {
    // 單一單位比整行還寬（例如超長網址、連續英數）時逐字拆開，避免溢出頁面
    const tokens = tokenize(para).flatMap((t) => (measure(t) > maxW ? [...t] : [t]));
    let cur = '';
    let broke = false; // 剛換過行：行首的空白不保留
    for (const t of tokens) {
      if (broke && cur === '' && /^\s+$/.test(t)) continue;
      if (measure(cur + t) <= maxW || cur === '') {
        cur += t;
        continue;
      }
      // 放不下：換行。下一個字元不得出現在行首時，把目前行尾一個字帶到下一行；
      // 行尾是開頭符號（「（」等）時也一起帶到下一行（#301）
      const chars = [...cur];
      let carry = '';
      if (NO_LINE_START.has(t[0]!) && chars.length > 1) carry = chars.pop()!;
      while (chars.length > 1 && NO_LINE_END.has(chars[chars.length - 1]!)) carry = chars.pop()! + carry;
      lines.push(chars.join('').trimEnd());
      cur = (carry + t).trimStart();
      broke = true;
    }
    lines.push(broke ? cur.trimEnd() : cur);
  }
  return lines;
}
