// 批次輸出：每位學生一個 PDF，打包成一個 zip。
import { zipSync } from 'fflate';
import type { Fonts } from '../fonts/loader';
import type { DocModel } from './model';
import { MergeError, renderPdf, renderPdfMany, type MergedPdfResult } from './pdf';

/** 檔名清理：去掉不能用於檔名的字元與結尾的點／空白，最長 80 字。 */
export function safeFileName(name: string): string {
  const cleaned = name
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 80);
  return cleaned || '未命名';
}

/** 檔名不重複：同名加 (2)、(3)…，大小寫視為相同。 */
export function uniqueNames(names: string[], ext: string): string[] {
  const seen = new Set<string>();
  return names.map((raw) => {
    const base = safeFileName(raw);
    let out = `${base}${ext}`,
      n = 2;
    while (seen.has(out.toLowerCase())) out = `${base} (${n++})${ext}`;
    seen.add(out.toLowerCase());
    return out;
  });
}

export interface BatchItem {
  /** 檔名（不含副檔名），例如「05 王小明」。 */
  name: string;
  doc: DocModel;
}

/** 批次中途失敗（DESIGN 5.39 P3）：已完成的檔案不丟掉，連同 zip 一起帶出去讓使用者下載。 */
export class BatchPartialError extends Error {
  constructor(
    public readonly done: number,
    public readonly total: number,
    /** 已完成那幾份的 zip；一份都沒完成時為 null。 */
    public readonly partialZip: Uint8Array | null,
    public readonly failedName: string,
    public readonly cause: unknown,
    /** partialZip 實際的格式：全班合併時是 PDF。 */
    public readonly ext: 'zip' | 'pdf' = 'zip',
  ) {
    super(`批次輸出在第 ${done + 1}／${total} 份中斷`);
  }
}

/** 每位學生一個 PDF 的 zip。每份之間讓出執行緒，介面不會卡死；`onProgress(done, total)`。 */
export async function renderBatchZip(items: BatchItem[], fonts: Fonts, onProgress?: (done: number, total: number) => void, onMissing?: (chars: string[]) => void): Promise<Uint8Array> {
  const names = uniqueNames(
    items.map((i) => i.name),
    '.pdf',
  );
  const files: Record<string, Uint8Array> = {};
  for (let i = 0; i < items.length; i++) {
    let r;
    try {
      r = await renderPdf(items[i]!.doc, fonts);
    } catch (e) {
      throw new BatchPartialError(i, items.length, i > 0 ? zipSync(files, { level: 0 }) : null, names[i]!, e);
    }
    files[names[i]!] = r.bytes;
    if (r.missingChars.length > 0) onMissing?.(r.missingChars);
    onProgress?.(i + 1, items.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  return zipSync(files, { level: 0 }); // PDF 已壓縮，zip 只打包不再壓縮
}

/** 全班合併成一個 PDF（依傳入順序，座號排序由呼叫端負責）。中途失敗同樣帶出已完成的部分。 */
export async function renderBatchMerged(items: BatchItem[], fonts: Fonts, opts: { duplex: boolean; title: string }, onProgress?: (done: number, total: number) => void): Promise<MergedPdfResult> {
  try {
    return await renderPdfMany(
      items.map((i) => i.doc),
      fonts,
      { ...opts, onDoc: onProgress },
    );
  } catch (e) {
    if (e instanceof MergeError) throw new BatchPartialError(e.done, items.length, e.partial, items[e.done]!.name, e.cause, 'pdf');
    throw e;
  }
}
