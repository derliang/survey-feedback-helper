// 「有新版本」：Service Worker 新版在等待時，沒有載入資料就直接更新，有資料就請使用者先輸出再更新（DESIGN 5.15、D53）。
import { getState, set } from './store';
import { pendingFolderWrites } from '../storage/fsa';
import { pendingDebouncedWrites } from '../storage/debounced-file';

let apply: (() => void) | null = null;
/** 延遲載入的模組（例如範本編輯器）自己登記「還有沒存的東西」的判斷，不必被首頁程式匯入。 */
const extraChecks = new Set<() => boolean>();
export function addUnsavedCheck(fn: () => boolean): void {
  extraChecks.add(fn);
}

/** 目前有沒有「換版會清掉」的內容（#276：含沒有資料夾時還沒下載的設定、排程中與寫入中的存檔、範本編輯器）。 */
export function hasUnsavedWork(): boolean {
  const s = getState();
  return (
    s.session != null ||
    s.dirty ||
    s.reviewUnsaved ||
    s.courseUnsaved ||
    s.route === 'editor' ||
    pendingFolderWrites() > 0 ||
    pendingDebouncedWrites() > 0 ||
    [...extraChecks].some((fn) => fn())
  );
}

/**
 * register-sw 發現新版在等待時呼叫。windows 是這個網站目前開著的視窗數（新版 SW 回報）。
 * 別的視窗可能還有資料，所以只有一個視窗、而且這個視窗也沒有資料時才自動換版（#339）。
 */
export function onUpdateWaiting(applyFn: () => void, windows = 1): void {
  apply = applyFn;
  if (windows <= 1 && !hasUnsavedWork()) return applyFn();
  set({ updateReady: true, updateDismissed: false });
}

export function applyUpdateNow(): void {
  apply?.();
}
