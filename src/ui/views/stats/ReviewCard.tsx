// 從 StatsView.tsx 拆出（#337）。
import { downloadReview, go, useAppSelector } from '../../../app/store';
import { isTouchDevice } from '../../../storage';
import { strings as S } from '../../strings';
import { extra } from '../../strings-extra';
import { BulkAdopt, CommentList } from '../ReviewParts';
import { TeacherComment } from '../Phrases';
import { ui } from './common';

interface TeacherProps {
  /** 被評學生的鍵：換學生時重設評語區的內部狀態（待確認區、搜尋字、已存提示，#330）。 */
  key: string;
  value: string;
  onChange: (v: string) => void;
  name: string;
  allNames: string[];
}

/** 審稿：獨立一張卡，帶進度（已審 N／M）；有老師評語就接在留言後面。 */
export function ReviewCard(props: { items: { key: string; text: string }[]; total: number; pending: number; teacher?: TeacherProps; hint?: string }) {
  const st = { folder: useAppSelector((a) => a.folder), review: useAppSelector((a) => a.review), reviewUnsaved: useAppSelector((a) => a.reviewUnsaved) };
  if (!st.review) return null;
  const done = props.total - props.pending;
  const R = S.review;
  return (
    <section class="card review-card" data-testid="review-card">
      <h3>
        {ui().reviewTitle}
        {props.total > 0 && <span class="tag warn">{ui().reviewDone(done, props.total)}</span>}
      </h3>
      {props.total > 0 && (
        <div class="track" role="progressbar" aria-label={ui().reviewBar} aria-valuemin={0} aria-valuemax={props.total} aria-valuenow={done}>
          <i style={{ width: `${Math.round((done / props.total) * 100)}%` }} />
        </div>
      )}
      {props.hint ? (
        <p class="hint">{props.hint}</p>
      ) : (
        <>
          <p class="hint">{R.lead}</p>
          <p class="hint">{R.count(props.items.length)}</p>
          <BulkAdopt items={props.items} />
          <CommentList items={props.items} />
        </>
      )}
      {props.teacher && (
        <div class="review-teacher">
          <h4>{R.teacherTitle}</h4>
          <p class="hint">{R.teacherHelp}</p>
          <TeacherComment key={props.teacher.key} value={props.teacher.value} onChange={props.teacher.onChange} studentName={props.teacher.name} allNames={props.teacher.allNames} />
        </div>
      )}
      {!st.reviewUnsaved && st.folder.state === 'ready' && <p class="hint">{R.savedFolder}</p>}
    </section>
  );
}

/** 頁頂一行細橫幅（可關閉本次）：還沒審的留言數與儲存狀態合併成一則。 */
export function TopBanner({ pending, flagged, onClose, canStart }: { pending: number; flagged: number; onClose: () => void; canStart?: boolean }) {
  const st = { reviewUnsaved: useAppSelector((a) => a.reviewUnsaved) };
  const unsaved = st.reviewUnsaved;
  if (pending === 0 && !unsaved) return null;
  const parts = [pending > 0 ? `${ui().bannerPending(pending)}${flagged > 0 ? `${S.paren(ui().bannerFlagged(flagged))}` : ''}` : '', unsaved ? ui().bannerUnsaved : ''].filter(Boolean);
  return (
    <div class={`strip ${flagged > 0 || unsaved ? 'warn' : 'info'}`} role="status" data-testid="top-banner">
      <span class="strip-text">{parts.join(S.clauseSep)}</span>
      {canStart && pending > 0 && (
        <button class="btn primary small" type="button" data-testid="start-review" onClick={() => go('review')}>
          {extra().reviewScreen.start}
        </button>
      )}
      {unsaved && (
        <button class="btn secondary small" type="button" onClick={() => void downloadReview()}>
          {isTouchDevice() ? S.folder.saveToFiles : S.review.downloadReview}
        </button>
      )}
      <button class="strip-x" type="button" aria-label={ui().dismiss} onClick={onClose}>
        ×
      </button>
    </div>
  );
}
