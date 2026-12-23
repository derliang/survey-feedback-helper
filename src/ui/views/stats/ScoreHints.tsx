// 從 StatsView.tsx 拆出（#337）。
import { useMemo } from 'preact/hooks';
import { detectScale, scaleSuspect, scoreSignature, suspectScoreColumns, withRole } from '../../../app/columns';
import { setSession, useAppSelector } from '../../../app/store';
import { strings as S } from '../../strings';
import { Notice } from '../../parts/parts';

/** 報告回饋統計頁的資料提示：疑似評分欄被當成選擇題、量表疑似不符（Issue #145）。 */
export function ScoreHints() {
  // 只訂閱 session：打老師評語、提示訊息出現消失都不重繪；兩個整表掃描只在表格、欄位或量表改變時重算（#322）
  const s = useAppSelector((st) => st.session);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 只看掃描用得到的欄位，session 其他部分改變不必重掃
  const suspects = useMemo(() => (s && s.kind === 'feedback' ? suspectScoreColumns(s.table, s.cols) : []), [s?.kind, s?.table, s?.cols]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 只看掃描用得到的欄位，session 其他部分改變不必重掃
  const sus = useMemo(() => (s && (s.kind === 'feedback' || s.kind === 'opinion') ? scaleSuspect(s.table, s.cols, s.scale, s.scaleConfirmed) : null), [s?.kind, s?.table, s?.cols, s?.scale, s?.scaleConfirmed]);
  if (!s || (s.kind !== 'feedback' && s.kind !== 'opinion')) return null;
  // 疑似評分欄的提示只在報告回饋；量表疑似不符兩種都提醒（Issue #210）
  if (suspects.length === 0 && !sus) return null;
  const toScore = (index: number) =>
    setSession((cur) => {
      const cols = withRole(cur.cols, index, 'score');
      return scoreSignature(cols) === scoreSignature(cur.cols) ? { cols } : { cols, scaleConfirmed: false, scale: detectScale(cur.table, cols) };
    });
  return (
    <div data-testid="score-hints">
      {suspects.map((c) => (
        <Notice
          key={c.index}
          kind="warn"
          actions={
            <button class="btn primary small" type="button" onClick={() => toScore(c.index)}>
              {S.stats.suspectScoreBtn(c.label)}
            </button>
          }
        >
          {S.stats.suspectScoreCol(c.label)}
        </Notice>
      ))}
      {sus && (
        <Notice
          kind="warn"
          actions={
            <>
              <button class="btn primary small" type="button" onClick={() => setSession({ scale: { min: 1, max: 5 }, scaleConfirmed: true })}>
                {S.stats.scaleSuspectBtn}
              </button>
              <button class="btn secondary small" type="button" onClick={() => setSession({ scaleConfirmed: true })}>
                {S.stats.scaleSuspectKeep}
              </button>
            </>
          }
        >
          {S.stats.scaleSuspect(sus.outliers, sus.total)}
        </Notice>
      )}
    </div>
  );
}
