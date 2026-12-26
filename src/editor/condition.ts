import type { Condition, ReportVersion } from './types';

export interface CondContext {
  version: ReportVersion;
  vars: Record<string, string | number | undefined>;
}

/** 條件成立回傳 true；沒有條件視為成立。數字比較時兩邊都轉成數字，轉不了就不成立。 */
export function evalCondition(c: Condition | undefined, ctx: CondContext): boolean {
  if (!c) return true;
  switch (c.kind) {
    case 'version':
      return c.is.includes(ctx.version);
    case 'not':
      return !evalCondition(c.cond, ctx);
    case 'all':
      return c.conds.every((x) => evalCondition(x, ctx));
    case 'any':
      return c.conds.some((x) => evalCondition(x, ctx));
    case 'var': {
      const v = ctx.vars[c.name];
      const empty = v === undefined || v === null || String(v).trim() === '';
      switch (c.op) {
        case 'nonEmpty':
          return !empty;
        case 'empty':
          return empty;
        case 'eq':
          return !empty && String(v) === String(c.value ?? '');
        case 'neq':
          return empty || String(v) !== String(c.value ?? '');
        case 'gt':
        case 'lt': {
          const a = Number(v),
            b = Number(c.value);
          if (empty || !Number.isFinite(a) || !Number.isFinite(b)) return false;
          return c.op === 'gt' ? a > b : a < b;
        }
      }
    }
  }
}

/** 條件描述的用詞（介面語言由呼叫端給；變數名稱 {有各題} 是範本內容，不翻）。 */
export interface CondLabels {
  always: string;
  versions: Record<ReportVersion, string>;
  /** 多個版本名稱之間的連接詞。 */
  versionSep: string;
  only: (versions: string) => string;
  not: (cond: string) => string;
  and: string;
  or: string;
  nonEmpty: (name: string) => string;
  empty: (name: string) => string;
  eq: (name: string, value: string) => string;
  neq: (name: string, value: string) => string;
  gt: (name: string, value: string) => string;
  lt: (name: string, value: string) => string;
}

export const CONDITION_LABELS_ZH: CondLabels = {
  always: '一律顯示',
  versions: { teacher: '教師版', student: '學生版', parent: '家長版' },
  versionSep: '、',
  only: (v) => `只在${v}顯示`,
  not: (c) => `不符合「${c}」時顯示`,
  and: '，而且',
  or: '，或',
  nonEmpty: (n) => `${n} 有內容時顯示`,
  empty: (n) => `${n} 沒有內容時顯示`,
  eq: (n, v) => `${n} 等於 ${v} 時顯示`,
  neq: (n, v) => `${n} 不等於 ${v} 時顯示`,
  gt: (n, v) => `${n} 大於 ${v} 時顯示`,
  lt: (n, v) => `${n} 小於 ${v} 時顯示`,
};

/** 條件的白話描述（編輯器面板與清單上顯示）。 */
export function describeCondition(c: Condition | undefined, l: CondLabels = CONDITION_LABELS_ZH): string {
  if (!c) return l.always;
  switch (c.kind) {
    case 'version':
      return l.only(c.is.map((x) => l.versions[x]).join(l.versionSep));
    case 'not':
      return l.not(describeCondition(c.cond, l));
    case 'all':
      return c.conds.map((x) => describeCondition(x, l)).join(l.and);
    case 'any':
      return c.conds.map((x) => describeCondition(x, l)).join(l.or);
    case 'var': {
      const n = `{${c.name}}`;
      return c.op === 'nonEmpty' || c.op === 'empty' ? l[c.op](n) : l[c.op](n, String(c.value));
    }
  }
}

/** 範本庫縮圖照「學生版、資料齊全」呈現：條件不成立的區塊（例如沒有各題時的精簡開場）不畫。 */
export const shownInThumb = (c: Condition | undefined, vars: CondContext['vars']): boolean => evalCondition(c, { version: 'student', vars: { 有各題: '是', 有優點: '是', 有建議: '是', ...vars } });
