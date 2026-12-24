// 範本編輯器預覽用的示範資料（虛構）。文字要和實際輸出相同，所以放在這裡、和 render.ts 一起維護。
import type { PersonalFeedbackInput } from '../export';
import { headerVars } from './render';

export interface SampleItem {
  label: string;
  mine: number | null;
  classMean: number | null;
}

const num = (s: string | undefined) => (s && Number.isFinite(Number(s)) ? Number(s) : null);

/** 示範回饋單資料；姓名、分數跟著預覽中的變數。 */
export function sampleInput(v: Record<string, string>, items: SampleItem[]): PersonalFeedbackInput {
  return {
    className: v['班級'] ?? '',
    topic: v['事項'] ?? '',
    student: { seat: v['座號'] ?? '', name: v['姓名'] ?? '' },
    scaleMax: num(v['滿分']) ?? 5,
    items,
    average: { mine: num(v['平均分']), classMean: num(v['班級平均']) },
    praise: [],
    advice: [],
  };
}

/** 內建範本用到、編輯器示範變數沒有的那些（頁首列、副標、下一步）。 */
export function sampleDerivedVars(v: Record<string, string>, items: SampleItem[]): Record<string, string> {
  const low = items.reduce<SampleItem | null>((a, b) => (!a || (b.mine ?? 0) < (a.mine ?? 0) ? b : a), null);
  return {
    ...headerVars('student', v['班級'] ?? '', v['事項'] ?? '', v['座號'] ?? '', v['姓名'] ?? ''),
    回饋人數: ' · 共 4 位同學給你回饋',
    最低項目: low?.label ?? '',
    有各題: '1',
    有優點: '1',
  };
}

export const sampleQuote = (text: string): string => `「${text}」\u3000— 一位同學`;
