import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  buildVersionJson,
  changelogHint,
  changelogSection,
  isValidVersion,
  nodeVersionProblem,
  RELEASE_AUTHOR,
  releaseBlockers,
  releaseNotes,
  tagName,
  taipeiDate,
} from './release-meta.mjs';

const SHA = 'a'.repeat(40);

describe('版號與日期', () => {
  it('只接受 x.y.z', () => {
    expect(isValidVersion('1.0.0')).toBe(true);
    for (const v of ['1.0', 'v1.0.0', '1.0.0-beta', '', undefined]) expect(isValidVersion(v)).toBe(false);
  });
  it('日期用台北時間（UTC 16:00 已是隔天）', () => {
    expect(taipeiDate(new Date('2026-10-31T15:59:00Z'))).toBe('2026-10-31');
    expect(taipeiDate(new Date('2026-10-31T16:00:00Z'))).toBe('2026-11-01');
  });
  it('tag 名稱', () => expect(tagName('1.2.3')).toBe('v1.2.3'));
});

describe('version.json', () => {
  it('欄位與格式', () => {
    const j = buildVersionJson({ version: '0.1.0', commit: SHA, now: new Date('2026-11-01T02:00:00Z') });
    expect(j).toEqual({ version: '0.1.0', releaseDate: '2026-11-01', commit: SHA });
    expect(j.releaseDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it('壞版號或壞 SHA 會丟錯', () => {
    expect(() => buildVersionJson({ version: 'x', commit: SHA })).toThrow();
    expect(() => buildVersionJson({ version: '1.0.0', commit: 'abc' })).toThrow();
  });
});

describe('CHANGELOG 區段', () => {
  const text = '# x\n\n## [Unreleased]\n- a\n\n## [0.2.0] - 2026-11-02\n- new\n\n## [0.1.0] - 2026-11-01\n- first\n';
  it('取出指定版本內文', () => {
    expect(changelogSection(text, '0.2.0')).toBe('- new');
    expect(changelogSection(text, '0.1.0')).toBe('- first');
    expect(changelogSection(text, '9.9.9')).toBeNull();
  });
  it('提示與 Release 說明', () => {
    expect(changelogHint(text, '0.1.0')).toContain('已有');
    expect(changelogHint(text, '9.9.9')).toContain('還沒有');
    expect(releaseNotes(text, '0.1.0', SHA)).toContain(`main @ ${SHA}`);
  });
});

describe('release.mjs dry-run 不動遠端', () => {
  const src = readFileSync(new URL('./release.mjs', import.meta.url), 'utf8');
  it('push、tag、gh release 都只在 --yes 區塊內', () => {
    const idx = src.indexOf('if (!publish) {');
    for (const needle of ["'push'", "'tag'", "'release', 'create'"]) {
      expect(src.indexOf(needle)).toBeGreaterThan(idx);
    }
  });
});

describe('發布前的阻擋條件（#354）', () => {
  const text = '## [Unreleased]\n- a\n\n## [0.2.0] - 2026-11-02\n- new\n';
  it('CHANGELOG 沒有這個版本的區段時擋下', () => {
    expect(releaseBlockers({ changelog: text, version: '0.3.0' })).toHaveLength(1);
    expect(releaseBlockers({ changelog: text, version: '0.3.0' })[0]).toContain('## [0.3.0]');
    expect(releaseBlockers({ changelog: text, version: '0.2.0' })).toEqual([]);
  });
  it('release.mjs 在 --yes 時對 releaseBlockers 的結果 fail()', () => {
    const src = readFileSync(new URL('./release.mjs', import.meta.url), 'utf8');
    expect(src).toMatch(/releaseBlockers\(/);
    expect(src).toMatch(/for \(const p of blockers\)[\s\S]{0,80}if \(publish\) fail\(p\)/);
  });
  it('Node 主版號', () => {
    expect(nodeVersionProblem('24.3.0')).toBeNull();
    expect(nodeVersionProblem('v24.0.0')).toBeNull();
    expect(nodeVersionProblem('22.24.0')).toContain('Node 24');
    expect(nodeVersionProblem('26.0.0')).toContain('Node 24');
  });
  it('署名一律用 derliang，release.mjs 不再依電腦名稱決定', () => {
    expect(RELEASE_AUTHOR.name).toBe('derliang');
    expect(RELEASE_AUTHOR.email).toMatch(/derliang@users\.noreply\.github\.com$/);
    const src = readFileSync(new URL('./release.mjs', import.meta.url), 'utf8');
    expect(src).not.toMatch(/hostname|Claude-laptop|Claude-desktop|noreply@anthropic/);
  });
  it('package.json 宣告 engines（Node 24、npm 11）', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(pkg.engines).toEqual({ node: '>=24 <25', npm: '>=11' });
  });
});

describe('發布時保留最近幾版的 assets（#339）', () => {
  it('assets/ 底下只刪不在任何保留清單裡的舊檔；其他檔案全部換新', async () => {
    const { pagesFilesToRemove } = await import('./release-meta.mjs');
    const current = ['index.html', 'sw.js', 'version.json', '.nojekyll', 'assets/a-1.js', 'assets/b-1.js', 'assets/c-0.js', 'fonts/NotoSansTC-VF.woff2', 'icons/x.png'];
    const keep = [['index.html', 'assets/a-1.js'], ['assets/b-1.js']];
    const removed = pagesFilesToRemove(current, keep);
    expect(removed).toContain('assets/c-0.js');
    expect(removed).not.toContain('assets/a-1.js');
    expect(removed).not.toContain('assets/b-1.js');
    expect(removed).toEqual(expect.arrayContaining(['index.html', 'sw.js', 'version.json', '.nojekyll', 'fonts/NotoSansTC-VF.woff2', 'icons/x.png']));
  });

  it('沒有任何保留清單（舊版沒有 files.json）時 assets 全部保留，不冒險刪', async () => {
    const { pagesFilesToRemove } = await import('./release-meta.mjs');
    expect(pagesFilesToRemove(['index.html', 'assets/a.js'], [])).toEqual(['index.html']);
  });

  it('不會碰 .git', async () => {
    const { pagesFilesToRemove } = await import('./release-meta.mjs');
    expect(pagesFilesToRemove(['.git', '.git/HEAD', 'index.html'], [[]])).toEqual(['index.html']);
  });

  it('讀檔案清單：files.json 優先，沒有就用 precache.json；壞掉的回 null', async () => {
    const { parseFileList } = await import('./release-meta.mjs');
    expect(parseFileList('["assets/a.js","index.html"]')).toEqual(['assets/a.js', 'index.html']);
    expect(parseFileList('not json')).toBeNull();
    expect(parseFileList('{"a":1}')).toBeNull();
  });
});
