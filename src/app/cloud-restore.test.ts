// 從雲端硬碟讀回設定（DESIGN.md 5.51）：用記憶體裡的假雲端硬碟，走真正的 cloud.ts 與 store；資料虛構。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyFolderData, serializeFolderData } from '../storage/folder-data';
import type { FolderData, SavedSurvey } from '../storage';

const drive = { file: null as { id: string; modified: string; text: string } | null, readError: null as unknown, saves: 0 };
vi.mock('../google', () => ({
  createGoogleServices: () => ({
    drive: {
      readText: async () => {
        if (drive.readError) throw drive.readError;
        return drive.file && { ...drive.file };
      },
      saveText: async (_t: string, _n: string, text: string) => {
        drive.saves++;
        drive.file = { id: 'f1', modified: '2026-12-24T09:40:00Z', text };
        return 'f1';
      },
    },
  }),
}));
vi.stubGlobal('document', { documentElement: { setAttribute() {}, removeAttribute() {} } });

const survey = (id: string, lastUsed = '2026-12-01'): SavedSurvey => ({
  id, name: id, kind: 'opinion', sourceLabel: 'Excel 檔', headers: ['題目'], mapping: {}, labels: {}, scale: { min: 1, max: 5 }, lastUsed, rowCount: 1, rosterId: null,
});
const roster = (id: string, ...names: string[]) => ({ id, name: id, students: names.map((name, i) => ({ class: '甲', seat: i + 1, name })) });
const data = (p: Partial<FolderData>): FolderData => ({ ...emptyFolderData(), ...p });

let store: typeof import('./store');
let cloud: typeof import('./cloud');
beforeEach(async () => {
  Object.assign(drive, { file: null, readError: null, saves: 0 });
  vi.resetModules();
  store = await import('./store');
  cloud = await import('./cloud');
  cloud.setCloudToken('tok');
});

describe('找雲端備份檔', () => {
  it('找到：帶回內容與最後更新時間，本機不動', async () => {
    drive.file = { id: 'f1', modified: '2026-12-24T09:40:00Z', text: serializeFolderData(data({ surveys: [survey('b')] })) };
    const r = await store.findCloudBackup();
    expect(r).toMatchObject({ status: 'ok', modified: '2026-12-24T09:40:00Z' });
    expect(store.getState().data.surveys).toEqual([]);
    expect(drive.saves).toBe(0);
  });
  it('沒有檔案／讀不出來／連不上／沒登入分開回報', async () => {
    expect(await store.findCloudBackup()).toEqual({ status: 'none' });
    drive.file = { id: 'f1', modified: '', text: '{壞掉' };
    expect(await store.findCloudBackup()).toEqual({ status: 'bad' });
    drive.readError = new TypeError('Failed to fetch');
    expect(await store.findCloudBackup()).toEqual({ status: 'net' });
    cloud.setCloudToken(null);
    expect(await store.findCloudBackup()).toEqual({ status: 'login' });
    expect(drive.saves).toBe(0);
  });
});

describe('讀回是合併', () => {
  it('同一份問卷留較新的；同一份名單兩邊的學生都留', async () => {
    store.set({ data: data({ surveys: [survey('a', '2026-12-10')], rosters: [roster('r', '王小明', '這台才有')] }) });
    await store.restoreFromCloud(data({ surveys: [survey('a', '2026-12-01'), survey('b')], rosters: [roster('r', '王小明', '陳小華')] }));
    const d = store.getState().data;
    expect(d.surveys.map((s) => [s.id, s.lastUsed]).sort()).toEqual([['a', '2026-12-10'], ['b', '2026-12-01']]);
    expect(d.rosters[0]!.students.map((s) => s.name).sort()).toEqual(['王小明', '這台才有', '陳小華'].sort());
    expect(store.getState().toast).toContain('已讀回 2 份問卷設定、1 份名單');
    // 沒有資料夾：不能說「也存進資料夾了」
    expect(store.getState().toast).not.toContain('資料夾');
    // 備份開關沒開：不上傳
    expect(drive.saves).toBe(0);
  });
  it('備份開著：合併後上傳，覆蓋詢問解除', async () => {
    const theirs = data({ surveys: [survey('b')] });
    drive.file = { id: 'f1', modified: '2026-12-24T09:40:00Z', text: serializeFolderData(theirs) };
    store.set({ data: data({ surveys: [survey('a')] }), prefs: { ...store.getState().prefs, cloudBackup: true } });
    await store.backupToDrive();
    expect(store.getState().cloudGuard).not.toBeNull();
    await store.restoreFromCloud(theirs);
    expect(store.getState().cloudGuard).toBeNull();
    expect(drive.saves).toBe(1);
    expect(store.getState().toast).toContain('已讀回 1 份問卷設定');
  });
});
