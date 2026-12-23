// 資料遺失（#376）：設定檔讀不到時不覆蓋。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boot, forgetThisFolder, getState, persist, retrySettings, set } from './store';
import { SETTINGS_FILE, emptyFolderData, parseFolderData, serializeFolderData } from '../storage/folder-data';
import * as fsa from '../storage/fsa';
import * as storage from '../storage';
import type { FolderData } from '../storage';
import { memStore } from './test-support';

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
