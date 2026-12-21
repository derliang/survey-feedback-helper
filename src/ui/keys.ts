// 鍵盤操作的純函式（不碰 DOM，方便單元測試）。

/** 「移到…」面板按 Enter（#318）：只有焦點在選項列上才當作「確認移動」，其他按鈕（✕、取消）交給原生行為。 */
export function moveEnterConfirms(key: string, target: { closest(sel: string): unknown } | null, picked: boolean): boolean {
  return key === 'Enter' && picked && !!target && !!target.closest('[data-move-opt]');
}
