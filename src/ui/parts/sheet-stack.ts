/**
 * 彈出面板的堆疊（#317）：面板可以疊兩層（例如手機課程名單面板裡再開「移到…」）。
 * 鍵盤（Esc、Tab 循環）只交給最上層的面板處理，關閉後焦點回到仍在畫面上的元素。
 */
const stack: symbol[] = [];

export function pushLayer(name = 'sheet'): symbol {
  const me = Symbol(name);
  stack.push(me);
  return me;
}

export function popLayer(me: symbol): void {
  const i = stack.lastIndexOf(me);
  if (i >= 0) stack.splice(i, 1);
}

export function isTopLayer(me: symbol): boolean {
  return stack.length > 0 && stack[stack.length - 1] === me;
}

export function layerCount(): number {
  return stack.length;
}

/** 關閉後要還原焦點的元素：開啟前的元素還在畫面上就回它，否則用備援（下一層面板或主要內容）。 */
export function focusTarget<T extends { isConnected: boolean }>(prev: T | null | undefined, fallback: () => T | null): T | null {
  return prev && prev.isConnected ? prev : fallback();
}
