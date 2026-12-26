// 從 OutputView.tsx 拆出（#337）。版面依 DESIGN 5.42 D：桌機三欄（給誰看與版型｜預覽｜下載），手機與平板單欄。
import type { ComponentType } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { type Audience, personalInputs } from '../../../app/output';
import { type Session, setSession, go, updatePrefs, useAppSelector } from '../../../app/store';
import type { FeedbackSummary } from '../../../core';
import { reviewCounts } from '../../../app/review';
import { isTouchDevice } from '../../../storage';
import { strings as S } from '../../strings';
import { ActBar, Icon, Notice, OptionGroup } from '../../parts/parts';
import { useDesktop } from '../../parts/media';
import { extra } from '../../strings-extra';
import { FN, type Fmt } from './common';
import { type ExportJob, ExportStatus } from './job';
import { feedbackExports, mergedName } from './exports';

/** 版型選擇與預覽和編輯器同一包，開到輸出頁才載入。 */
function lazy<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let C: ComponentType<P> | null = null;
  return function Lazy(props: P) {
    const [, set] = useState(0);
    useEffect(() => {
      if (!C) void load().then((m) => { C = m.default; set((n) => n + 1); });
    }, []);
    return C ? <C {...props} /> : <p class="hint">{S.output.templateLoading}</p>;
  };
}
const PickerLazy = lazy<object>(() => import('../../editor/OutputPicker'));
const PreviewLazy = lazy<{ sel: ReturnType<typeof personalInputs>[number]; audience: Audience }>(() => import('../../editor/OutputPreview'));

/** 底部列的高度跟著選項變（5.52）：量出來寫成 --out-bar-h，頁面留白與狀態浮層依它避開。 */
function useBarHeight(on: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current?.parentElement;
    if (!on || !el || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement.style;
    const ro = new ResizeObserver(() => root.setProperty('--out-bar-h', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.removeProperty('--out-bar-h');
    };
  }, [on]);
  return ref;
}

/** 報告回饋的輸出設定、成品預覽與下載。 */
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
  const desktop = useDesktop();
  const personalDis = dis || !previewed || personal.length === 0;
  const who = S.output.audiences[audience];
  const at = Math.max(0, personal.findIndex((p) => p.key === sel?.key));
  const move = (d: number) => setWho(personal[(at + d + personal.length) % personal.length]!.key);
  const askPreview = needPreview && !previewed;
  const prefs = useAppSelector((a) => a.prefs);
  const merged = prefs.batchMode === 'merged';
  const barRef = useBarHeight(!desktop);
  const batchBtn = (
    <button class={`btn ${askPreview ? 'secondary' : 'primary'} grow`} type="button" data-testid="out-batch" disabled={personalDis} onClick={() => void batch()}>
      {lbl('batch', merged ? S.output.allMerged(personal.length) : S.output.allStudents(personal.length))}
    </button>
  );
  const previewBtn = (
    <button class="btn primary grow" type="button" onClick={openPreview}>
      {extra().output.previewFirst(who)}
    </button>
  );
  const modeChoice = (
    <>
      <OptionGroup
        label={S.output.batchModeLabel}
        value={prefs.batchMode}
        options={(['zip', 'merged'] as const).map((value) => ({ value, label: S.output.batchModes[value] }))}
        onChange={(batchMode) => updatePrefs({ batchMode })}
      />
      <p class="hint">{merged ? S.output.mergedNote(personal.length) : S.output.zipNote}</p>
      {merged && (
        <label class="check check-inline">
          <input type="checkbox" data-testid="out-duplex" checked={prefs.duplex} disabled={dis} onChange={(e) => updatePrefs({ duplex: (e.target as HTMLInputElement).checked })} />
          <span>
            {S.output.duplex}
            <small class="hint">{prefs.duplex ? S.output.duplexOn : S.output.duplexOff}</small>
          </span>
        </label>
      )}
    </>
  );
  const lockHint = !previewed && (
    <p class="hint lock-hint">
      <Icon name="lock" /> {S.output.needPreview}
    </p>
  );
  return (
    <div class="out-cols fb">
      <section class="card out-who">
        <h2>{S.output.stepWho}</h2>
        <OptionGroup label={S.output.audienceTitle} value={audience} options={(['teacher', 'student', 'parent'] as Audience[]).map((a) => ({ value: a, label: S.output.audiences[a] }))} onChange={setAudience} />
        <p class="hint">{S.output.audienceNotes[audience]}</p>
        {audience !== 'teacher' && counts.pending > 0 && <Notice kind="info">{S.output.unreviewed(counts.pending)}</Notice>}
        {audience !== 'teacher' && counts.flaggedPending > 0 && <Notice kind="warn">{S.output.flaggedUnreviewed(counts.flaggedPending)}</Notice>}
        <label class="field">
          <span class="label">{S.output.topicName}</span>
          <input class="input" type="text" data-testid="topic-name" value={s.name} onChange={(e) => setSession({ name: (e.target as HTMLInputElement).value.replace(/\s+/g, ' ').trim() || s.name })} />
          <span class="hint">{S.output.topicHint}</span>
        </label>
      </section>

      <section class="card out-prev" aria-label={S.output.previewHead}>
        <h2>{S.output.previewHead}</h2>
        {sel ? (
          <>
            <div class="out-who-row">
              <button class="btn secondary small" type="button" aria-label={S.output.prevStudent} onClick={() => move(-1)}>
                ‹
              </button>
              <select class="input" data-testid="out-student" aria-label={S.output.pickStudent} value={sel.key} onChange={(e) => setWho((e.target as HTMLSelectElement).value)}>
                {personal.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.fileName}
                  </option>
                ))}
              </select>
              <button class="btn secondary small" type="button" aria-label={S.output.nextStudent} onClick={() => move(1)}>
                ›
              </button>
            </div>
            <PreviewLazy sel={sel} audience={audience} />
          </>
        ) : (
          <p class="hint">{S.output.noFeedbackTargets}</p>
        )}
      </section>

      <section class="card out-tplcard">
        <h2>{S.output.stepTemplate}</h2>
        <PickerLazy />
      </section>

      <aside class="out-side">
        <section class="card out-dl" aria-busy={dis} aria-label={S.output.stepDownload}>
          <h2>{S.output.stepDownload}</h2>
          <ExportStatus job={job} />
          {askPreview && (
            <Notice kind="warn" title={S.output.warnTitle}>
              {S.output.warnBody}
              {nameFlags > 0 && ` ${S.output.possibleNameCount(nameFlags)}`}
            </Notice>
          )}
          {needPreview && previewed && (
            <p class="out-seen">
              <span>✓ {S.output.seenAll(who)}</span>
              <button class="btn ghost small" type="button" onClick={openPreview}>
                {S.output.seeAgain}
              </button>
            </p>
          )}
          {desktop && (
            <div class="out-primary">
              {askPreview && previewBtn}
              {modeChoice}
              {batchBtn}
              {lockHint}
            </div>
          )}
          <h3>{desktop ? S.output.oneStudent : S.output.alsoDownload}</h3>
          <div class="out-pers">
            <button class="btn secondary" type="button" disabled={personalDis} onClick={() => void onePersonal('pdf')}>
              {lbl('one-pdf', S.output.onePdf)}
            </button>
            <button class="btn secondary" type="button" disabled={personalDis} onClick={() => void onePersonal('docx')}>
              {lbl('one-docx', S.output.oneWord)}
            </button>
            {!isTouchDevice() && (
              <button class="btn secondary" type="button" disabled={personalDis} onClick={() => void printOne()}>
                {lbl('print', S.output.printOne)}
              </button>
            )}
          </div>
          <h3>{S.output.classTableForTeacher}</h3>
          <div class="out-eq">
            {(['xlsx', 'docx', 'pdf'] as Fmt[]).map((f) => (
              <button key={f} class="btn secondary" type="button" disabled={dis || summary.targets.length === 0} onClick={() => void classTable(f)}>
                {lbl(`class-${f}`, S.output.fmtShort[f])}
              </button>
            ))}
          </div>
          <details class="out-names">
            <summary>{S.output.namesAndSettings}</summary>
            {sel && <p class="hint">{S.output.oneName(`${sel.fileName} ${FN().audience[audience]}.pdf`)}</p>}
            <p class="hint">{merged ? S.output.mergedFile(mergedName(s, audience)) : S.output.zipName(`${s.name} ${FN().personal} ${FN().audience[audience]}.zip`)}</p>
            <button class="btn ghost small" type="button" onClick={() => go('settings')}>
              {S.output.toSettings}
            </button>
          </details>
          <p class="hint">{S.output.noteNoRank}</p>
        </section>
      </aside>

      {/* 手機與平板：分開／合併的選擇和主按鈕一起固定在底部（5.52）；還沒看過預覽時主按鈕是「先預覽」，全班下載停用並寫原因 */}
      {!desktop && (
        <ActBar fixed>
          <div class="out-bar" ref={barRef}>
            {askPreview && previewBtn}
            {modeChoice}
            {batchBtn}
            {lockHint}
          </div>
        </ActBar>
      )}
    </div>
  );
}
