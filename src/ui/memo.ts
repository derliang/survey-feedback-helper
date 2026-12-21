/**
 * 單格記憶（#322）：依呼叫端指定的相依值（以 Object.is 逐一比較）記住上一次的結果。
 * 用在元件 render 中、條件式 return 之後不能放 useMemo 的衍生計算，例如統計頁每打一個字都會重繪，
 * 但整張表的掃描只有在表格、欄位設定改變時才需要重算。
 */
export function memoLast<A extends unknown[], R>(fn: (...a: A) => R, deps: (...a: A) => readonly unknown[]): (...a: A) => R {
  let last: readonly unknown[] | null = null;
  let value: R;
  return (...a: A): R => {
    const d = deps(...a);
    if (last && last.length === d.length && last.every((x, i) => Object.is(x, d[i]))) return value;
    value = fn(...a);
    last = d;
    return value;
  };
}
