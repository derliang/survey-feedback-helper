import { useEffect, useMemo, useState } from 'preact/hooks';
import { type Question, opinionQuestions, runFeedback, runVote, voteGuardPending, blankColumns } from '../../app/analysis';
import { canGoStats } from '../../app/progress';
import { feedbackKey, openKey } from '../../app/output';
import { reviewCounts, setTeacher, staleReviews } from '../../app/review';
import { go, loadReview, updateReview, useAppSelector, type Session } from '../../app/store';
import { TrendCard } from './TrendCard';
import { strings as S } from '../strings';
import { DupNotice } from './DupNotice';
import { ActBar, LiveStatus, Notice, useWide } from '../parts/parts';
import { Keywords } from './ReviewParts';
import { extra } from '../strings-extra';
import { CommentsView, CrossView, type OpinionView, ViewTabs } from './OpinionTabs';
import { memoLast } from '../memo';
import { ui, f1, pct, personName, seatOf } from './stats/common';
import { WorkList, Advanced } from './stats/Parts';
import { FeedbackMain } from './stats/FeedbackMain';
import { QuestionMain } from './stats/QuestionMain';
import { VoteMain } from './stats/VoteMain';
import { VoteRulesCard } from './stats/VoteRulesCard';
import { FeedbackSettings, OpinionSettings } from './stats/Settings';
import { ReviewCard, TopBanner } from './stats/ReviewCard';
import { CarryNotice, useCarryCheck } from './stats/CarryNotice';

export function StatsView() {
  const st = { prefs: useAppSelector((a) => a.prefs), review: useAppSelector((a) => a.review), session: useAppSelector((a) => a.session), statSel: useAppSelector((a) => a.statSel), stats: useAppSelector((a) => a.stats) };
  const wide = useWide();
  const [bannerOff, setBannerOff] = useState(false);
  const [view, setView] = useState<OpinionView>('q');
  const s = st.session;
  const ok = s !== null && canGoStats(s);
  useEffect(() => {
    if (ok) void loadReview();
  }, [ok, s?.surveyId]);
  useCarryCheck(ok ? s : null);

  const fb = useMemo(() => (ok && s.kind === 'feedback' ? runFeedback(s, st.stats) : null), [ok, s, st.stats]);
  const qs = useMemo(() => (ok && s.kind === 'opinion' ? opinionQuestions(s, st.stats) : null), [ok, s, st.stats]);
  const vote = useMemo(() => (ok && s.kind === 'vote' ? runVote(s, st.stats) : null), [ok, s, st.stats]);

  if (!ok) {
    return (
      <main class="page" id="main">
        <h1>{S.stats.title}</h1>
        <Notice kind="warn">{S.stats.locked}</Notice>
        <ActBar>
          <button class="btn secondary grow" type="button" onClick={() => go(s ? 'prepare' : 'home')}>
            {S.stats.goPrep}
          </button>
        </ActBar>
      </main>
    );
  }

  let entries: { key: string; name: string; note?: string }[] = [];
  let sel = st.statSel ?? '';
  let listTitle: string = S.stats.listTitle.opinion;
  let commentItems: { key: string; text: string }[] = [];
  if (fb) {
    listTitle = S.stats.listTitle.feedback;
    entries = [{ key: '', name: extra().stats.classOverview }, ...fb.targets.map((t) => ({ key: t.key, name: `${seatOf(t)} ${personName(t)}`.trim() }))];
    if (!entries.some((e) => e.key === sel)) sel = '';
    commentItems = fb.targets.flatMap((t) => t.comments.map((c) => ({ key: feedbackKey(c.recordId), text: c.text })));
  } else if (qs) {
    listTitle = S.stats.listTitle.opinion;
    entries = qs.map((q) => ({ key: String(q.col.index), name: q.col.label, note: keyNumber(q) }));
    if (!entries.some((e) => e.key === sel)) sel = entries[0]?.key ?? '';
    commentItems = qs.flatMap((q) => (q.kind === 'comment' ? q.stat.answers.map((a) => ({ key: openKey(q.col.index, a.row), text: a.text })) : []));
  } else if (vote) {
    listTitle = S.stats.listTitle.vote;
    const guardPending = voteGuardPending(vote, st.stats).length > 0;
    entries = vote.positions.map((p) => ({ key: String(p.col.index), name: p.col.label, note: guardPending ? '' : p.election.elected.join(S.listSep) }));
    if (!entries.some((e) => e.key === sel)) sel = entries[0]?.key ?? '';
  }
  const counts = st.review ? reviewCounts(st.review, commentItems) : null;
  const stale = st.review ? staleReviews(st.review, commentItems) : 0;
  const total = { total: counts?.total ?? 0, pending: counts?.pending ?? 0 };
  const selQ = qs?.find((q) => String(q.col.index) === sel);
  const selT = fb?.targets.find((t) => t.key === sel);
  const blanks = qs ? blankColumnsMemo(s) : [];
  const hasComments = commentItems.length > 0;
  const hasScoreQ = qs?.some((q) => q.kind === 'score') ?? false;
  const showBanner = !bannerOff && st.review !== null && hasComments;

  const o = st.stats;
  const advSummary = fb
    ? [
        `${ui().advTrim}${S.colon}${o.trim === 0 ? ui().advTrimOff : ui().advTrimOne}`,
        `${ui().advReversed}${S.colon}${ui().advReversedN(o.reversed.length)}`,
        ...(hasComments ? [`${ui().advWords}${S.colon}${ui().advWordsN(st.review?.keywords.length ?? 0)}`] : []),
      ].join('・')
    : vote
      ? `${ui().advRules}${S.colon}${[S.stats.ruleMultiOpts[o.voteRules.multi], S.stats.ruleSelfOpts[o.voteRules.self], S.stats.ruleTimeOpts[o.voteRules.time]].join('・')}`
      : [
          ...(hasScoreQ ? [`${ui().advReversed}${S.colon}${ui().advReversedN(o.reversed.length)}`] : []),
          ...(hasComments ? [`${ui().advWords}${S.colon}${ui().advWordsN(st.review?.keywords.length ?? 0)}`] : []),
        ].join('・');
  const hasAdvanced = fb !== null || vote !== null || (qs !== null && (hasComments || hasScoreQ));

  return (
    <main class="page stats" id="main">
      <header class="prep-head">
        <h1>{S.stats.title}</h1>
        <p class="meta">
          {s.name}・{S.stats.rows(s.table.rows.length - s.excluded.length)}
          {s.excluded.length > 0 && <span class="tag">{S.stats.excluded(s.excluded.length)}</span>}{' '}
          <button class="linkbtn" type="button" onClick={() => go('method')}>
            {S.stats.methodLink}
          </button>
        </p>
      </header>
      <CarryNotice s={s} vote={vote} />
      <DupNotice s={s} />
      {showBanner && <TopBanner pending={total.pending} flagged={counts?.flaggedPending ?? 0} onClose={() => setBannerOff(true)} canStart={fb !== null} />}
      {stale > 0 && (
        <Notice kind="warn">
          {extra().review.stale(stale)}
        </Notice>
      )}
      {qs && <ViewTabs value={view} onChange={setView} />}
      {qs && view === 'cross' && <CrossView s={s} />}
      {qs && view === 'comments' && <CommentsView qs={qs} items={commentItems} />}
      {(!qs || view === 'q') && (
      <div class={`wb${fb ? ' wb-single' : ' wb-noside'}`}>
        {!fb && <WorkList title={listTitle} entries={entries} sel={sel} />}
        <LiveStatus text={extra().nowShowing(entries.find((e) => e.key === sel)?.name ?? '')} />
        <section class="wb-main">
          {blanks.length > 0 && <Notice kind="info">{ui().blankCols(blanks.map((c) => c.label))}</Notice>}
          {fb && <FeedbackMain summary={fb} sel={sel} wide={wide} />}
          {fb && sel === '' && <TrendCard current={fb} label={s.name} max={s.scale.max} wide={wide} />}
          {qs && selQ && <QuestionMain q={selQ} wide={wide} reviewTotal={total} />}
          {qs && !selQ && <p class="hint">{S.stats.noData}</p>}
          {vote && <VoteMain v={vote} sel={sel} wide={wide} />}
          {fb && selT && st.review && (
            <ReviewCard
              items={selT.comments.map((c) => ({ key: feedbackKey(c.recordId), text: c.text }))}
              total={total.total}
              pending={total.pending}
              teacher={{
                key: selT.key,
                value: st.review.teacher[selT.key] ?? '',
                onChange: (v) => updateReview((r) => setTeacher(r, selT.key, v)),
                name: personName(selT),
                allNames: fb.targets.map(personName),
              }}
            />
          )}
        </section>
      </div>
      )}
      {hasAdvanced && (
        <Advanced summary={advSummary}>
          {fb && <FeedbackSettings summary={fb} />}
          {qs && <OpinionSettings qs={qs} />}
          {vote && <VoteRulesCard v={vote} />}
          {hasComments && <Keywords />}
        </Advanced>
      )}
      <ActBar fixed>
        <button class="btn secondary" type="button" onClick={() => go('prepare')}>
          {S.back}
        </button>
        <button class="btn primary grow" type="button" onClick={() => go('output')}>
          {S.stats.toOutput}
        </button>
      </ActBar>
    </main>
  );
}

/** 左欄每題帶一個重點數字（DESIGN 5.46 C）。 */
function keyNumber(q: Question): string {
  if (q.kind === 'score') return `${S.stats.mean} ${f1(q.stat.mean)}`;
  if (q.kind === 'comment') return extra().stats.nComments(q.stat.answers.length);
  const top = [...q.stat.counts].sort((a, b) => b.count - a.count)[0];
  return top && top.count > 0 ? `${top.option} ${pct(top.share)}` : '';
}

const blankColumnsMemo = memoLast((s: Session) => blankColumns(s), (s) => [s.table, s.cols, s.excluded]);
