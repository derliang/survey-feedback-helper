// 從 OutputView.tsx 拆出（#337）。
import { useEffect, useRef, useState } from 'preact/hooks';
import { downloadBytes } from '../../../storage';
import { strings as S } from '../../strings';
import { Notice } from '../../parts/parts';
import { extra } from '../../strings-extra';
import { type ProgN, failedAtText, progTracker } from '../../output-progress';
import { MIME, PreviewStale, Cancelled, type Stage, failReason } from './common';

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

/** 匯出工作的共用狀態：正在做哪一個、進度、結果訊息；`run` 負責下載與失敗後重試（D27、#315）。 */
export function useExportJob(partialName: (done: number, ext: 'zip' | 'pdf') => string, onStale: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  /** 批次產生的進度字串（「產生中 3 / 20」）；busy 仍是工作代號，按鈕才認得出是哪一顆在跑。 */
  const [prog, setProg] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'bad' | 'warn'; text: string; retry?: () => void; partial?: { name: string; bytes: Uint8Array; mime: string; n: number } } | null>(null);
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

  async function run(label: string, job: () => Promise<{ name: string; bytes: Uint8Array; mime: string; missing?: string[]; /** 接在完成提示後面的說明 */ note?: string }>) {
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
      setMsg({ kind: missing.length > 0 ? 'warn' : 'ok', text: S.output.done(out.name) + (out.note ? ` ${out.note}` : '') + (missing.length > 0 ? ` ${S.output.missingChars(missing.slice(0, 8).join(''), missing.length)}` : '') });
    } catch (e) {
      if (e instanceof Cancelled) setMsg({ kind: 'warn', text: extra().output.cancelled });
      else if (e instanceof PreviewStale) staleOrFail(e, S.output.failed);
      else {
        const X = extra().output;
        const at = failedAtText(progRef.current?.get() ?? null, X.failedAt);
        const pz = (e as { partialZip?: Uint8Array | null; done?: number; cause?: unknown; ext?: 'zip' | 'pdf' }) ?? {};
        const ext = pz.ext ?? 'zip';
        const partial = pz.partialZip ? { name: partialName(pz.done ?? 0, ext), bytes: pz.partialZip, mime: MIME[ext], n: pz.done ?? 0 } : undefined;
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
                    onClick={() => msg.partial && downloadBytes(msg.partial.name, msg.partial.bytes, msg.partial.mime)}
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
