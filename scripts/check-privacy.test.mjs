import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { forbiddenFiles } from './privacy-rules.mjs';

describe('隱私掃描規則（#348）', () => {
  it('擋下程式產生、含學生資料的檔案', () => {
    const files = [
      '問卷小幫手設定.sfh',
      'some/dir/審稿進度-abc123.json',
      '選課分組-x.json',
      '個人回饋單.zip',
      '表單回應.xls',
      'a.xlsm',
      'a.tsv',
      'a.ods',
      'a.xlsx',
      'a.csv',
      'a.pdf',
    ];
    expect(forbiddenFiles(files)).toEqual(files);
  });

  it('放行一般程式檔、文件 pdf 與示範用 .sfh', () => {
    const ok = [
      'src/app/review.ts',
      'docs/guide.pdf',
      'docs/samples/示範設定.sfh',
      'package.json',
      'src/app/審稿進度說明.json',
    ];
    expect(forbiddenFiles(ok)).toEqual([]);
  });

  it('擋下私人資料夾', () => {
    expect(forbiddenFiles(['output/a.txt', 'sample-data/private/b.json'])).toHaveLength(2);
  });

  it('.gitignore 會忽略這些檔案（git check-ignore）', () => {
    const names = ['x.sfh', '審稿進度-a.json', '選課分組-b.json', 'c.zip', 'd.xls', 'e.xlsm', 'f.tsv', 'g.ods'];
    const out = execFileSync('git', ['-c', 'core.quotepath=false', 'check-ignore', '--no-index', ...names], { encoding: 'utf8' });
    expect(out.trim().split('\n').sort()).toEqual([...names].sort());
  });
});
