// 從 StatsView.tsx 拆出（#337）。
import { binDistribution, scoreText } from '../../../core';
import type { Question } from '../../../app/analysis';
import { openKey } from '../../../app/output';
import { setStats, useAppSelector } from '../../../app/store';
import { barsSvg } from '../../chart-svg';
import { strings as S } from '../../strings';
import { Notice } from '../../parts/parts';
import { extra } from '../../strings-extra';
import { f1, pct } from './common';
import { Chart } from './ChartFigure';
import { ScaleLabelsEditor } from './ScaleLabelsEditor';
import { Tile } from './Parts';
import { ScoreHints } from './ScoreHints';
import { ReviewCard } from './ReviewCard';

/** 量表分布的顏色：低分橘、中間灰、高分藍（DESIGN 5.46 C）；固定色碼，另存圖片時相同。 */
function diverging(i: number, n: number): string {
  const at = n > 1 ? i / (n - 1) : 1;
  if (at === 0.5) return '#c9bfae';
  if (at < 0.5) return at < 0.25 ? '#cf5f12' : '#eaa06a';
  return at > 0.75 ? '#2554d8' : '#7f9be3';
}

export function QuestionMain({ q, wide, reviewTotal }: { q: Question; wide: boolean; reviewTotal: { total: number; pending: number } }) {
  const st = { session: useAppSelector((a) => a.session), stats: useAppSelector((a) => a.stats) };
  const w = wide ? 560 : 340;
  const scale = st.session!.scale;
  if (q.kind === 'score') {
    const x = q.stat;
    // 「最高兩級」比例（稿件與 DESIGN「統計誠實」：量表題同時給 4–5 分比例，#217）
    // 寬量表（0～100）的「最高兩級」沒有意義，不顯示；分布改成每 10 分一級距（Issue #246）
    const wideScale = scale.max - scale.min > 10;
    const top2 = !wideScale && scale.max - scale.min >= 2 && x.n > 0 ? (x.distribution.at(-1) ?? 0) + (x.distribution.at(-2) ?? 0) : null;
    const bars = wideScale
      ? binDistribution(x.distribution, scale.min).map((b) => ({ label: `${b.from}–${b.to}`, value: b.count, note: `${S.stats.people(b.count)}・${x.n > 0 ? pct(b.count / x.n) : '0%'}` }))
      : x.distribution.map((c, i) => ({ color: diverging(i, x.distribution.length), label: scoreText(scale, scale.min + i, st.session!.scaleLabels ?? null), value: c, note: `${S.stats.people(c)}・${x.n > 0 ? pct(c / x.n) : '0%'}` }));
    return (
      <>
        <div class="tiles score-tiles">
          <Tile label={S.stats.mean} value={f1(x.mean)} />
          <Tile label={S.stats.median} value={f1(x.median)} />
          <Tile label={S.stats.sd} value={f1(x.sd)} />
          {top2 !== null && <Tile label={extra().stats.topShare(scale.max - 1, scale.max)} value={`${Math.round((top2 / x.n) * 100)}%`} note={extra().stats.topShareNote(top2, x.n)} />}
          <Tile label={extra().stats.valid} value={S.stats.people(x.n)} note={S.stats.blank(x.blank)} />
        </div>
        {q.reversed && <Notice kind="info">{S.stats.reversedOn}</Notice>}
        {x.invalid > 0 && <Notice kind="warn">{S.stats.invalid(x.invalid)}</Notice>}
        <ScoreHints />
        <Chart
          note={[S.stats.imageAnswered(x.n), x.mean === null ? '' : S.stats.imageMean(f1(x.mean), scale.min, scale.max)].filter(Boolean).join(' · ')}
          svg={barsSvg(
            // 橫條：高分在上，帶量表文字（如「5 非常同意」）、人數與百分比（稿 12a／12c）
            [...bars].reverse(),
            { title: q.col.label, max: Math.max(1, x.n), w },
          )}
        />
        <ScaleLabelsEditor />
      </>
    );
  }
  if (q.kind === 'choice') {
    const x = q.stat;
    return (
      <>
        <div class="tiles">
          <Tile label={extra().stats.answered} value={S.stats.people(x.answered)} note={S.stats.blank(x.blank)} />
        </div>
        <label class="check">
          <input type="checkbox" checked={q.multi} onChange={(e) => setStats({ multi: { ...st.stats.multi, [q.col.index]: (e.target as HTMLInputElement).checked } })} />
          {S.stats.multi}
          <span class="hint">{S.stats.multiHelp}</span>
        </label>
        <Chart note={S.stats.imageAnswered(x.answered)} svg={barsSvg(x.counts.map((c) => ({ label: c.option, value: c.count, note: `${c.count}${S.paren(pct(c.share))}` })), { title: q.col.label, max: Math.max(1, x.answered), w })} />
        {x.others.length > 0 && (
          <section class="card">
            <h3>{S.stats.others}</h3>
            <ul class="plain-list">
              {x.others.map((o) => (
                <li key={o.text}>
                  {o.text}{S.paren(o.count)}
                </li>
              ))}
            </ul>
          </section>
        )}
      </>
    );
  }
  const items = q.stat.answers.map((a) => ({ key: openKey(q.col.index, a.row), text: a.text }));
  return <ReviewCard items={items} total={reviewTotal.total} pending={reviewTotal.pending} />;
}

/* ───────── 票選幹部 ───────── */
