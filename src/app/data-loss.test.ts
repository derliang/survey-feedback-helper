// 資料遺失（#376）：設定檔讀不到時不覆蓋。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backupToDrive, boot, forgetThisFolder, getState, persist, retrySettings, set } from './store';
import { SETTINGS_FILE, emptyFolderData, parseFolderData, serializeFolderData } from '../storage/folder-data';
import * as fsa from '../storage/fsa';
import * as storage from '../storage';
import type { FolderData } from '../storage';
import { memStore } from './test-support';

const saveToDrive = vi.fn();
vi.mock('./cloud', () => ({
  saveToDrive: (...a: unknown[]) => saveToDrive(...a),
  setCloudToken: () => {},
  hasCloudToken: () => true,
  cloudSession: () => 1,
  readFromDrive: async () => ({ status: 'ok', file: null }),
}));

vi.stubGlobal('document', { documentElement: { setAttribute() {}, removeAttribute() {} } });

const roster = (id: string, name = id) => ({ id, name, students: [] });
const data = (p: Partial<FolderData>): FolderData => ({ ...emptyFolderData(), ...p });
const OLD = data({ rosters: [roster('old', '舊名單')] });

beforeEach(async () => {
  vi.spyOn(fsa, 'forgetFolder').mockResolvedValue(undefined);
  await forgetThisFolder();
  set({ dirty: false, toast: null, error: null });
});
afterEach(() => vi.restoreAllMocks());

async function bootWith(store: ReturnType<typeof memStore>): Promise<void> {
  vi.spyOn(storage, 'restoreFolder').mockResolvedValue({ state: 'ready', store });
  await boot();
}
const recoveryOf = (store: ReturnType<typeof memStore>) => Object.keys(store.files).find((f) => f.includes('復原'));

describe('設定檔讀不到時不覆蓋（#376）', () => {
  const broken = serializeFolderData(OLD).slice(0, -1);

  it('原檔不動、新設定寫進復原檔；修好後重試讀取，兩邊合併寫回', async () => {
    const store = memStore({ [SETTINGS_FILE]: broken });
    await bootWith(store);
    expect(getState().settingsLocked).toBe(true);
    await persist(data({ rosters: [roster('new', '新名單')] }));
    expect(store.files[SETTINGS_FILE]).toBe(broken);
    const rec = recoveryOf(store)!;
    expect(rec).toMatch(/-復原-\d{8}-\d{6}\.sfh$/);
    expect(parseFolderData(store.files[rec]!).rosters.map((r) => r.id)).toEqual(['new']);
    expect(getState().dirty).toBe(true);
    // 還沒修好就重試：仍鎖住
    await retrySettings();
    expect(getState().settingsLocked).toBe(true);
    expect(store.files[SETTINGS_FILE]).toBe(broken);
    store.files[SETTINGS_FILE] = serializeFolderData(OLD);
    await retrySettings();
    expect(getState().settingsLocked).toBe(false);
    expect(parseFolderData(store.files[SETTINGS_FILE]!).rosters.map((r) => r.id).sort()).toEqual(['new', 'old']);
    expect(getState().data.rosters).toHaveLength(2);
    expect(getState().dirty).toBe(false);
  });

  it('開機後檔案才壞掉（同步到一半）：存檔前發現就鎖住', async () => {
    const store = memStore({ [SETTINGS_FILE]: serializeFolderData(OLD) });
    await bootWith(store);
    store.files[SETTINGS_FILE] = broken;
    await persist(data({ rosters: [roster('new')] }));
    expect(getState().settingsLocked).toBe(true);
    expect(store.files[SETTINGS_FILE]).toBe(broken);
  });

  it('選資料夾時讀不到，同樣鎖住', async () => {
    const store = memStore({ [SETTINGS_FILE]: broken });
    set({ data: data({ rosters: [roster('mine')] }) });
    vi.spyOn(storage, 'pickFolder').mockResolvedValue(store);
    const { choosePickFolder } = await import('./store');
    await choosePickFolder();
    expect(getState().settingsLocked).toBe(true);
    expect(store.files[SETTINGS_FILE]).toBe(broken);
    expect(recoveryOf(store)).toBeDefined();
  });

  it('忘記資料夾就解除鎖定', async () => {
    await bootWith(memStore({ [SETTINGS_FILE]: broken }));
    await forgetThisFolder();
    expect(getState().settingsLocked).toBe(false);
  });
});

describe('寫入前重讀並合併（#380）', () => {
  const lib = (...texts: string[]) => [{ id: 'c1', name: '鼓勵', phrases: texts.map((text) => ({ title: text, text })) }];
  const file = (store: ReturnType<typeof memStore>) => parseFolderData(store.files[SETTINGS_FILE]!);
  const put = (store: ReturnType<typeof memStore>, d: FolderData) => (store.files[SETTINGS_FILE] = serializeFolderData(d));

  it('另一個分頁後來存的名單不會被蓋掉，也併回這一頁', async () => {
    const store = memStore({ [SETTINGS_FILE]: serializeFolderData(OLD) });
    await bootWith(store);
    put(store, data({ rosters: [roster('old', '另一頁改過'), roster('other')] }));
    await persist(data({ rosters: [roster('mine'), roster('old', '舊名單')] }));
    expect(Object.fromEntries(file(store).rosters.map((r) => [r.id, r.name]))).toEqual({ mine: 'mine', old: '另一頁改過', other: 'other' });
    expect(getState().data.rosters).toHaveLength(3);
  });

  it('沒有別人改過時，刪掉的評語不會復活', async () => {
    const store = memStore({ [SETTINGS_FILE]: serializeFolderData(data({ phrases: lib('甲', '乙') })) });
    await bootWith(store);
    await persist(data({ phrases: lib('甲') }));
    expect(file(store).phrases).toEqual(lib('甲'));
  });

  it('別人同時改過檔案時，刪掉的評語仍不復活，別人新增的保留', async () => {
    const store = memStore({ [SETTINGS_FILE]: serializeFolderData(data({ phrases: lib('甲', '乙') })) });
    await bootWith(store);
    put(store, data({ phrases: lib('甲', '乙', '丙'), rosters: [roster('other')] }));
    await persist(data({ phrases: lib('甲') }));
    expect(file(store).phrases![0]!.phrases.map((p) => p.text)).toEqual(['甲', '丙']);
    expect(file(store).rosters.map((r) => r.id)).toEqual(['other']);
  });

  it('連續兩次存檔照順序寫完', async () => {
    const store = memStore({ [SETTINGS_FILE]: serializeFolderData(OLD) });
    await bootWith(store);
    const a = persist(data({ rosters: [roster('old', '舊名單'), roster('a')] }));
    const b = persist(data({ rosters: [roster('old', '舊名單'), roster('a'), roster('b')] }));
    await Promise.all([a, b]);
    expect(file(store).rosters.map((r) => r.id).sort()).toEqual(['a', 'b', 'old']);
  });
});

describe('空設定不自動上傳雲端（#381）', () => {
  beforeEach(() => {
    saveToDrive.mockReset().mockResolvedValue({ status: 'saved', at: 1 });
    set({ prefs: { ...getState().prefs, cloudBackup: true } });
  });
  afterEach(() => set({ prefs: { ...getState().prefs, cloudBackup: false } }));

  it('沒有問卷、名單、評語時不上傳，改顯示提示', async () => {
    set({ data: data({ phrases: [{ id: 'c1', name: '鼓勵', phrases: [] }] }) });
    await backupToDrive();
    expect(saveToDrive).not.toHaveBeenCalled();
    expect(getState().toast).toContain('空');
  });
  it('有任一項就照常上傳', async () => {
    set({ data: data({ rosters: [roster('a')] }) });
    await backupToDrive();
    expect(saveToDrive).toHaveBeenCalledOnce();
  });
});
