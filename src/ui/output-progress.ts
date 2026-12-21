/** 批次輸出的進度（第 d 份／共 t 份）。 */
export interface ProgN {
  d: number;
  t: number;
}

/**
 * 批次輸出失敗時附在錯誤訊息後的「產生到第 N 份時中斷」（D31，#315）。
 * 傳入的必須是「當下」的進度（存在 ref 裡），不能是按下按鈕那次繪製時的狀態值。
 */
export function failedAtText(p: ProgN | null, failedAt: (d: number, t: number) => string): string {
  return p && p.d < p.t ? ` ${failedAt(p.d + 1, p.t)}` : '';
}

/** 進度同時寫進狀態（畫面用）與 ref（非同步的 catch 讀最新值用）。 */
export function progTracker(setState: (v: ProgN | null) => void): { set: (v: ProgN | null) => void; get: () => ProgN | null } {
  let cur: ProgN | null = null;
  return {
    set(v) {
      cur = v;
      setState(v);
    },
    get: () => cur,
  };
}
