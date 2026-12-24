// 獨立審稿畫面（DESIGN 5.46 A；U7）：左欄學生清單與整班進度、中間逐則審、右欄學生會看到的回饋單。
import type { ComponentType } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { feedbackRecords, runFeedback } from '../../app/analysis';
import { feedbackKey, personalInputs } from '../../app/output';
import { canGoStats } from '../../app/progress';
import { reviewCounts, setTeacher } from '../../app/review';
import { go, loadReview, set, updateReview, useAppSelector } from '../../app/store';
import { strings as S } from '../strings';
import { extra } from '../strings-extra';
import { ActBar, LiveStatus, useDesktop } from '../parts/parts';
import { BulkAdopt, CommentList, SaveNote } from './ReviewParts';
import { TeacherComment } from './Phrases';
import { personName, seatOf } from './stats/common';

type Sel = ReturnType<typeof personalInputs>[number];
let Preview: ComponentType<{ sel: Sel; audience: 'student' }> | null = null;

/** 成品預覽和編輯器同一包，桌機開到審稿畫面才載入。 */
function StudentPreview({ sel }: { sel: Sel }) {
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!Preview) void import('../editor/OutputPreview').then((m) => { Preview = m.default; redraw((n) => n + 1); });
  }, []);
  return Preview ? <Preview sel={sel} audience="student" /> : <p class="hint">{S.output.previewLoading}</p>;
}

export function ReviewView() {
  const session = useAppSelector((a) => a.session);
  const stats = useAppSelector((a) => a.stats);
  const review = useAppSelector((a) => a.review);
  const statSel = useAppSelector((a) => a.statSel);
  const desktop = useDesktop();
  const s = session;
  const ok = s !== null && canGoStats(s) && s.kind === 'feedback';
  useEffect(() => {
    if (ok) void loadReview();
  }, [ok, s?.surveyId]);
  const fb = useMemo(() => (ok ? runFeedback(s, stats) : null), [ok, s, stats]);
  const raters = useMemo(() => (ok ? feedbackRecords(s).map((r) => r.rater) : []), [ok, s]);
  const targets = useMemo(() => (fb ? [...fb.targets].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999)) : []), [fb]);
  const personal = useMemo(() => (desktop && ok && fb && review ? personalInputs(s, fb, review, 'student', raters) : []), [desktop, ok, s, fb, review, raters]);

  const at = Math.max(0, targets.findIndex((t) => t.key === statSel));
  const move = (d: number) => {
    const next = targets[at + d];
    if (!next) return;
    set({ statSel: next.key });
    window.scrollTo?.(0, 0);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        move(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const R = extra().reviewScreen;
  const t = targets[at];
  const itemsOf = (x: (typeof targets)[number]) => x.comments.map((c) => ({ key: feedbackKey(c.recordId), text: c.text }));
  const rows = review ? targets.map((x) => ({ t: x, c: reviewCounts(review, itemsOf(x)) })) : [];
  const done = rows.filter((r) => r.c.pending === 0).length;
  const sel = t && personal.find((p) => p.key === t.key);

  return (
    <main class="page stats rv" id="main">
      <header class="prep-head">
        <button class="linkbtn" type="button" onClick={() => go('stats')}>
          {R.back}
        </button>
        <h1>{R.title}</h1>
        {t && review && (
          <>
            <p class="meta" data-testid="rv-progress">
              {desktop ? R.done(done, targets.length) : R.pos(at + 1, targets.length, done)}
            </p>
            <div class="track" role="progressbar" aria-label={R.title} aria-valuemin={0} aria-valuemax={targets.length} aria-valuenow={done}>
              <i style={{ width: `${Math.round((done / targets.length) * 100)}%` }} />
            </div>
          </>
        )}
      </header>
      {t && review && (
        <div class="rv-cols">
          {desktop && (
            <nav class="rv-list" aria-label={R.listTitle}>
              <ul class="plain-ul">
                {rows.map((r) => (
                  <li key={r.t.key}>
                    <button type="button" class={`rowbtn${r.t.key === t.key ? ' on' : ''}`} aria-current={r.t.key === t.key ? 'true' : undefined} onClick={() => set({ statSel: r.t.key })}>
                      <span class="rb-main">
                        <strong>{`${seatOf(r.t)} ${personName(r.t)}`.trim()}</strong>
                        <span class="rb-note">{r.c.total === 0 ? R.none : r.c.pending === 0 ? R.finished : R.left(r.c.pending)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <section class="card rv-main">
            <h2>{R.heading(`${seatOf(t)} ${personName(t)}`.trim(), t.comments.length)}</h2>
            <LiveStatus text={extra().nowShowing(personName(t))} />
            <BulkAdopt key={t.key} items={itemsOf(t)} />
            <CommentList items={itemsOf(t)} />
            <details class="rv-teacher" key={`${t.key}-${desktop}`} open={desktop}>
              <summary>{R.teacher}</summary>
              <TeacherComment
                key={t.key}
                value={review.teacher[t.key] ?? ''}
                onChange={(v) => updateReview((r) => setTeacher(r, t.key, v))}
                studentName={personName(t)}
                allNames={targets.map(personName)}
              />
            </details>
            <SaveNote />
          </section>
          {desktop && sel && (
            <aside class="card rv-prev" aria-label={R.preview}>
              <h2>{R.preview}</h2>
              <StudentPreview sel={sel} />
            </aside>
          )}
        </div>
      )}
      <ActBar fixed>
        <button class="btn secondary" type="button" disabled={at === 0} onClick={() => move(-1)}>
          {R.prev}
        </button>
        {desktop && <span class="hint">{R.shortcut}</span>}
        <button class="btn primary grow" type="button" disabled={at >= targets.length - 1} onClick={() => move(1)}>
          {R.next}
        </button>
      </ActBar>
    </main>
  );
}
