// 讀使用者存在資料夾裡的 JSON 檔：記事本存檔會在開頭加 UTF-8 BOM，一律先去掉（#285）。純函式。
export function parseJsonText(text: string): unknown {
  return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
}
