import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultFontSource, loadFonts, resetFontCache } from './loader';
import { initSubset } from './subset';

afterEach(() => {
  vi.unstubAllGlobals();
  resetFontCache();
});

describe('字型載入快取（#295）', () => {
  it('不帶參數呼叫時共用同一個預設來源，第二次直接命中快取、不再下載', () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => undefined)); // 永遠不回應：只看呼叫次數與快取
    vi.stubGlobal('fetch', fetchMock);
    resetFontCache();
    expect(defaultFontSource()).toBe(defaultFontSource());
    const a = loadFonts();
    const b = loadFonts();
    expect(b).toBe(a);
    expect(fetchMock).toHaveBeenCalledTimes(1); // 只抓了一次字型（wasm 在動態 import 之後才抓）
  });
});

describe('HarfBuzz 初始化失敗後可重試（#296）', () => {
  it('壞掉的 wasm 失敗一次後，再給正確的 wasm 可以成功', async () => {
    await expect(initSubset(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow();
    const good = new Uint8Array(await readFile('node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm'));
    const ex = await initSubset(good);
    expect(typeof ex.malloc).toBe('function');
  });
});
