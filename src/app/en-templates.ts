// 英文快速範本只在開問卷時才需要（用來認出用英文範本建的表單），不放進首頁程式（Issue #349）。
// startSession 是同步的，所以由開檔的非同步入口先呼叫 loadEnTemplates()。
import { type SavedSurvey } from '../storage';
import { QUICK_TEMPLATES } from './quick-templates';

let cache: SavedSurvey[] = [];

/** 載入失敗（離線且沒有快取）不擋開檔：只是認不出英文範本。下次開檔會再試。 */
export async function loadEnTemplates(): Promise<void> {
  if (cache.length > 0) return;
  try {
    const m = await import('./quick-templates.en');
    cache = QUICK_TEMPLATES.map(m.templateAsSurveyEn);
  } catch {
    /* 見上 */
  }
}

export const enTemplates = (): readonly SavedSurvey[] => cache;
