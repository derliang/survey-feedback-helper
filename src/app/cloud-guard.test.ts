// 開始備份前的覆蓋保護（DESIGN.md 5.49）：用記憶體裡的假雲端硬碟，走真正的 cloud.ts 與 store。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyFolderData, parseFolderData, serializeFolderData } from '../storage/folder-data';
import type { FolderData, SavedSurvey } from '../storage';

const drive = { file: null as { id: string; modified: string; text: string } | null, readError: null as unknown, reads: 0, saves: 0 };
vi.mock('../google', () => ({
  createGoogleServices: () => ({
    drive: {
      readText: async () => {
        drive.reads++;
        if (drive.readError) throw drive.readError;
        return drive.file && { ...drive.file };
      },
      saveText: async (_t: string, _n: string, text: string) => {
        drive.saves++;
        drive.file = { id: drive.file?.id ?? 'f1', modified: '2026-12-24T09:40:00Z', text };
        return drive.file.id;
      },
    },
  }),
}));
vi.stubGlobal('document', { documentElement: { setAttribute() {}, removeAttribute() {} } });

const survey = (id: string, lastUsed = '2026-12-01'): SavedSurvey => ({
  id, name: id, kind: 'opinion', sourceLabel: 'Excel 檔', headers: ['題目'], mapping: {}, labels: {}, scale: { min: 1, max: 5 }, lastUsed, rowCount: 1, rosterId: null,
});
const roster = (id: string, ...names: string[]) => ({ id, name: id, students: names.map((name, i) => ({ class: '甲', seat: i + 1, name })) });
const lib = (...texts: string[]) => [{ id: 'c1', name: '鼓勵', phrases: texts.map((text) => ({ title: text, text })) }];
const data = (p: Partial<FolderData>): FolderData => ({ ...emptyFolderData(), ...p });
const LOCAL = data({ surveys: [survey('a')], rosters: [roster('r', '王小明')], phrases: lib('很好') });
const inCloud = (d: FolderData | string) => {
  drive.file = { id: 'f1', modified: '2026-12-24T09:40:00Z', text: typeof d === 'string' ? d : serializeFolderData(d) };
};
const cloudNow = () => parseFolderData(drive.file!.text);

let store: typeof import('./store');
let cloud: typeof import('./cloud');
beforeEach(async () => {
  Object.assign(drive, { file: null, readError: null, reads: 0, saves: 0 });
  // 「這次開啟」的紀錄都在模組裡：每個測試重新載入，等於重新開一個分頁
  vi.resetModules();
  store = await import('./store');
  cloud = await import('./cloud');
  store.set({ data: LOCAL, prefs: { ...store.getState().prefs, cloudBackup: true } });
  cloud.setCloudToken('tok');
});

describe('雲端有這台沒有的資料：先問，不上傳', () => {
  const cases: [string, FolderData][] = [
    ['雲端有本機沒有的問卷設定', data({ surveys: [survey('a'), survey('b')] })],
    ['雲端有本機沒有的名單', data({ rosters: [roster('r2')] })],
    ['同一份問卷雲端的上次使用日期較新', data({ surveys: [survey('a', '2026-12-02')] })],
    ['同一份名單雲端有本機沒有的學生', data({ rosters: [roster('r', '王小明', '陳小華')] })],
    ['雲端有本機沒有的常用評語', data({ phrases: lib('很好', '繼續加油') })],
  ];
  it.each(cases)('%s', async (_name, theirs) => {
    inCloud(theirs);
    await store.backupToDrive();
    expect(store.getState().cloudGuard).toMatchObject({ open: true, modified: '2026-12-24T09:40:00Z', data: theirs });
    expect(drive.saves).toBe(0);
    expect(cloudNow()).toEqual(theirs);
  });
});

describe('可以直接上傳：不詢問', () => {
  it('雲端還沒有檔案：直接建立', async () => {
    await store.backupToDrive();
    expect(store.getState().cloudGuard).toBeNull();
    expect(cloudNow()).toEqual(LOCAL);
  });
  it('雲端的本機都有：直接上傳，同一次開啟只檢查一次', async () => {
    inCloud(data({ surveys: [survey('a', '2026-11-30')], rosters: [roster('r')], phrases: lib('很好') }));
    await store.backupToDrive();
    await store.backupToDrive();
    expect(store.getState().cloudGuard).toBeNull();
    expect(cloudNow()).toEqual(LOCAL);
    expect(drive).toMatchObject({ reads: 1, saves: 2 });
  });
});

describe('讀不到或讀不出：不上傳', () => {
  it.each([
    ['連不上', 0, 'network'],
    ['權杖過期', 401, 'auth'],
  ])('%s：照存檔失敗提示，下次再檢查', async (_n, status, kind) => {
    // 模組重新載入過，錯誤類別要拿同一份
    const { GoogleApiError } = await import('../google/types');
    const err = status ? new GoogleApiError(status) : new TypeError('fetch');
    inCloud(data({ surveys: [survey('b')] }));
    drive.readError = err;
    await store.backupToDrive();
    expect(store.getState()).toMatchObject({ cloudAlert: kind, cloud: { paused: kind }, cloudGuard: null });
    expect(drive.saves).toBe(0);
    drive.readError = null;
    cloud.setCloudToken('tok2');
    await store.backupToDrive();
    expect(drive.saves).toBe(0);
    expect(store.getState().cloudGuard?.open).toBe(true);
    expect(store.getState().cloud.paused).toBeNull();
  });
  it.each(['{壞掉', '{"version":2,"surveys":[]}', ''])('內容讀不出來（%j）：問，不蓋掉', async (text) => {
    inCloud(text);
    await store.backupToDrive();
    expect(store.getState().cloudGuard).toMatchObject({ open: true, data: null });
    expect(drive.file!.text).toBe(text);
  });
});

describe('老師的選擇', () => {
  const THEIRS = data({ surveys: [survey('b'), survey('c')], rosters: [roster('r2', '陳小華')], phrases: lib('繼續加油') });

  it('先讀回來：合併到本機、上傳合併結果，提示讀回幾份', async () => {
    inCloud(THEIRS);
    await store.backupToDrive();
    await store.answerCloudGuard('merge');
    const s = store.getState();
    expect(s.data.surveys.map((x) => x.id).sort()).toEqual(['a', 'b', 'c']);
    expect(s.data.rosters.map((x) => x.id).sort()).toEqual(['r', 'r2']);
    expect(cloudNow()).toEqual(s.data);
    expect(s.cloudGuard).toBeNull();
    expect(s.toast).toBe('已讀回 2 份問卷設定、1 份名單。');
  });

  it('先讀回來：同一份名單兩邊的學生都留，以雲端為主、補上這台多出的人', async () => {
    const list = (name: string, ...s: [number, string][]) => [{ id: 'r', name, students: s.map(([seat, n]) => ({ class: '甲', seat, name: n })) }];
    store.set({ data: data({ rosters: list('這台', [1, '王小明'], [3, '林小美']) }) });
    inCloud(data({ rosters: list('雲端', [1, '王小明'], [2, '陳小華']) }));
    await store.backupToDrive();
    await store.answerCloudGuard('merge');
    const want = list('雲端', [1, '王小明'], [2, '陳小華'], [3, '林小美']);
    expect(store.getState().data.rosters).toEqual(want);
    expect(cloudNow().rosters).toEqual(want);
  });

  it('用這台的資料蓋掉：直接上傳，重新登入也不再問', async () => {
    inCloud(THEIRS);
    await store.backupToDrive();
    await store.answerCloudGuard('overwrite');
    expect(cloudNow()).toEqual(LOCAL);
    store.set({ data: data({ surveys: [survey('z')] }) });
    cloud.setCloudToken('tok2');
    await store.backupToDrive();
    expect(store.getState().cloudGuard).toBeNull();
    expect(cloudNow().surveys.map((x) => x.id)).toEqual(['z']);
  });

  it('先不要備份：開關不變、之後自動觸發的不上傳也不再彈；自己按「立即存一次」才再問', async () => {
    inCloud(THEIRS);
    await store.backupToDrive();
    await store.answerCloudGuard('later');
    await store.persist(data({ surveys: [survey('a'), survey('d')] }));
    await store.backupToDrive();
    expect(store.getState().prefs.cloudBackup).toBe(true);
    expect(store.getState().cloudGuard?.open).toBe(false);
    expect(drive).toMatchObject({ reads: 1, saves: 0 });
    await store.backupToDrive(true);
    expect(store.getState().cloudGuard?.open).toBe(true);
    expect(drive.saves).toBe(0);
  });

  it('中斷連線後重新登入：會再檢查並維持暫停，但自動觸發不再彈第二次', async () => {
    inCloud(THEIRS);
    await store.backupToDrive();
    await store.answerCloudGuard('later');
    store.disconnectGoogle();
    expect(store.getState().cloudGuard).toBeNull();
    cloud.setCloudToken('tok2');
    await store.backupToDrive();
    expect(store.getState().cloudGuard?.open).toBe(false);
    expect(drive.saves).toBe(0);
  });
});

describe('檢查通過之後又換了資料來源', () => {
  it('換帳號登入：重新檢查那個帳號的檔案', async () => {
    await store.backupToDrive();
    drive.file = { id: 'other', modified: '', text: serializeFolderData(data({ surveys: [survey('b')] })) };
    cloud.setCloudToken('tok-other');
    await store.backupToDrive();
    expect(store.getState().cloudGuard?.open).toBe(true);
    expect(cloudNow().surveys.map((x) => x.id)).toEqual(['b']);
  });
  it('忘記資料夾後只做了一份新問卷：不會拿它蓋掉雲端', async () => {
    await store.backupToDrive();
    await store.forgetThisFolder().catch(() => undefined);
    store.set({ data: data({ surveys: [survey('new')] }) });
    await store.backupToDrive();
    expect(store.getState().cloudGuard?.open).toBe(true);
    expect(cloudNow()).toEqual(LOCAL);
  });
  it('檢查途中關掉開關：不上傳', async () => {
    const p = store.backupToDrive();
    store.setCloudBackup(false);
    await p;
    expect(drive.saves).toBe(0);
  });
});

describe('本機是空的（#381）', () => {
  it('雲端有資料：問要不要讀回來', async () => {
    store.set({ data: emptyFolderData() });
    inCloud(LOCAL);
    await store.backupToDrive();
    expect(store.getState().cloudGuard?.open).toBe(true);
    expect(cloudNow()).toEqual(LOCAL);
  });
  it('雲端也沒有檔案：不上傳空的內容', async () => {
    store.set({ data: emptyFolderData() });
    await store.backupToDrive();
    expect(drive.saves).toBe(0);
    expect(store.getState().toast).toContain('空');
  });
});
