// 鍵盤操作的純函式（不碰 DOM，方便單元測試）。

/** 「移到…」面板按 Enter（#318）：只有焦點在選項列上才當作「確認移動」，其他按鈕（✕、取消）交給原生行為。 */
export function moveEnterConfirms(key: string, target: { closest(sel: string): unknown } | null, picked: boolean): boolean {
  return key === 'Enter' && picked && !!target && !!target.closest('[data-move-opt]');
}

/** 投影唱票的數字鍵（#320）：只有 1～9，對應前 9 位候選人；第 10 位起沒有數字鍵（卡片也不標鍵位）。 */
export function tallyKeyIndex(key: string, n: number): number | null {
  if (!/^[1-9]$/.test(key)) return null;
  const i = Number(key) - 1;
  return i < n ? i : null;
}

/** 候選人卡片上標的鍵位：前 9 位顯示 1～9，其餘不顯示。 */
export function tallyKeyLabel(i: number): string | null {
  return i >= 0 && i < 9 ? String(i + 1) : null;
}

/** 唱票中按 Esc：還沒唱任何票就直接離開；已唱過要先確認（離開會清除計數）。 */
export function tallyEscape(read: number): 'close' | 'confirm' {
  return read > 0 ? 'confirm' : 'close';
}

/**
 * 漫遊焦點（roving tabindex，#328、#329）：一組項目只有一個 Tab 停駐點，方向鍵在組內移動。
 * 回傳新的索引；不是方向鍵或 Home／End 時回傳 null（交給原生行為）。到頭會繞回。
 */
export function rovingNext(key: string, i: number, n: number): number | null {
  if (n <= 0) return null;
  const cur = i < 0 ? 0 : i;
  if (key === 'ArrowRight' || key === 'ArrowDown') return (cur + 1) % n;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (cur - 1 + n) % n;
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  return null;
}

/** 單選群組的 Tab 停駐點（#329）：選中的那一項是 0；都沒選時第一項是 0；其餘 -1。 */
export function radioTabIndex(on: boolean, i: number, anyOn: boolean): 0 | -1 {
  return on || (!anyOn && i === 0) ? 0 : -1;
}
