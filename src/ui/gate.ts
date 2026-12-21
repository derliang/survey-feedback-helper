/**
 * 只在值改變時回傳 true（#321）：拖曳時每次滑鼠移動都會觸發，若停在同一個目標上也照樣更新狀態，
 * 整頁會一直重繪。用它擋掉沒有變化的更新。比較方式可自訂（預設 Object.is）。
 */
export function changeGate<T>(eq: (a: T, b: T) => boolean = Object.is): (v: T) => boolean {
  let has = false;
  let last: T;
  return (v: T) => {
    if (has && eq(last, v)) return false;
    has = true;
    last = v;
    return true;
  };
}
