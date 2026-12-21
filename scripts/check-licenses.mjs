// 授權與費用檢查：
// 1. package-lock.json 裡所有套件（含間接相依、巢狀 node_modules、開發相依）的授權必須在 GPL-3.0 相容清單內
// 2. package.json 直接相依的每個套件必須登錄在 docs/third-party.md（以表格第一欄完整比對）
// 費用無法由程式判斷，登錄表的「費用」欄由人工核對；本腳本只檢查沒有登錄的套件。規則見 license-rules.mjs。
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lockLicenseProblems, unregistered } from './license-rules.mjs';

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const readInstalled = (path) => {
  const file = join(path, 'package.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
};
const { problems, count } = lockLicenseProblems(lock, readInstalled);

const root = JSON.parse(readFileSync('package.json', 'utf8'));
const direct = Object.keys({ ...root.dependencies, ...root.devDependencies });
for (const name of unregistered(direct, readFileSync('docs/third-party.md', 'utf8'))) {
  problems.push(`${name}: 未登錄於 docs/third-party.md`);
}

if (problems.length > 0) {
  console.error('授權與費用檢查失敗：');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log(`授權與費用檢查通過（package-lock.json 共 ${count} 個套件；直接相依 ${direct.length} 個皆已登錄）`);
