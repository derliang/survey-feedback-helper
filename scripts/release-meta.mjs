// 發布中繼資料的純函式（版號、台北日期、version.json、CHANGELOG 區段）。不碰 git 與檔案系統，方便單元測試。
// version.json 只放版本資訊，不含任何學生資料。見 docs/decisions/2026-11-01-發布版本資訊.md。

const SEMVER = /^\d+\.\d+\.\d+$/;

export function isValidVersion(v) {
  return typeof v === 'string' && SEMVER.test(v);
}

/** 台北時間的 YYYY-MM-DD（不依賴執行電腦的時區）。 */
export function taipeiDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function buildVersionJson({ version, commit, now = new Date() }) {
  if (!isValidVersion(version)) throw new Error(`版號格式不正確：${version}（需為 x.y.z）`);
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('commit 必須是完整的 40 碼 SHA');
  return { version, releaseDate: taipeiDate(now), commit };
}

export const tagName = (version) => `v${version}`;

/** 取出 CHANGELOG 裡 `## [version]` 區段的內文；找不到回傳 null。 */
export function changelogSection(text, version) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith(`## [${version}]`));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && l.startsWith('## ['));
  if (end < 0) end = lines.length;
  return lines.slice(start + 1, end).join('\n').trim();
}

/** 給發布者看的提示：CHANGELOG 有沒有這個版本的區段。 */
export function changelogHint(text, version) {
  if (changelogSection(text, version)) return `CHANGELOG 已有 [${version}] 區段，將作為 GitHub Release 說明。`;
  return `CHANGELOG 還沒有 [${version}] 區段：請在發布前把 [Unreleased] 的內容移到 ## [${version}] - YYYY-MM-DD；沒有區段時 Release 說明只會寫來源 SHA。`;
}

/** gh-pages commit 與 tag 的署名：依去識別化規則一律用公開代號 derliang（#354）。 */
export const RELEASE_AUTHOR = Object.freeze({ name: 'derliang', email: '125885955+derliang@users.noreply.github.com' });

/** 專案要求的 Node 主版號（CLAUDE.md：Node 24、npm 11）。 */
export const REQUIRED_NODE_MAJOR = 24;

/** Node 版本不符時回傳說明，符合時回傳 null。 */
export function nodeVersionProblem(nodeVersion) {
  const major = Number(String(nodeVersion).replace(/^v/, '').split('.')[0]);
  if (major === REQUIRED_NODE_MAJOR) return null;
  return `目前是 Node ${nodeVersion}，專案要求 Node ${REQUIRED_NODE_MAJOR}（CLAUDE.md）；建置結果可能與正式環境不同`;
}

/**
 * 正式發布（--yes）前必須排除的問題（#354）。dry-run 只提醒。
 * 目前：CHANGELOG 沒有這個版本的區段時，Release 說明會變成「（CHANGELOG 尚無此版本區段）」，所以擋下。
 */
export function releaseBlockers({ changelog, version }) {
  const problems = [];
  if (!changelogSection(changelog, version)) {
    problems.push(`CHANGELOG 沒有 ## [${version}] 區段：請先把 [Unreleased] 的內容移到 ## [${version}] - YYYY-MM-DD`);
  }
  return problems;
}

export function releaseNotes(text, version, commit) {
  const section = changelogSection(text, version);
  return `${section ?? '（CHANGELOG 尚無此版本區段）'}\n\n來源：main @ ${commit}`;
}

/** 發布時從 gh-pages 最近幾次 commit 讀 files.json（沒有就讀 precache.json）的次數（#339）。 */
export const KEEP_RELEASES = 3;

/** 解析 files.json／precache.json：字串陣列才算數，否則回 null。 */
export function parseFileList(text) {
  try {
    const v = JSON.parse(text);
    return Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : null;
  } catch {
    return null;
  }
}

/**
 * 換上新版 dist 前要從 gh-pages 工作樹刪掉的檔案（相對路徑，不含 .git）。
 * assets/ 底下是有雜湊檔名的程式，舊分頁可能還會延遲載入，所以只刪「不在最近幾版清單裡」的；
 * 一份清單都讀不到時全部保留，不冒險刪。其他檔案（index.html、sw.js 等）一律換新。
 */
export function pagesFilesToRemove(current, keepLists) {
  const keep = new Set(keepLists.flat());
  return current.filter((f) => {
    if (f === '.git' || f.startsWith('.git/')) return false;
    if (!f.startsWith('assets/')) return true;
    return keepLists.length > 0 && !keep.has(f);
  });
}
