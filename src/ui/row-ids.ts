/**
 * 可刪除、可新增的清單列需要穩定的 key（#312、#332）：用索引當 key 時，刪掉中間一列，
 * Preact 會把下一列的資料套進被刪那列的 DOM，使用者改過的輸入框就顯示錯的值。
 * 這裡在元件內配一串與資料等長的 id（資料本身不加欄位，存檔格式不變）。
 */
let seq = 0;
const nextId = (): string => `r${++seq}`;

export class RowIds {
  private ids: string[] = [];
  /** 讓 id 數量與資料列數相同：多的從尾端補新 id，少的從尾端截掉。回傳目前的 id 陣列。 */
  sync(n: number): readonly string[] {
    while (this.ids.length < n) this.ids.push(nextId());
    if (this.ids.length > n) this.ids.length = n;
    return this.ids;
  }
  /** 刪除第 i 列時先呼叫，讓其後各列保留自己的 id。 */
  remove(i: number): void {
    this.ids.splice(i, 1);
  }
  /** 在第 i 列之前插入一列（i 等於長度即加在最後）。 */
  insert(i: number): void {
    this.ids.splice(i, 0, nextId());
  }
  /** 整批資料換掉（讀檔、清除）時重配。 */
  reset(): void {
    this.ids = [];
  }
}
