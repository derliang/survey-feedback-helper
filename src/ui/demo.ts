// 虛構示範資料（首頁與教學頁共用）。資料產生器延遲載入，不進首頁 bundle。
import { openDemoTable, set } from '../app/store';
import { strings as S } from './strings';

export async function loadDemo(): Promise<void> {
  try {
    const { buildSampleDataset } = await import('../core/sample-dataset');
    const d = buildSampleDataset({ students: 41, seed: 'demo' });
    openDemoTable(
      d.responseTable,
      d.roster.map((s) => ({ class: s.class, seat: String(s.seat), name: s.name })),
    );
  } catch {
    set({ toast: S.guide.demoFail });
  }
}
