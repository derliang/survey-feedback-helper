import type { FieldRole } from '../core';
import type { Session } from './store';

/** 每種欄位用途的說明名稱；型別要求列出全部用途（#285），新增用途沒補名稱會直接編譯失敗。 */
const ROLE_NAMES: Record<Exclude<FieldRole, 'ignore'>, string> = {
  timestamp: '時間戳記',
  respondentClass: '填寫者班級',
  respondentSeat: '填寫者座號',
  respondentClassSeat: '填寫者班級座號（合一欄）',
  respondentName: '填寫者姓名',
  respondentEmail: '填寫者電子郵件',
  targetClass: '被評對象班級',
  targetSeat: '被評對象座號',
  targetClassSeat: '被評對象班級座號（合一欄）',
  targetName: '被評對象姓名',
  bookTitle: '書名',
  score: '評分',
  choice: '選擇題',
  comment: '開放意見',
  preference: '志願（依序）',
};

/** 統計方法說明用：每種用途對到哪幾欄（被忽略的欄不列）。 */
export function roleLabelsOf(s: Session): string[] {
  const out: string[] = [];
  for (const [role, name] of Object.entries(ROLE_NAMES)) {
    const cols = s.cols.filter((c) => c.role === role).map((c) => c.label);
    if (cols.length > 0) out.push(`${name}＝${cols.join('、')}`);
  }
  return out;
}
