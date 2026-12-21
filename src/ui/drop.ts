/**
 * 整個視窗的拖放（#316）：檔案沒放進首頁的拖放框時，瀏覽器預設會直接打開檔案（csv 顯示原文、xlsx 被下載），
 * 整個程式就被換掉。這裡決定 window 層級收到拖放時要做什麼。
 * - ignore：不是檔案（例如拖一段文字進輸入框），或拖放框已經處理過，交給原本的行為。
 * - open：在首頁，整頁都當拖放區，直接開檔。
 * - block：在其他頁，只擋掉瀏覽器的預設行為，並提示回首頁再拖。
 */
export type DropAction = 'ignore' | 'open' | 'block';

export function dropAction(types: readonly string[] | null | undefined, route: string, handled: boolean): DropAction {
  if (handled || !types || !Array.from(types).includes('Files')) return 'ignore';
  return route === 'home' ? 'open' : 'block';
}

/** dragleave 時游標是否真的離開了框（移到框內的子元素也會觸發 dragleave，不能就此取消高亮）。 */
export function leftBox(box: { contains(n: unknown): boolean }, related: unknown): boolean {
  return !(related && box.contains(related));
}
