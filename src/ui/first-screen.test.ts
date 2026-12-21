import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

// #349：首頁 bundle 不要靜態帶著設定頁與「連接 Google」對話框
const staticImports = (file: string): string[] =>
  [...readFileSync(file, 'utf8').matchAll(/^import\s+(?!type\b)[^;]*?from\s+["']([^"']+)["']/gms)].map((m) => m[1]!);

describe('首頁不靜態載入大型畫面（#349）', () => {
  it('設定頁改成用到才載入', () => {
    expect(staticImports('src/ui/App.tsx').some((p) => /SettingsPage$/.test(p))).toBe(false);
    expect(readFileSync('src/ui/views/Misc.tsx', 'utf8')).not.toMatch(/SettingsPage/);
  });

  it('首頁與雲端提示只靜態載入「是否開放 Google」的小檔，對話框按下才載入', () => {
    for (const f of ['src/ui/views/Home.tsx', 'src/ui/views/CloudBackup.tsx', 'src/ui/App.tsx']) {
      expect(staticImports(f).some((p) => /\/GoogleConnect$/.test(p))).toBe(false);
    }
  });
});
