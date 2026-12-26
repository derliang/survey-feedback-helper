import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { feedbackRecords, opinionQuestions, runFeedback, runVote, voteGuardPending } from '../../app/analysis';
import { type Audience, displayTopic, personalInputs, allPeople, feedbackKey } from '../../app/output';
import { canGoStats } from '../../app/progress';
import { emptyReview, reviewCounts } from '../../app/review';
import { go, loadReview, useAppSelector } from '../../app/store';
import { registerAssetCache, type DocModel } from '../../export';
import { docSignature, overrideTexts } from '../../app/output-check';
import { resolveSettings } from '../../editor/settings';
import { findPossibleNames } from '../../core/possible-names';
import { useCarryCheck } from './stats/CarryNotice';
import { strings as S } from '../strings';
import { DupNotice } from './DupNotice';
import { useDesktop } from '../parts/media';
import { ActBar, Notice } from '../parts/parts';
import { docTools, PreviewStale, FN, type PreviewPrep, type HiddenHere } from './output/common';
import { useExportJob, ExportStatus } from './output/job';
import { feedbackExports, reportExport } from './output/exports';
import { FeedbackOutput } from './output/FeedbackOutput';
import { VoteOutput, OpinionOutput } from './output/ResultOutputs';
import { PreviewSheet } from './output/PreviewSheet';

export function OutputView() {
  const st = { prefs: useAppSelector((a) => a.prefs), review: useAppSelector((a) => a.review), session: useAppSelector((a) => a.session), stats: useAppSelector((a) => a.stats) };
  const s = st.session;
  const desktop = useDesktop();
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
    (done, ext) => `${displayTopic(s!)} ${FN().personal} ${FN().audience[audience]}${ext === 'pdf' ? ` ${FN().wholeClass}` : ''}${FN().partial(done)}.${ext}`,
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

  useCarryCheck(ok ? s : null);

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
  const exports = feedbackExports({ s, summary, review, audience, raters, fileRule, sel, guard, job, mode: st.prefs.batchMode, duplex: st.prefs.duplex });
  const { report } = reportExport({ s, review, vote, qs, job });
  const voteGate = vote ? voteGuardPending(vote, st.stats).length : 0;

  return (
    <main class="page out" id="main">
      <header class="prep-head">
        <h1>{S.output.title}</h1>
        <p class="meta">{s.name}</p>
      </header>

      <DupNotice s={s} />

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

      {/* 報告回饋的手機與平板版，底部固定列是主要下載鈕（5.42 D），由 FeedbackOutput 自己放 */}
      {!(summary && !desktop) && (
        <ActBar fixed>
          <button class="btn secondary grow" type="button" onClick={() => go('stats')}>
            {S.output.back}
          </button>
        </ActBar>
      )}
    </main>
  );
}
