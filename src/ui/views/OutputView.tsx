import type { ComponentChildren, ComponentType } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { feedbackRecords, multiElected, opinionQuestions, runFeedback, runVote, voteGuardPending } from '../../app/analysis';
import {
  type Audience,
  type PersonalOutput,
  classSummaryInput,
  displayTopic,
  opinionReport,
  opinionSheets,
  personalInputs,
  voteReport,
  voteSheets,
} from '../../app/output';
import type { Question, VoteResult } from '../../app/analysis';
import type { Review } from '../../app/review';
import type { Session } from '../../app/store';
import type { FeedbackSummary } from '../../core';
import { canGoStats } from '../../app/progress';
import { emptyReview, reviewCounts } from '../../app/review';
import { go, loadReview, setSession, useAppSelector } from '../../app/store';
import { loadDocx, loadPdf, loadPrint, loadXlsx, registerAssetCache } from '../../export';
import type { ClassSummaryInput, DocModel, PersonalFeedbackInput } from '../../export';
import { downloadBytes, isTouchDevice } from '../../storage';
import { allPeople, feedbackKey } from '../../app/output';
import { docSignature, overrideTexts, teacherCommentHits } from '../../app/output-check';
import { resolveSettings } from '../../editor/settings';
import { applyOverrides } from '../../editor/overrides';
import { walk } from '../../editor/ops';
import { chartKey, type DataEB } from '../../editor/types';
import { PreviewActions } from './ReviewParts';
import { findPossibleNames, type PossibleName } from '../../core/possible-names';
import { svgToPng } from '../chart-png';
import { strings as S } from '../strings';
import { ActBar, Icon, Notice, OptionGroup, Sheet } from '../parts/parts';
import { extra } from '../strings-extra';
import { vt } from '../strings-vote';
import { type ProgN, failedAtText, progTracker } from '../output-progress';

type Fmt = 'xlsx' | 'docx' | 'pdf';

/** 輸出用範本與編輯器資料（延遲載入，和編輯器同一包）：回傳把統計資料編成 DocModel 的函式。 */
async function docTools() {
  const [ed, r] = await Promise.all([import('../editor/state'), import('../../app/render')]);
  await ed.load();
  const data = ed.es().data;
  const picks = ed.pickedTemplates();
  const school = resolveSettings(ed.layers(), 'feedback').school;
  const overrides = ed.currentOverrides();
  return {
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

const PickerLazy = (() => {
  let C: ComponentType | null = null;
  return function Picker() {
    const [, set] = useState(0);
    useEffect(() => {
      if (!C) void import('../editor/OutputPicker').then((m) => { C = m.default; set((n) => n + 1); });
    }, []);
    return C ? <C /> : <p class="hint">{S.output.templateLoading}</p>;
  };
})();
const MIME: Record<Fmt | 'zip', string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
  zip: 'application/zip',
};

/** 把提醒的人名用警示底標出。 */
function markParts(text: string, hits: PossibleName[]): preact.ComponentChildren[] {
  const parts: preact.ComponentChildren[] = [];
  let at = 0;
  hits.forEach((h, i) => {
    if (h.start > at) parts.push(text.slice(at, h.start));
    parts.push(
      <mark key={i} class={'pn pn-' + h.level} title={h.level === 'high' ? S.output.possibleNameHigh : S.output.possibleNameLow}>
        {h.text}
      </mark>,
    );
    at = h.end;
  });
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

/** 老師的話、個別版本的文字：不會自動遮蔽姓名，名單上其他人的姓名與可能的人名都標出。 */
function UnmaskedText({ text, hits }: { text: string; hits: PossibleName[] }) {
  if (hits.length === 0) return <span>{text}</span>;
  return (
    <span>
      {markParts(text, hits)} <span class="tag warn">{S.output.unmaskedNameTag}</span>
    </span>
  );
}

class PreviewStale extends Error {}

/** 逐則預覽的留言：可能含名單外人名的用警示底標出（只是提醒，沒標出不代表沒有）。 */
function FlaggedComment({ text, itemKey, hiddenHere, onHide }: { text: string; itemKey: string; hiddenHere: boolean; onHide: () => void }) {
  const hits: PossibleName[] = useMemo(() => findPossibleNames(text, { includeLow: true }), [text]);
  if (hits.length === 0) {
    return (
      <li class={hiddenHere ? 'cm-text hidden' : undefined} data-testid="preview-comment">
        <PreviewActions itemKey={itemKey} text={text} hidden={hiddenHere} onHide={onHide}>
          <span>{text}</span>
        </PreviewActions>
      </li>
    );
  }
  const parts = markParts(text, hits);
  const high = hits.some((h) => h.level === 'high');
  return (
    <li class={'flagged-comment ' + (high ? 'high' : 'low')} data-testid="flagged-comment">
      <PreviewActions itemKey={itemKey} text={text} hidden={hiddenHere} onHide={onHide}>
        <span>
          {parts} <span class="tag warn">{S.output.possibleNameTag}</span>
        </span>
      </PreviewActions>
    </li>
  );
}

class Cancelled extends Error {}

type Stage = 'prepare' | 'fonts' | 'render' | 'zip';

/** 失敗原因（D31）：網路（程式區塊或字型下載不到）、記憶體不足、其他。 */
function failReason(e: unknown): 'net' | 'mem' | 'other' {
  const m = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  if (/memory|allocation|array length|RangeError/i.test(m)) return 'mem';
  if (/fetch|dynamically imported|import|network|load failed|NetworkError|下載失敗/i.test(m)) return 'net';
  return 'other';
}

/** 輸出進行中（D27）：階段、進度條、剩餘時間、「請不要關閉這個頁面」與「取消」。 */
function ProgressNotice(props: { stage: Stage; progN: { d: number; t: number } | null; startedAt: number; onCancel: () => void; fallback: string }) {
  const X = extra().output;
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const { stage, progN } = props;
  const label = stage === 'render' && progN ? X.stageRender(progN.d, progN.t) : X.stages[stage];
  let eta = '';
  if (stage === 'render' && progN && progN.d > 0) {
    const secs = Math.max(1, Math.round(((Date.now() - props.startedAt) / progN.d) * (progN.t - progN.d) / 1000));
    eta = X.eta(secs);
  }
  const pct = progN && progN.t > 0 ? Math.round((progN.d / progN.t) * 100) : null;
  return (
    <Notice
      kind="info"
      role="status"
      actions={
        <button class="btn secondary small" type="button" data-testid="out-cancel" onClick={props.onCancel}>
          {X.cancel}
        </button>
      }
    >
      <span data-testid="out-stage">{progN || stage !== 'prepare' ? label : props.fallback}</span>
      {eta && <span> · {eta}</span>}
      {pct !== null && (
        <span class="out-prog" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={X.stages.render}>
          <i style={{ width: `${pct}%` }} />
        </span>
      )}
      <span class="hint out-keep">{X.keepOpen}</span>
    </Notice>
  );
}

/**
 * 「⋯」更多選單（#325）：開啟時焦點進第一項；點選單外、按 Esc 都會關閉，Esc 把焦點還給「⋯」。
 */
function MoreMenu(props: { disabled: boolean; label: string; children: ComponentChildren }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const ac = new AbortController();
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!box.current?.contains(e.target as Node)) setOpen(false);
      },
      { signal: ac.signal },
    );
    return () => ac.abort();
  }, [open]);
  const shown = open && !props.disabled;
  return (
    <div
      class="out-more"
      ref={box}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.stopPropagation();
        setOpen(false);
        btn.current?.focus();
      }}
    >
      <button class="btn secondary" type="button" ref={btn} aria-label={props.label} aria-haspopup="menu" aria-expanded={shown} disabled={props.disabled} onClick={() => setOpen((v) => !v)}>
        ⋯
      </button>
      {shown && (
        // 選了一項就收起選單
        <div class="out-pop" role="menu" aria-label={props.label} onClick={() => setOpen(false)}>
          {props.children}
        </div>
      )}
    </div>
  );
}

/** 輸出檔名的片段（依介面語言，#324）。 */
const FN = () => S.output.fileNames;

export function OutputView() {
  const st = { prefs: useAppSelector((a) => a.prefs), review: useAppSelector((a) => a.review), session: useAppSelector((a) => a.session), stats: useAppSelector((a) => a.stats) };
  const s = st.session;
  const ok = s !== null && canGoStats(s);
  const [audience, setAudienceRaw] = useState<Audience>('teacher');
  /** 老師自己點過版本後，就不再用設定頁的「預設版本」蓋掉（#273）。 */
  const audienceTouched = useRef(false);
  const setAudience = (a: Audience) => {
    audienceTouched.current = true;
    setAudienceRaw(a);
  };
  /** 設定頁的「檔名規則」（#273）；設定還沒讀到前用預設規則。 */
  const [fileRule, setFileRule] = useState<string | undefined>(undefined);
  const [who, setWho] = useState<string>('');
  const job = useExportJob(
    (done) => `${displayTopic(s!)} ${FN().personal} ${FN().audience[audience]}${FN().partial(done)}.zip`,
    () => setSeen(null),
  );
  const [previewOpen, setPreviewOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  /** 確認過的預覽：fast＝留言與老師的話（決定按鈕能不能按）；docs＝每位學生文件的全部文字（產生檔案前逐份比對）。 */
  const [seen, setSeen] = useState<{ fast: string; docs: Record<string, string> } | null>(null);
  /** 預覽中整理好的實際文件：每位學生的簽章與個別版本多出的文字。 */
  const [prep, setPrep] = useState<PreviewPrep | 'fail' | null>(null);
  /** 這次預覽中按了「隱藏這則」的留言（留在清單上以便還原）：審稿鍵 → 被評對象鍵與顯示文字 */
  const [hiddenHere, setHiddenHere] = useState<HiddenHere>({});

  useEffect(() => {
    if (!ok) return;
    void registerAssetCache();
    void loadReview();
  }, [ok]);
  // 設定頁的「預設版本」與「檔名規則」（三層合併後的結果，含這次輸出的單次覆寫）
  const kindNow = s?.kind;
  useEffect(() => {
    if (!ok || !kindNow) return;
    let alive = true;
    import('../editor/state')
      .then(async (ed) => {
        await ed.load();
        if (!alive) return;
        const set = resolveSettings(ed.layers(), kindNow);
        if (!audienceTouched.current) setAudienceRaw(set.version);
        setFileRule(set.filenameRule);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [ok, kindNow]);

  // 沒有審稿資料時也要給同一個空物件，否則每次重繪都是新物件，下面的 personal 記憶就失效（#322）
  const reviewId = s?.surveyId ?? '';
  const review = useMemo(() => st.review ?? emptyReview(reviewId), [st.review, reviewId]);
  const summary = useMemo(() => (ok && s.kind === 'feedback' ? runFeedback(s, st.stats) : null), [ok, s, st.stats]);
  const raters = useMemo(() => (ok && s.kind === 'feedback' ? feedbackRecords(s).map((r) => r.rater) : []), [ok, s]);
  const personal = useMemo(() => (ok && summary ? personalInputs(s, summary, review, audience, raters, { fileNameRule: fileRule }) : []), [ok, s, summary, review, audience, raters, fileRule]);
  const qs = useMemo(() => (ok && s.kind === 'opinion' ? opinionQuestions(s, st.stats) : null), [ok, s, st.stats]);
  const vote = useMemo(() => (ok && s.kind === 'vote' ? runVote(s, st.stats) : null), [ok, s, st.stats]);
  const people = useMemo(() => (ok && summary ? allPeople(s, summary, raters) : []), [ok, s, summary, raters]);
  const needPreview = audience !== 'teacher' && summary !== null;
  const sig = useMemo(() => JSON.stringify([audience, personal.map((p) => [p.key, p.comments, p.input.teacherComment ?? ''])]), [audience, personal]);
  const nameFlags = useMemo(
    () => (audience !== 'teacher' ? personal.reduce((n, p) => n + p.comments.filter((c) => findPossibleNames(c, { includeLow: false }).length > 0).length, 0) : 0),
    [audience, personal],
  );

  // 預覽打開時，用和下載同一條路徑編出每位學生的文件：找出個別版本多出的文字，並記下全部文字當簽章
  useEffect(() => {
    if (!previewOpen || !needPreview) return;
    let alive = true;
    setPrep(null);
    docTools()
      .then((tools) => {
        if (!alive) return;
        const docs: Record<string, { sig: string; extra: string[] }> = {};
        for (const p of personal) {
          const doc = tools.personal(p, audience);
          docs[p.key] = { sig: docSignature(doc), extra: overrideTexts(doc, tools.personal(p, audience, true)) };
        }
        setPrep({ fast: sig, docs });
      })
      .catch(() => alive && setPrep('fail'));
    return () => {
      alive = false;
    };
    // personal、audience 都已反映在 sig 裡
  // eslint-disable-next-line react-hooks/exhaustive-deps -- personal、audience 都已反映在 sig 裡
  }, [previewOpen, needPreview, sig]);

  if (!ok) {
    return (
      <main class="page" id="main">
        <h1>{S.output.title}</h1>
        <Notice kind="warn">{S.output.locked}</Notice>
        <ActBar>
          <button class="btn secondary grow" type="button" onClick={() => go(s ? 'prepare' : 'home')}>
            {S.output.goPrep}
          </button>
        </ActBar>
      </main>
    );
  }

  const previewed = !needPreview || seen?.fast === sig;
  const ready = prep !== null && prep !== 'fail' && prep.fast === sig ? prep : null;
  /** 產生學生版、家長版檔案前：這份文件的全部文字必須和確認過的預覽一模一樣，否則要求重新預覽。 */
  const guard = (key: string, doc: DocModel) => {
    if (needPreview && seen?.docs[key] !== docSignature(doc)) throw new PreviewStale();
  };
  const sel = personal.find((p) => p.key === who) ?? personal[0];
  const allComments = summary ? summary.targets.flatMap((t) => t.comments.map((c) => ({ key: feedbackKey(c.recordId), text: c.text }))) : [];
  const counts = reviewCounts(review, allComments);
  const exports = feedbackExports({ s, summary, review, audience, raters, fileRule, sel, guard, job });
  const { report } = reportExport({ s, review, vote, qs, job });
  const voteGate = vote ? voteGuardPending(vote, st.stats).length : 0;

  return (
    <main class="page out" id="main">
      <header class="prep-head">
        <h1>{S.output.title}</h1>
        <p class="meta">{s.name}</p>
      </header>

      {!summary && !vote && !qs && <ExportStatus job={job} />}

      {summary && (
        <FeedbackOutput
          s={s}
          summary={summary}
          audience={audience}
          setAudience={setAudience}
          counts={counts}
          needPreview={needPreview}
          previewed={previewed}
          nameFlags={nameFlags}
          openPreview={() => {
            setConfirmed(false);
            job.setMsg(null);
            setPreviewOpen(true);
          }}
          job={job}
          personal={personal}
          sel={sel}
          setWho={setWho}
          exports={exports}
        />
      )}

      {vote && <VoteOutput vote={vote} voteGate={voteGate} job={job} report={report} />}

      {qs && <OpinionOutput qs={qs} job={job} report={report} />}

      <p class="hint">{S.output.fontsNote}</p>
      <p class="hint">
        {S.output.wordFont}
        {S.output.wordFontNote}
      </p>

      {previewOpen && (
        <PreviewSheet
          personal={personal}
          people={people}
          prep={prep}
          ready={ready}
          confirmed={confirmed}
          setConfirmed={setConfirmed}
          hiddenHere={hiddenHere}
          setHiddenHere={setHiddenHere}
          onClose={() => setPreviewOpen(false)}
          onDone={(done) => {
            setSeen({ fast: sig, docs: Object.fromEntries(Object.entries(done.docs).map(([k, v]) => [k, v.sig])) });
            job.setMsg(null);
            setPreviewOpen(false);
          }}
        />
      )}

      <ActBar fixed>
        <button class="btn secondary grow" type="button" onClick={() => go('stats')}>
          {S.output.back}
        </button>
      </ActBar>
    </main>
  );
}

export type PreviewPrep = { fast: string; docs: Record<string, { sig: string; extra: string[] }> };
export type HiddenHere = Record<string, { who: string; text: string }>;

/** 匯出工作的共用狀態：正在做哪一個、進度、結果訊息；`run` 負責下載與失敗後重試（D27、#315）。 */
export function useExportJob(partialName: (done: number) => string, onStale: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  /** 批次產生的進度字串（「產生中 3 / 20」）；busy 仍是工作代號，按鈕才認得出是哪一顆在跑。 */
  const [prog, setProg] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'bad' | 'warn'; text: string; retry?: () => void; partial?: { name: string; bytes: Uint8Array; n: number } } | null>(null);
  /** 輸出進度（D27）：目前階段、第幾份／共幾份、開始時間；取消旗標。 */
  const [stage, setStage] = useState<Stage>('prepare');
  const [progN, setProgNState] = useState<ProgN | null>(null);
  /** 進度也存一份在 ref：run 的 catch 是按下按鈕那次繪製的閉包，讀狀態值永遠是舊的（#315）。 */
  const progRef = useRef<ReturnType<typeof progTracker> | null>(null);
  if (!progRef.current) progRef.current = progTracker(setProgNState);
  const setProgN = progRef.current.set;
  const startedAt = useRef(0);
  const cancelRef = useRef(false);
  // 離開輸出頁就停止批次產生，也不再跳出下載（#315）
  useEffect(
    () => () => {
      cancelRef.current = true;
    },
    [],
  );
  useEffect(() => {
    if (msg?.kind !== 'ok') return;
    const t = setTimeout(() => setMsg(null), 8000);
    return () => clearTimeout(t);
  }, [msg]);
  const staleOrFail = (e: unknown, fallback: string) => {
    if (e instanceof PreviewStale) {
      onStale();
      setMsg({ kind: 'bad', text: S.output.previewStale });
    } else setMsg({ kind: 'bad', text: fallback });
  };

  async function run(label: string, job: () => Promise<{ name: string; bytes: Uint8Array; mime: string; missing?: string[] }>) {
    setBusy(label);
    setMsg(null);
    setStage('prepare');
    setProgN(null);
    cancelRef.current = false;
    startedAt.current = Date.now();
    try {
      const out = await job();
      if (cancelRef.current) throw new Cancelled();
      downloadBytes(out.name, out.bytes, out.mime);
      const missing = out.missing ?? [];
      setMsg({ kind: missing.length > 0 ? 'warn' : 'ok', text: S.output.done(out.name) + (missing.length > 0 ? ` ${S.output.missingChars(missing.slice(0, 8).join(''), missing.length)}` : '') });
    } catch (e) {
      if (e instanceof Cancelled) setMsg({ kind: 'warn', text: extra().output.cancelled });
      else if (e instanceof PreviewStale) staleOrFail(e, S.output.failed);
      else {
        const X = extra().output;
        const at = failedAtText(progRef.current?.get() ?? null, X.failedAt);
        const pz = (e as { partialZip?: Uint8Array | null; done?: number; cause?: unknown }) ?? {};
        const partial = pz.partialZip ? { name: partialName(pz.done ?? 0), bytes: pz.partialZip, n: pz.done ?? 0 } : undefined;
        const why = partial ? failReason(pz.cause) : failReason(e);
        setMsg({ kind: 'bad', text: `${S.output.failedShort}${at} ${X.reasons[why]} ${X.alt}`, retry: () => void run(label, job), partial });
      }
    } finally {
      setBusy(null);
      setProg(null);
      setProgN(null);
    }
  }

  const dis = busy !== null;
  /** 正在跑的那顆按鈕立刻改字（不等狀態提示的延遲），其他按鈕維持原字且停用。 */
  const lbl = (key: string, text: string) => (busy === key ? (key === 'batch' && prog ? prog : S.output.working) : text);
  return { busy, setBusy, prog, setProg, msg, setMsg, stage, setStage, progN, setProgN, startedAt, cancelRef, run, staleOrFail, dis, lbl };
}

export type ExportJob = ReturnType<typeof useExportJob>;

/** 下載成功／失敗與進行中的提示：浮在畫面下方，不推擠版面，連點按鈕不會點空（#146）。 */
export function ExportStatus({ job }: { job: ExportJob }) {
  const { msg, setMsg, busy, stage, progN, startedAt, cancelRef, prog } = job;
  return msg || busy ? (
    <div class="out-status" data-testid="out-status">
      {msg && (
        <Notice
          kind={msg.kind}
          actions={
            msg.kind === 'bad' ? (
              <>
                {msg.retry && (
                  <button class="btn secondary small" type="button" data-testid="out-retry" onClick={msg.retry}>
                    {extra().output.retry}
                  </button>
                )}
                {msg.partial && (
                  <button
                    class="btn secondary small"
                    type="button"
                    data-testid="out-partial"
                    onClick={() => msg.partial && downloadBytes(msg.partial.name, msg.partial.bytes, MIME.zip)}
                  >
                    {extra().output.savePartial(msg.partial.n)}
                  </button>
                )}
                <button class="btn ghost small" type="button" onClick={() => setMsg(null)}>
                  {S.close}
                </button>
              </>
            ) : undefined
          }
        >
          {msg.text}
        </Notice>
      )}
      {busy && <ProgressNotice stage={stage} progN={progN} startedAt={startedAt.current} onCancel={() => (cancelRef.current = true)} fallback={prog ?? S.output.working} />}
    </div>
  ) : null;
}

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
}

export interface ReportContext {
  s: Session;
  review: Review;
  vote: VoteResult | null;
  qs: Question[] | null;
  job: ExportJob;
}


/** 報告回饋的四種下載：班級總表、單人、列印、全班壓縮檔。 */
export function feedbackExports(ctx: FeedbackExportContext) {
  const { s, summary, review, audience, raters, fileRule, sel, guard, job } = ctx;
  const { run, setBusy, setProg, setStage, setProgN, cancelRef, staleOrFail } = job;
  const base = displayTopic(s);
  /** 個人回饋單：依範本圖表區塊的設定（類型、參考線、顏色）替每位學生畫圖，輸出與預覽用同一套畫法。 */
  const withCharts = async () => {
    const list = personalInputs(s, summary!, review, audience, raters, { fileNameRule: fileRule });
    if (audience === 'parent') return list;
    const tools = await docTools();
    const { buildChart } = await import('../chart-types');
    const { chartText, chartPalette } = await import('../chart-text');
    const text = chartText();
    for (const p of list) {
      const out: NonNullable<PersonalFeedbackInput['charts']> = {};
      for (const spec of tools.chartSpecs(p)) {
        const key = chartKey(spec);
        if (out[key]) continue;
        try {
          const r = buildChart(spec.chartType, spec.compareLine === true, p.chart, text, { w: 440, palette: chartPalette(spec.colors) });
          out[key] = { png: await svgToPng(r.svg, r.w, r.h), h: r.h };
        } catch {
          /* 畫不出圖就不放圖，其餘照常輸出 */
        }
      }
      p.input.charts = out;
    }
    return list;
  };

  const classTable = (fmt: Fmt) =>
    run(`class-${fmt}`, async () => {
      const input = classSummaryInput(s, summary!);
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
      const { renderBatchZip, loadFonts } = await loadPdf();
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
      const bytes = await renderBatchZip(
        items,
        fonts,
        (d, t) => {
          setProg(S.output.progress(d, t));
          setProgN({ d, t });
          if (d === t) setStage('zip');
          else if (cancelRef.current) throw new Cancelled();
        },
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
        const { buildXlsx } = await loadXlsx();
        const sheets = vote ? voteSheets(vote) : opinionSheets(qs!, review, s.scale.min, s.scaleLabels ?? null);
        return { name, bytes: buildXlsx(sheets), mime: MIME.xlsx };
      }
      const doc = vote ? voteReport(s, vote) : opinionReport(s, qs!, review);
      if (fmt === 'docx') return { name, bytes: await (await loadDocx()).renderDocx(doc), mime: MIME.docx };
      const { renderPdf, loadFonts } = await loadPdf();
      {
        const r = await renderPdf(doc, await loadFonts());
        return { name, bytes: r.bytes, mime: MIME.pdf, missing: r.missingChars };
      }
    });

  return { report };
}

/** 報告回饋的輸出設定與下載欄。 */
export function FeedbackOutput(props: {
  s: Session;
  summary: FeedbackSummary;
  audience: Audience;
  setAudience: (a: Audience) => void;
  counts: ReturnType<typeof reviewCounts>;
  needPreview: boolean;
  previewed: boolean;
  nameFlags: number;
  openPreview: () => void;
  job: ExportJob;
  personal: ReturnType<typeof personalInputs>;
  sel: ReturnType<typeof personalInputs>[number] | undefined;
  setWho: (key: string) => void;
  exports: ReturnType<typeof feedbackExports>;
}) {
  const { s, summary, audience, setAudience, counts, needPreview, previewed, nameFlags, openPreview, job, personal, sel, setWho } = props;
  const { dis, lbl } = job;
  const { classTable, onePersonal, printOne, batch } = props.exports;
  const personalDis = dis || !previewed || personal.length === 0;
  return (
        <div class="out-cols">
          <div class="out-main">
          <section class="card">
            <h2>{S.output.stepWho}</h2>
            <label class="field">
              <span class="label">{S.output.topicName}</span>
              <input class="input" type="text" data-testid="topic-name" value={s.name} onChange={(e) => setSession({ name: (e.target as HTMLInputElement).value.replace(/\s+/g, ' ').trim() || s.name })} />
              <span class="hint">{S.output.topicHint}</span>
            </label>
            <OptionGroup label={S.output.audienceTitle} value={audience} options={(['teacher', 'student', 'parent'] as Audience[]).map((a) => ({ value: a, label: S.output.audiences[a] }))} onChange={setAudience} />
            <p class="hint">{S.output.audienceNotes[audience]}</p>
            {audience !== 'teacher' && counts.pending > 0 && <Notice kind="info">{S.output.unreviewed(counts.pending)}</Notice>}
            {audience !== 'teacher' && counts.flaggedPending > 0 && <Notice kind="warn">{S.output.flaggedUnreviewed(counts.flaggedPending)}</Notice>}
            {needPreview && (
              <Notice
                kind="warn"
                title={S.output.warnTitle}
                actions={
                  <button class="btn secondary small" type="button" onClick={openPreview}>
                    {previewed ? S.output.previewDone : extra().output.previewFirst(S.output.audiences[audience])}
                  </button>
                }
              >
                {S.output.warnBody}
                {nameFlags > 0 && ` ${S.output.possibleNameCount(nameFlags)}`}
              </Notice>
            )}
          </section>

          <section class="card">
            <h2>{S.output.stepTemplate}</h2>
            <p class="hint">{S.output.templateHint}</p>
            <PickerLazy />
          </section>
          </div>

          <aside class="out-side">
            <section class="card out-dl" aria-busy={dis} aria-label={S.output.stepDownload}>
              <h2>{S.output.stepDownload}</h2>
              <ExportStatus job={job} />
              <h3>{S.output.classTable}</h3>
              <div class="out-eq">
                {(['xlsx', 'docx', 'pdf'] as Fmt[]).map((f) => (
                  <button key={f} class="btn secondary" type="button" disabled={dis || summary.targets.length === 0} onClick={() => void classTable(f)}>
                    {lbl(`class-${f}`, S.output.fmtShort[f])}
                  </button>
                ))}
              </div>
              <hr class="out-sep" />
              <h3>{S.output.personal}</h3>
              {personal.length === 0 && <p class="hint">{S.output.noFeedbackTargets}</p>}
              <label class="field">
                <span class="label">{S.output.pickStudent}</span>
                <select class="input" value={sel?.key ?? ''} onChange={(e) => setWho((e.target as HTMLSelectElement).value)}>
                  {personal.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.fileName}
                    </option>
                  ))}
                </select>
              </label>
              <div class="out-pers">
                <button class="btn primary out-main-btn" type="button" disabled={personalDis} onClick={() => void onePersonal('docx')}>
                  {lbl('one-docx', S.output.downloadWord)}
                </button>
                <button class="btn secondary" type="button" disabled={personalDis} onClick={() => void onePersonal('pdf')}>
                  {lbl('one-pdf', S.output.pdf)}
                </button>
                {!isTouchDevice() && (
                  <MoreMenu disabled={personalDis} label={S.output.more}>
                    <button class="btn secondary" type="button" role="menuitem" onClick={() => void printOne()}>
                      {lbl('print', S.output.print)}
                    </button>
                  </MoreMenu>
                )}
              </div>
              {!previewed && (
                <p class="hint lock-hint">
                  <Icon name="lock" /> {S.output.needPreview}
                </p>
              )}
              <p class="hint">{S.output.noteNoRank}</p>
              <button class="btn secondary" type="button" disabled={personalDis} onClick={() => void batch()}>
                {lbl('batch', S.output.allStudents(personal.length))}
              </button>
            </section>
          </aside>
        </div>
  );
}

/** 票選結果的輸出內容與下載欄。 */
export function VoteOutput(props: {
  vote: VoteResult;
  voteGate: number;
  job: ExportJob;
  report: (fmt: Fmt) => unknown;
}) {
  const { vote, voteGate, job, report } = props;
  const { dis, lbl } = job;
  return (
        <div class="out-cols" data-testid="vote-output">
          <div class="out-main">
            <section class="card">
              <h2>{S.output.voteContent}</h2>
              {voteGate > 0 && (
                <Notice
                  kind="warn"
                  title={vt().guard.gateTitle(voteGate)}
                  actions={
                    <button class="btn secondary small" type="button" onClick={() => go('stats')}>
                      {vt().guard.backToStats}
                    </button>
                  }
                >
                  {vt().guard.gateBody}
                </Notice>
              )}
              {voteGate === 0 && multiElected(vote.positions).length > 0 && (
                <Notice kind="warn">{vt().multiElected(multiElected(vote.positions).map((m) => `${m.name}${S.paren(m.positions.join(S.listSep))}`).join(S.clauseSep))}</Notice>
              )}
              <div class="table-wrap" hidden={voteGate > 0}>
                <table class="roster-table vote-sum">
                  <thead>
                    <tr>
                      {S.output.voteCols.map((c) => (
                        <th key={c}>{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {vote.positions.map((p) => {
                      const top = p.tally.rows.filter((r) => p.election.elected.includes(r.name));
                      return (
                        <tr key={p.col.index}>
                          <td>{p.col.label}</td>
                          <td>
                            <strong>{p.election.elected.join(S.listSep) || '—'}</strong>
                          </td>
                          <td>{top.map((r) => r.votes).join(S.listSep) || '—'}</td>
                          <td>{p.election.draw ? <span class="tag warn">{S.output.voteTied}</span> : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p class="hint">{S.output.voteFileNote}</p>
            </section>
          </div>
          <aside class="out-side">
            <section class="card out-dl" aria-busy={dis} aria-label={S.output.stepDownload}>
              <h2>{S.output.voteDownload}</h2>
              <ExportStatus job={job} />
              <div class="out-pers">
                <button class="btn primary out-main-btn" type="button" disabled={dis || voteGate > 0} onClick={() => void report('docx')}>
                  {lbl('report-docx', S.output.downloadWord)}
                </button>
                <button class="btn secondary" type="button" disabled={dis || voteGate > 0} onClick={() => void report('pdf')}>
                  {lbl('report-pdf', S.output.pdf)}
                </button>
                <button class="btn secondary" type="button" disabled={dis || voteGate > 0} onClick={() => void report('xlsx')}>
                  {lbl('report-xlsx', S.output.fmtShort.xlsx)}
                </button>
              </div>
            </section>
          </aside>
        </div>
  );
}

/** 意見調查的輸出內容與下載欄。 */
export function OpinionOutput(props: {
  qs: Question[];
  job: ExportJob;
  report: (fmt: Fmt) => unknown;
}) {
  const { qs, job, report } = props;
  const { dis, lbl } = job;
  return (
        <div class="out-cols" data-testid="opinion-output">
          <div class="out-main">
            <section class="card">
              <h2>{S.output.voteContent}</h2>
              <div class="table-wrap">
                <table class="roster-table vote-sum opinion-sum">
                  <thead>
                    <tr>
                      {S.output.opinionCols.map((c) => (
                        <th key={c}>{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {qs.map((q) => {
                      const answered = q.kind === 'score' ? q.stat.n : q.kind === 'choice' ? q.stat.answered : q.stat.answers.length;
                      const top = q.kind === 'choice' ? [...q.stat.counts].sort((x, y) => y.count - x.count)[0] : undefined;
                      const gist =
                        q.kind === 'score' ? (q.stat.mean === null ? '—' : S.output.opinionMean(q.stat.mean.toFixed(2))) : q.kind === 'choice' ? (top ? `${top.option}${S.paren(top.count)}` : '—') : '—';
                      return (
                        <tr key={q.col.index}>
                          <td>{q.col.label}</td>
                          <td>{S.output.opinionKinds[q.kind]}</td>
                          <td>{answered}</td>
                          <td>{gist}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p class="hint">{S.output.opinionFileNote}</p>
            </section>
          </div>
          <aside class="out-side">
            <section class="card out-dl" aria-busy={dis} aria-label={S.output.stepDownload}>
              <h2>{S.output.voteDownload}</h2>
              <ExportStatus job={job} />
              <div class="out-pers">
                <button class="btn primary out-main-btn" type="button" disabled={dis} onClick={() => void report('docx')}>
                  {lbl('report-docx', S.output.downloadWord)}
                </button>
                <button class="btn secondary" type="button" disabled={dis} onClick={() => void report('pdf')}>
                  {lbl('report-pdf', S.output.pdf)}
                </button>
                <button class="btn secondary" type="button" disabled={dis} onClick={() => void report('xlsx')}>
                  {lbl('report-xlsx', S.output.fmtShort.xlsx)}
                </button>
              </div>
            </section>
          </aside>
        </div>
  );
}

/** 輸出學生版、家長版前逐則看過的預覽面板。 */
export function PreviewSheet(props: {
  personal: ReturnType<typeof personalInputs>;
  people: ReturnType<typeof allPeople>;
  prep: PreviewPrep | 'fail' | null;
  ready: PreviewPrep | null;
  confirmed: boolean;
  setConfirmed: (v: boolean) => void;
  hiddenHere: HiddenHere;
  setHiddenHere: (f: (h: HiddenHere) => HiddenHere) => void;
  onClose: () => void;
  onDone: (ready: PreviewPrep) => void;
}) {
  const { personal, people, prep, ready, confirmed, setConfirmed, hiddenHere, setHiddenHere, onClose, onDone } = props;
  return (
        <Sheet
          wide
          title={S.output.previewTitle}
          onClose={onClose}
          footer={
            <>
              {(!confirmed || ready === null) && (
                <p class="hint sheet-why" data-testid="preview-why">
                  {ready === null ? extra().output.whyLoading : extra().output.whyTick}
                </p>
              )}
              <button class="btn secondary" type="button" onClick={onClose}>
                {S.close}
              </button>
              <button
                class="btn primary grow"
                type="button"
                disabled={!confirmed || ready === null}
                onClick={() => ready && onDone(ready)}
              >
                {confirmed ? S.output.previewDone : S.output.previewTick}
              </button>
            </>
          }
        >
          <Notice kind="warn">{S.output.warnBody}</Notice>
          <p class="hint">{S.output.possibleNameNote}</p>
          {prep === 'fail' ? (
            <Notice kind="bad">{S.output.previewLoadFail}</Notice>
          ) : (
            ready === null && (
              <Notice kind="info" role="status">
                {S.output.previewLoading}
              </Notice>
            )
          )}
          <ul class="plain-ul preview-list" data-testid="preview">
            {personal.map((p) => (
              <li key={p.key}>
                <strong>{p.fileName}</strong>
                {(() => {
                  const gone = Object.entries(hiddenHere).filter(([k, v]) => v.who === p.key && !p.commentKeys.includes(k));
                  const teacher = p.input.teacherComment;
                  const extra = ready?.docs[p.key]?.extra ?? [];
                  const self = p.input.student.name;
                  if (p.comments.length === 0 && gone.length === 0 && !teacher && extra.length === 0) return <p class="hint">{S.output.previewEmpty}</p>;
                  return (
                    <ul class="plain-list">
                      {teacher && (
                        <li data-testid="preview-teacher">
                          <span class="hint">{S.output.previewTeacher}</span> <UnmaskedText text={teacher} hits={teacherCommentHits(teacher, people, self)} />
                        </li>
                      )}
                      {extra.length > 0 && (
                        <li data-testid="preview-override">
                          <span class="hint">{S.output.previewOverride}</span>
                          <ul class="plain-list">
                            {extra.map((t, i) => (
                              <li key={i}>
                                <UnmaskedText text={t} hits={teacherCommentHits(t, people, self)} />
                              </li>
                            ))}
                          </ul>
                        </li>
                      )}
                      {p.comments.map((c, i) => (
                        <FlaggedComment
                          key={p.commentKeys[i] ?? i}
                          text={c}
                          itemKey={p.commentKeys[i] ?? ''}
                          hiddenHere={false}
                          onHide={() => setHiddenHere((h) => ({ ...h, [p.commentKeys[i] ?? '']: { who: p.key, text: c } }))}
                        />
                      ))}
                      {gone.map(([k, v]) => (
                        <FlaggedComment key={k} text={v.text} itemKey={k} hiddenHere onHide={() => undefined} />
                      ))}
                    </ul>
                  );
                })()}
              </li>
            ))}
          </ul>
          <label class="check check-inline">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed((e.target as HTMLInputElement).checked)} />
            {S.output.previewConfirm}
          </label>
        </Sheet>
  );
}
