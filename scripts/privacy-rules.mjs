// 隱私掃描的規則（純函式，方便單元測試）：repo 追蹤的檔案不得含學生資料檔（硬規則 5）。
// 涵蓋輸出文件，也涵蓋程式自己產生、含學生名單或評語的檔案（#348）：
//   *.sfh（設定檔，含學生名單）、審稿進度-*.json（逐生評語）、選課分組-*.json（分組結果）、
//   *.zip（個人回饋單打包）、Google 表單下載的 xls／xlsm／tsv／ods。
// 白名單：docs/ 底下的 pdf（文件用）、docs/samples/ 底下的示範用 .sfh（只能放虛構資料）。

export const FORBIDDEN_EXT = /\.(xlsx|xls|xlsm|csv|tsv|ods|docx|doc|pdf|sfh|zip)$/i;
export const FORBIDDEN_NAME = /(^|\/)(審稿進度|選課分組)-[^/]*\.json$/;
export const FORBIDDEN_DIRS = /^(sample-data\/private|output)\//;
export const ALLOW = [/^docs\/.+\.pdf$/i, /^docs\/samples\/[^/]+\.sfh$/i];

/** 回傳不得進 repo 的檔案（輸入是 git ls-files 的路徑清單）。 */
export function forbiddenFiles(files) {
  return files.filter(
    (f) =>
      ((FORBIDDEN_EXT.test(f) || FORBIDDEN_NAME.test(f)) && !ALLOW.some((re) => re.test(f))) ||
      FORBIDDEN_DIRS.test(f),
  );
}
