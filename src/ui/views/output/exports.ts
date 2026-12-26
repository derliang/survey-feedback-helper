// 從 OutputView.tsx 拆出（#337）。
import { feedbackRecords, type Question, type VoteResult } from '../../../app/analysis';
import { type Audience, classSummaryInput, displayTopic, opinionReport, opinionSheets, personalInputs, type PersonalOutput, reportSheetSub, voteReport, voteSheets } from '../../../app/output';
import type { Review } from '../../../app/review';
import type { Session } from '../../../app/store';
import type { FeedbackSummary } from '../../../core';
import { loadDocx, loadPdf, loadPrint, loadXlsx, type DocModel, type PersonalFeedbackInput } from '../../../export';
import { chartKey } from '../../../editor/types';
import { svgToPng } from '../../chart-png';
import { strings as S } from '../../strings';
import { type Fmt, docTools, MIME, Cancelled, FN } from './common';
import type { ExportJob } from './job';

export interface FeedbackExportContext {
  s: Session;
  summary: FeedbackSummary | null;
  review: Review;
  audience: Audience;
  raters: ReturnType<typeof feedbackRecords>[number]['rater'][];
  fileRule: string | undefined;
  sel: { key: string } | undefined;
  guard: (key: string, doc: DocModel) => void;
  job: ExportJob;
  mode: 'zip' | 'merged';
  duplex: boolean;
}

export interface ReportContext {
  s: Session;
  review: Review;
  vote: VoteResult | null;
  qs: Question[] | null;
  job: ExportJob;
}

/** 個人回饋單：依範本圖表區塊的設定（類型、參考線、顏色）替每位學生畫圖，輸出與預覽用同一套畫法。會寫入 list 各項的 input.charts。 */
export async function addCharts(list: PersonalOutput[], audience: Audience): Promise<PersonalOutput[]> {
  if (audience === 'parent') return list;
  const tools = await docTools();
  const { buildChart } = await import('../../chart-types');
  const { chartText, chartPalette } = await import('../../chart-text');
  const { PRINT } = await import('../../chart-svg');
  // 透明底：回饋單是暖色紙，圖不能帶白色方塊
  const paper = { ...PRINT, bg: 'transparent', hole: '#ffffff' };
  // 回饋單是對學生本人說話：圖例的「自己」一律用「你」（5.42 A）
  const text = { ...chartText(), mine: '你' };
  for (const p of list) {
    const out: NonNullable<PersonalFeedbackInput['charts']> = {};
    for (const spec of tools.chartSpecs(p)) {
      const key = chartKey(spec);
      if (out[key]) continue;
      try {
        const r = buildChart(spec.chartType, spec.compareLine === true, p.chart, text, { w: 440, palette: chartPalette(spec.colors, paper) });
        out[key] = { png: await svgToPng(r.svg, r.w, r.h), h: r.h };
      } catch {
        /* 畫不出圖就不放圖，其餘照常輸出 */
      }
    }
    p.input.charts = out;
  }
  return list;
}

/** 全班合併檔名：比照全班壓縮檔，尾端加「全班」。 */
export const mergedName = (s: Session, audience: Audience) => `${displayTopic(s)} ${FN().personal} ${FN().audience[audience]} ${FN().wholeClass}.pdf`;

/** 報告回饋的下載：班級總表、單人、列印、全班（zip 或合併 PDF）。 */
export function feedbackExports(ctx: FeedbackExportContext) {
  const { s, summary, review, audience, raters, fileRule, sel, guard, job, mode, duplex } = ctx;
  const { run, setBusy, setProg, setStage, setProgN, cancelRef, staleOrFail } = job;
  const base = displayTopic(s);
  const withCharts = async () => addCharts(personalInputs(s, summary!, review, audience, raters, { fileNameRule: fileRule }), audience);

  const classTable = (fmt: Fmt) =>
    run(`class-${fmt}`, async () => {
      const input = classSummaryInput(s, summary!, { review, raters });
      const name = `${base} ${FN().classTable}.${fmt}`;
      if (fmt === 'xlsx') return { name, bytes: (await loadXlsx()).classSummaryXlsx(input), mime: MIME.xlsx };
      const doc = (await docTools()).summary(input);
      if (fmt === 'docx') return { name, bytes: await (await loadDocx()).renderDocx(doc), mime: MIME.docx };
      const { renderPdf, loadFonts } = await loadPdf();
      {
        const r = await renderPdf(doc, await loadFonts());
        return { name, bytes: r.bytes, mime: MIME.pdf, missing: r.missingChars };
      }
    });

  const onePersonal = (fmt: 'docx' | 'pdf') =>
    run(`one-${fmt}`, async () => {
      const list = await withCharts();
      const pick = list.find((p) => p.key === (sel?.key ?? '')) ?? list[0]!;
      const doc = (await docTools()).personal(pick, audience);
      guard(pick.key, doc);
      const name = `${pick.fileName} ${FN().audience[audience]}.${fmt}`;
      if (fmt === 'docx') return { name, bytes: await (await loadDocx()).renderDocx(doc), mime: MIME.docx };
      const { renderPdf, loadFonts } = await loadPdf();
      {
        const r = await renderPdf(doc, await loadFonts());
        return { name, bytes: r.bytes, mime: MIME.pdf, missing: r.missingChars };
      }
    });

  /** 桌機備用：用瀏覽器列印（不產生檔案，在列印視窗選「另存為 PDF」或直接印）。 */
  const printOne = async () => {
    setBusy('print');
    try {
      const list = await withCharts();
      const pick = list.find((p) => p.key === (sel?.key ?? '')) ?? list[0]!;
      const doc = (await docTools()).personal(pick, audience);
      guard(pick.key, doc);
      await (await loadPrint()).printDoc(doc);
    } catch (e) {
      staleOrFail(e, S.output.printFail);
    } finally {
      setBusy(null);
    }
  };

  const batch = () =>
    run('batch', async () => {
      const list = await withCharts();
      const tools = await docTools();
      const { renderBatchZip, renderBatchMerged, loadFonts } = await loadPdf();
      setStage('fonts');
      const items = list.map((p) => {
        const doc = tools.personal(p, audience);
        guard(p.key, doc);
        return { name: `${p.fileName} ${FN().audience[audience]}`, doc };
      });
      const missing = new Set<string>();
      const fonts = await loadFonts();
      if (cancelRef.current) throw new Cancelled();
      setStage('render');
      setProgN({ d: 0, t: items.length });
      const step = (d: number, t: number) => {
        setProg(S.output.progress(d, t));
        setProgN({ d, t });
        if (d === t) setStage(mode === 'merged' ? 'save' : 'zip');
        else if (cancelRef.current) throw new Cancelled();
      };
      if (mode === 'merged') {
        const name = mergedName(s, audience);
        const r = await renderBatchMerged(items, fonts, { duplex, title: name.replace(/\.pdf$/, '') }, step);
        const many = list.map((p, i) => ({ name: p.input.student.name, pages: r.pagesPerDoc[i]! })).filter((x) => x.pages > 1);
        const note = S.output.mergedDone(items.length, r.pageCount, r.blankPages, many);
        return { name, bytes: r.bytes, mime: MIME.pdf, missing: r.missingChars, note };
      }
      const bytes = await renderBatchZip(
        items,
        fonts,
        step,
        (cs) => cs.forEach((c) => missing.add(c)),
      );
      return { name: `${base} ${FN().personal} ${FN().audience[audience]}.zip`, bytes, mime: MIME.zip, missing: [...missing] };
    });

  return { classTable, onePersonal, printOne, batch };
}

/** 票選結果與意見調查的統計報告下載。 */
export function reportExport(ctx: ReportContext) {
  const { s, review, vote, qs, job } = ctx;
  const { run } = job;
  const base = displayTopic(s);
  const report = (fmt: Fmt) =>
    run(`report-${fmt}`, async () => {
      const name = `${base} ${vote ? FN().vote : FN().report}.${fmt}`;
      if (fmt === 'xlsx') {
        const { buildXlsx, titledSheets } = await loadXlsx();
        const sheets = vote ? voteSheets(vote) : opinionSheets(qs!, review, s.scale.min, s.scaleLabels ?? null);
        return { name, bytes: buildXlsx(titledSheets(sheets, base, reportSheetSub(s, vote ? null : qs!))), mime: MIME.xlsx };
      }
      const school = (await docTools()).school;
      const doc = vote ? voteReport(s, vote, { school }) : opinionReport(s, qs!, review, { school });
      if (fmt === 'docx') return { name, bytes: await (await loadDocx()).renderDocx(doc), mime: MIME.docx };
      const { renderPdf, loadFonts } = await loadPdf();
      {
        const r = await renderPdf(doc, await loadFonts());
        return { name, bytes: r.bytes, mime: MIME.pdf, missing: r.missingChars };
      }
    });

  return { report };
}
