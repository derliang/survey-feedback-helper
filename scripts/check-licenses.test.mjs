import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { isCompatible, lockLicenseProblems, nameFromLockPath, registeredNames, unregistered } from './license-rules.mjs';

describe('授權檢查（#353）', () => {
  it('SPDX 運算式', () => {
    expect(isCompatible('MIT')).toBe(true);
    expect(isCompatible('(MIT OR SSPL)')).toBe(true);
    expect(isCompatible('MIT AND SSPL')).toBe(false);
    expect(isCompatible('SSPL')).toBe(false);
  });

  it('巢狀 node_modules 也會檢查', () => {
    const lock = {
      packages: {
        '': { name: 'root' },
        'node_modules/docx': { version: '9.0.0', license: 'MIT' },
        'node_modules/docx/node_modules/nanoid': { version: '5.0.0', license: 'SSPL' },
        'node_modules/vitest': { version: '5.0.0', license: 'MIT', dev: true },
      },
    };
    const { problems, count } = lockLicenseProblems(lock);
    expect(count).toBe(3);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('nanoid@5.0.0');
  });

  it('lock 沒寫授權時讀已安裝的 package.json；都沒有就報錯', () => {
    const lock = { packages: { 'node_modules/a': { version: '1.0.0' }, 'node_modules/b': { version: '1.0.0' } } };
    const { problems } = lockLicenseProblems(lock, (p) => (p === 'node_modules/a' ? { license: 'ISC' } : undefined));
    expect(problems).toEqual(['b@1.0.0（node_modules/b）: 沒有授權欄位']);
  });

  it('套件名取自路徑最後一段 node_modules', () => {
    expect(nameFromLockPath('node_modules/a/node_modules/@b/c')).toBe('@b/c');
  });

  it('登錄表用第一欄完整比對，vitest 不能代替 vite', () => {
    const md = '| 套件 | 版本 |\n|---|---|\n| vitest | 5 |\n| `docx` | 9 |\n\n說明裡提到 vite 也不算\n';
    expect([...registeredNames(md)]).toEqual(['套件', 'vitest', 'docx']);
    expect(unregistered(['vite', 'vitest', 'docx'], md)).toEqual(['vite']);
  });

  it('目前的 package-lock.json 與登錄表都通過', () => {
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
    expect(lockLicenseProblems(lock).problems).toEqual([]);
    const root = JSON.parse(readFileSync('package.json', 'utf8'));
    const direct = Object.keys({ ...root.dependencies, ...root.devDependencies });
    expect(unregistered(direct, readFileSync('docs/third-party.md', 'utf8'))).toEqual([]);
  });
});
