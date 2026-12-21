import { readGoogleConfig } from '../../google/config';

/** 建置時有三項 Google 設定才開放；沒有就維持「尚未開放」。獨立成小檔，首頁不必載入整個連接對話框（#349）。 */
export function googleConfigured(): boolean {
  return readGoogleConfig(import.meta.env as Record<string, string | undefined>).ok;
}
