import { type Cell, cellText, isBlankCell, normalizeTitle } from './text';
import { type FeedbackScale } from './feedback';

/** 量表標籤：分數 → 文字（老師可自訂）。 */
export interface ScaleLabel {
  value: number;
  label: string;
}

/** 常見五點同意度（預設範本，老師可改）。 */
export const LIKERT5_AGREE: readonly ScaleLabel[] = [
  { value: 1, label: '非常不同意' },
  { value: 2, label: '不同意' },
  { value: 3, label: '普通' },
  { value: 4, label: '同意' },
  { value: 5, label: '非常同意' },
];

/** 五點量表的常用標籤組（稿 11d：同意程度、滿意度、頻率；另有「自訂」）。 */
export const SCALE_PRESETS: Record<'agree' | 'satisfy' | 'freq', readonly ScaleLabel[]> = {
  agree: LIKERT5_AGREE,
  satisfy: [
    { value: 1, label: '非常不滿意' },
    { value: 2, label: '不滿意' },
    { value: 3, label: '普通' },
    { value: 4, label: '滿意' },
    { value: 5, label: '非常滿意' },
  ],
  freq: [
    { value: 1, label: '從不' },
    { value: 2, label: '很少' },
    { value: 3, label: '有時' },
    { value: 4, label: '經常' },
    { value: 5, label: '總是' },
  ],
};

/** 沒有自訂標籤時，作答文字可以對到的預設標籤：1～5 分認得三組常用標籤，其他量表沒有。 */
export function defaultLabelsFor(scale: FeedbackScale): readonly ScaleLabel[] {
  return scale.min === 1 && scale.max === 5 ? [...SCALE_PRESETS.agree, ...SCALE_PRESETS.satisfy, ...SCALE_PRESETS.freq] : [];
}

/** 作答文字剛好是某個標籤（忽略空白、全半形與標點）時回傳它的分數；否則 null。不讀「8分」這類數字開頭的寫法。 */
export function labelValue(cell: Cell | undefined, labels: readonly ScaleLabel[]): number | null {
  const text = normalizeTitle(cellText(cell));
  if (text === '') return null;
  return labels.find((l) => normalizeTitle(l.label) === text)?.value ?? null;
}

/**
 * 一欄作答是不是用常用標籤組作答（「非常同意／同意／普通…」）：九成以上的作答剛好是同一組標籤（Issue #258）。
 * 回傳那一組標籤；不是就回傳 null。
 */
export function detectLabelPreset(cells: readonly Cell[]): readonly ScaleLabel[] | null {
  const filled = cells.filter((c) => !isBlankCell(c));
  if (filled.length === 0) return null;
  for (const preset of Object.values(SCALE_PRESETS)) {
    const hit = filled.filter((c) => labelValue(c, preset) !== null).length;
    if (hit / filled.length >= 0.9) return preset;
  }
  return null;
}

/** 讀檔用：把不明資料整理成合法的標籤清單（分數需為數字、標籤需為字串）。 */
export function sanitizeScaleLabels(v: unknown): ScaleLabel[] | null {
  if (!Array.isArray(v)) return null;
  const out = v.filter((x): x is ScaleLabel => typeof x === 'object' && x !== null && typeof (x as ScaleLabel).value === 'number' && typeof (x as ScaleLabel).label === 'string');
  return out.length > 0 ? out : null;
}

/** 統計頁顯示用：「5 非常同意」。老師有自訂就用自訂（沒填的分數只顯示數字）；沒自訂時 1～5 分用同意程度預設，其他量表只顯示分數。 */
export function scoreText(scale: { min: number; max: number }, v: number, custom: readonly ScaleLabel[] | null): string {
  const labels = custom ?? (scale.min === 1 && scale.max === 5 ? LIKERT5_AGREE : []);
  const l = labels.find((x) => x.value === v)?.label.trim();
  return l ? `${v} ${l}` : String(v);
}

/** 量表標籤的問題代碼（顯示文字由介面字串表組，#324）。 */
export type LabelProblem = { code: 'dupScore'; value: number } | { code: 'blankLabel'; value: number } | { code: 'dupLabel'; label: string };

/** 標籤清單檢查：分數重複、標籤空白、標籤重複。回傳問題代碼，空陣列代表沒問題。 */
export function validateLabels(labels: readonly ScaleLabel[]): LabelProblem[] {
  const out: LabelProblem[] = [];
  const values = new Set<number>();
  const names = new Set<string>();
  for (const l of labels) {
    if (values.has(l.value)) out.push({ code: 'dupScore', value: l.value });
    values.add(l.value);
    const key = normalizeTitle(l.label);
    if (key === '') out.push({ code: 'blankLabel', value: l.value });
    else if (names.has(key)) out.push({ code: 'dupLabel', label: l.label });
    names.add(key);
  }
  return out;
}
