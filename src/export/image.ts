// 範本圖片（校徽、圖片區塊）只支援 PNG 與 JPEG；依檔頭判斷，不信任宣告的類型（#428）。

export type ImageMime = 'image/png' | 'image/jpeg';

export function imageMime(b: Uint8Array): ImageMime | undefined {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  return undefined;
}
