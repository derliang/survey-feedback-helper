import { describe, expect, it } from 'vitest';
import { loadEnTemplates } from './en-templates';
import { QUICK_TEMPLATES } from './quick-templates';
import { templateHeadersEn } from './quick-templates.en';
import { getState, openSurveyFile, restart } from './store';

describe('英文快速範本延遲載入（#349）', () => {
  it('開英文範本表單的 csv 仍認得出來', async () => {
    const headers = templateHeadersEn(QUICK_TEMPLATES[0]!);
    const quote = (s: string) => `"${s.replaceAll('"', '""')}"`;
    const text = [headers.map(quote).join(','), headers.map((_, i) => `a${i}`).join(',')].join('\n');
    await openSurveyFile({ name: 'en.csv', arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer });
    expect(getState().session?.recognition?.survey.id).toBe(`tpl-${QUICK_TEMPLATES[0]!.id}`);
    restart();
    await loadEnTemplates();
  });
});
