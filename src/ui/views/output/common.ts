// 從 OutputView.tsx 拆出（#337）。
import type { Audience, PersonalOutput } from '../../../app/output';
import type { ClassSummaryInput, DocModel } from '../../../export';
import { resolveSettings } from '../../../editor/settings';
import { applyOverrides } from '../../../editor/overrides';
import { walk } from '../../../editor/ops';
import type { DataEB } from '../../../editor/types';
import { strings as S } from '../../strings';

export type Fmt = 'xlsx' | 'docx' | 'pdf';

/** 輸出用範本與編輯器資料（延遲載入，和編輯器同一包）：回傳把統計資料編成 DocModel 的函式。 */
export async function docTools() {
  const [ed, r] = await Promise.all([import('../../editor/state'), import('../../../app/render')]);
  await ed.load();
  const data = ed.es().data;
  const picks = ed.pickedTemplates();
  const school = resolveSettings(ed.layers(), 'feedback').school;
  const overrides = ed.currentOverrides();
  return {
    /** 設定頁填的學校名稱。 */
    school,
    /** plain：不套這位學生的個別版本（預覽用來找出個別版本多出的文字）。 */
    personal: (p: PersonalOutput, audience: Audience, plain = false): DocModel => {
      const ov = plain ? undefined : overrides[p.overrideKey];
      return r.personalDocFromTemplate(picks.personal, p.input, { version: audience, school, images: data.images, ...(ov ? { override: ov } : {}) });
    },
    /** 這位學生的範本裡有哪些圖表區塊（已套用個別版本），每種設定畫一張。 */
    chartSpecs: (p: PersonalOutput): DataEB[] => {
      const t = applyOverrides(picks.personal, overrides[p.overrideKey]);
      const out: DataEB[] = [];
      walk(t.blocks, (b) => {
        if (b.kind === 'data' && b.dataKind === 'chart') out.push(b);
      });
      return out;
    },
    summary: (inp: ClassSummaryInput): DocModel => r.classDocFromTemplate(picks.summary, inp, { version: 'teacher', school, images: data.images }),
  };
}

export const MIME: Record<Fmt | 'zip', string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
  zip: 'application/zip',
};

export class PreviewStale extends Error {}

export class Cancelled extends Error {}

export type Stage = 'prepare' | 'fonts' | 'render' | 'zip' | 'save';

/** 失敗原因（D31）：網路（程式區塊或字型下載不到）、記憶體不足、其他。 */
export function failReason(e: unknown): 'net' | 'mem' | 'other' {
  const m = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  if (/memory|allocation|array length|RangeError/i.test(m)) return 'mem';
  if (/fetch|dynamically imported|import|network|load failed|NetworkError|下載失敗/i.test(m)) return 'net';
  return 'other';
}

/** 輸出檔名的片段（依介面語言，#324）。 */
export const FN = () => S.output.fileNames;

export type PreviewPrep = { fast: string; docs: Record<string, { sig: string; extra: string[] }> };

export type HiddenHere = Record<string, { who: string; text: string }>;
