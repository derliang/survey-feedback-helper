// 測試共用：虛構的工作階段與記憶體資料夾（只給 *.test.ts 用，不會被程式匯入）。
import { tableFromCsv } from '../core';
import type { FolderStore } from '../storage';
import { analyzeColumns, detectScale } from './columns';
import { emptyCourseState } from './course-app';
import type { Session } from './store';

export function testSession(csv: string, roles: Record<string, string>, kind: Session['kind'], extra: Partial<Session> = {}): Session {
  const table = tableFromCsv(csv);
  const cols = analyzeColumns(table).map((c) => ({ ...c, role: (roles[c.header] ?? 'ignore') as never, confirm: false }));
  return {
    fileName: 't.csv', sourceLabel: 'Excel 檔', name: '測試問卷', table, cols, kind, kindReason: '', kindConfirmed: true,
    scale: detectScale(table, cols), scaleConfirmed: true, sheetPool: null, mappingConfirmed: true, recognition: null, surveyId: 's1', previousRows: null,
    rosterRows: null, rosterMixed: false, rosterSkipped: false, rosterName: '', resolutions: {}, excluded: [], titleMerges: {}, checkHandled: [], course: emptyCourseState(),
    demo: false, ...extra,
  };
}

/** 記憶體資料夾：files 可直接檢查；failRead 裡的檔名讀取時丟錯（模擬被同步程式鎖住）。 */
export function memStore(files: Record<string, string> = {}, name = 'A'): FolderStore & { files: Record<string, string>; failRead: Set<string>; writes: string[] } {
  const failRead = new Set<string>();
  const writes: string[] = [];
  return {
    kind: 'folder',
    name,
    files,
    failRead,
    writes,
    async read(f) {
      if (failRead.has(f)) throw new DOMException('locked', 'NotReadableError');
      return Object.hasOwn(files, f) ? files[f]! : null;
    },
    async write(f, text) {
      writes.push(f);
      files[f] = text;
    },
  };
}
