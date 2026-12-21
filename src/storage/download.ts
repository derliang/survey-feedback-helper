// 下載退回：不支援資料夾的瀏覽器用（設定檔與名單要自己下載保存），以及輸出的 xlsx／docx／PDF／zip。
// 檔案由老師自己決定存哪裡，不寫入瀏覽器儲存空間。

/** 物件網址保留多久才釋放。太早釋放時 Firefox、Safari 的大檔下載會失敗（FileSaver.js 用 40 秒，#344）。 */
export const REVOKE_DELAY_MS = 40_000;

function downloadBlob(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

/** 下載文字檔（設定檔、審稿進度等）。 */
export function downloadText(fileName: string, text: string, mime = 'application/json'): void {
  downloadBlob(fileName, new Blob([text], { type: `${mime};charset=utf-8` }));
}

/** 下載二進位檔（輸出的 xlsx／docx／PDF／zip）。 */
export function downloadBytes(fileName: string, bytes: Uint8Array, mime: string): void {
  downloadBlob(fileName, new Blob([bytes as BlobPart], { type: mime }));
}
