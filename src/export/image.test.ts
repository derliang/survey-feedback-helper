import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { dataUrlToImage } from '../app/render';
import { loadFonts } from '../fonts/loader';
import { wordFontFor } from '../fonts/word-fonts';
import { renderDocx } from './docx';
import { imageMime } from './image';
import { renderPdf } from './pdf';
import { docToHtml } from './print';
import { nodeFontSource } from './test-support';

// Issue #428：JPEG 校徽上傳成功，輸出檔卻沒有。資料是只有檔頭的假圖片位元組。
const REAL_JPEG = '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD8qqKKKAP/2Q==';
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const url = (mime: string, b: Uint8Array) => `data:${mime};base64,${Buffer.from(b).toString('base64')}`;

describe('範本圖片支援 JPEG（#428）', () => {
  it('JPEG 與 PNG 的資料 URL 都取得出位元組', () => {
    expect(dataUrlToImage(url('image/jpeg', JPEG))).toEqual(JPEG);
    expect(dataUrlToImage(url('image/png', PNG))).toEqual(PNG);
  });

  it('副檔名是圖片、內容不是的檔案不採用', () => {
    expect(dataUrlToImage(url('image/png', new TextEncoder().encode('not an image')))).toBeUndefined();
  });

  it('依內容判斷格式，不看宣告的類型', () => {
    expect(imageMime(JPEG)).toBe('image/jpeg');
    expect(imageMime(PNG)).toBe('image/png');
    expect(imageMime(new Uint8Array([1, 2, 3]))).toBeUndefined();
  });

  it('列印 HTML 的 JPEG 校徽標成 image/jpeg', () => {
    const html = docToHtml({ blocks: [], footerText: '', lineH: 1.5, deco: { logo: { png: JPEG, w: 90, h: 45 } } });
    expect(html).toContain('data:image/jpeg;base64,');
  });

  it('PDF 與 Word 都嵌入 JPEG 校徽與 JPEG 圖片區塊', async () => {
    // 2×2 的純色 JPEG
    const real = Uint8Array.from(Buffer.from(REAL_JPEG, 'base64'));
    const doc = { blocks: [{ type: 'image' as const, png: real, w: 20, h: 20 }], footerText: '', lineH: 18, deco: { logo: { png: real, w: 90, h: 45 } } };
    const pdf = await renderPdf(doc, await loadFonts(nodeFontSource));
    expect(Buffer.from(pdf.bytes).toString('latin1')).toContain('/DCTDecode');
    const files = unzipSync(await renderDocx(doc, { fontName: wordFontFor('windows') }));
    const media = Object.keys(files).filter((f) => f.startsWith('word/media/'));
    expect(media.length).toBeGreaterThan(0);
    expect(media.every((f) => f.endsWith('.jpg'))).toBe(true);
    expect(strFromU8(files['[Content_Types].xml']!)).toMatch(/Extension="jpg"|image\/jpeg/);
  }, 60_000);
});
