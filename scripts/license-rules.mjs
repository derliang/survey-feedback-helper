// 授權檢查的規則（純函式，方便單元測試）。check-licenses.mjs 讀檔後呼叫這裡。

// 與 GPL-3.0 相容的寬鬆授權（依 FSF 相容清單）
export const COMPATIBLE = new Set([
  'MIT', 'MIT-0', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'Zlib', 'Apache-2.0',
  'Unlicense', 'CC0-1.0', 'BlueOak-1.0.0', 'Python-2.0', 'CC-BY-4.0', 'GPL-3.0', 'GPL-3.0-only',
  'GPL-3.0-or-later', 'LGPL-3.0', 'LGPL-3.0-only', 'LGPL-3.0-or-later', 'MPL-2.0', 'OFL-1.1',
]);

export function licenseOf(pkg) {
  const l = pkg.license ?? (Array.isArray(pkg.licenses) ? pkg.licenses.map((x) => x.type).join(' OR ') : undefined);
  return typeof l === 'object' && l !== null ? l.type : l;
}

export function isCompatible(expr) {
  // 例如 "(MIT OR Apache-2.0)"：OR 時任一相容即可，AND 時全部都要
  const cleaned = expr.replace(/[()]/g, ' ');
  const orParts = cleaned.split(/\s+OR\s+/);
  return orParts.some((part) => part.split(/\s+AND\s+/).every((id) => COMPATIBLE.has(id.trim())));
}

/** lockfile 路徑（node_modules/a/node_modules/@b/c）→ 套件名（@b/c）。 */
export function nameFromLockPath(path) {
  const i = path.lastIndexOf('node_modules/');
  return path.slice(i + 'node_modules/'.length);
}

/**
 * 逐筆檢查 package-lock.json（v2／v3）的 packages，含巢狀 node_modules 與開發相依（#353）。
 * lock 沒寫授權時，用 readInstalled(path) 讀已安裝的 package.json 補（回傳 undefined 表示沒裝）。
 */
export function lockLicenseProblems(lock, readInstalled = () => undefined) {
  const problems = [];
  let count = 0;
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    if (!path || !path.includes('node_modules/') || entry.link) continue;
    count++;
    const name = entry.name ?? nameFromLockPath(path);
    const id = `${name}@${entry.version ?? '?'}（${path}）`;
    const lic = licenseOf(entry) ?? (() => {
      const pkg = readInstalled(path);
      return pkg ? licenseOf(pkg) : undefined;
    })();
    if (!lic) problems.push(`${id}: 沒有授權欄位`);
    else if (!isCompatible(lic)) problems.push(`${id}: 授權 ${lic} 不在相容清單`);
  }
  return { problems, count };
}

/** docs/third-party.md 表格第一欄的套件名（去掉反引號）；不用子字串比對，避免 vitest 的登錄滿足 vite（#353）。 */
export function registeredNames(markdown) {
  const names = new Set();
  for (const line of markdown.split(/\r?\n/)) {
    if (!line.startsWith('|')) continue;
    const first = line.split('|')[1]?.trim().replace(/`/g, '');
    if (!first || /^-+$/.test(first)) continue;
    names.add(first);
  }
  return names;
}

export function unregistered(direct, markdown) {
  const names = registeredNames(markdown);
  return direct.filter((n) => !names.has(n));
}
