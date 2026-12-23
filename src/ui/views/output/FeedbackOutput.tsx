// 從 OutputView.tsx 拆出（#337）。
import type { ComponentChildren, ComponentType } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { type Audience, personalInputs } from '../../../app/output';
import { type Session, setSession } from '../../../app/store';
import type { FeedbackSummary } from '../../../core';
import { reviewCounts } from '../../../app/review';
import { isTouchDevice } from '../../../storage';
import { strings as S } from '../../strings';
import { Icon, Notice, OptionGroup } from '../../parts/parts';
import { extra } from '../../strings-extra';
import type { Fmt } from './common';
import { type ExportJob, ExportStatus } from './job';
import { feedbackExports } from './exports';

const PickerLazy = (() => {
  let C: ComponentType | null = null;
  return function Picker() {
    const [, set] = useState(0);
    useEffect(() => {
      if (!C) void import('../../editor/OutputPicker').then((m) => { C = m.default; set((n) => n + 1); });
    }, []);
    return C ? <C /> : <p class="hint">{S.output.templateLoading}</p>;
  };
})();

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
