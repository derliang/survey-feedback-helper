// 從 StatsView.tsx 拆出（#337）。
import { type FeedbackSummary, isLowSample, selfVsOthers } from '../../../core';
import { useAppSelector } from '../../../app/store';
import { barsSvg, pairedBarsSvg } from '../../chart-svg';
import { strings as S } from '../../strings';
import { Notice } from '../../parts/parts';
import { extra } from '../../strings-extra';
import { diffText } from '../../../export/model';
import { memoLast } from '../../memo';
import { ui, f1, personName, seatOf } from './common';
import { Chart } from './ChartFigure';
import { Tile } from './Parts';
import { ScoreHints } from './ScoreHints';

export function FeedbackMain({ summary, sel, wide }: { summary: FeedbackSummary; sel: string; wide: boolean }) {
  const st = { session: useAppSelector((a) => a.session) };
  const w = wide ? 560 : 340;
  const t = summary.targets.find((x) => x.key === sel);
  if (!t) {
    // 全班總覽
    const rows = [...summary.targets].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
    return (
      <>
        <div class="tiles">
          <Tile label={S.stats.classMean} value={f1(summary.classMean.value)} note={S.stats.classMeanNote(summary.classMean.included, summary.classMean.total)} />
          <Tile label={extra().stats.targets} value={S.stats.people(summary.targets.length)} />
        </div>
        {summary.problems.length > 0 && <Notice kind="warn">{S.stats.problems(summary.problems.length)}</Notice>}
        <ScoreHints />
        {summary.targets.some((t) => isLowSample(t.raters)) && (
          <Notice kind="warn">{S.stats.lowRatersNote(summary.targets.filter((t) => isLowSample(t.raters)).length)}</Notice>
        )}
        {summary.rankMayChange && <Notice kind="info">{S.stats.rankMayChange}</Notice>}
        <Chart
          svg={barsSvg(
            rows.map((r) => ({ label: personName(r), value: r.total ?? 0, note: f1(r.total) })),
            { title: S.stats.total, max: st.session?.scale.max ?? 10, w },
          )}
        />
        <div class="table-wrap">
          <table class="roster-table stats-table">
            <thead>
              <tr>
                <th>{extra().stats.rank}</th>
                {wide ? (
                  <>
                    <th>{extra().stats.seat}</th>
                    <th>{extra().stats.name}</th>
                  </>
                ) : (
                  <th>{ui().student}</th>
                )}
                {summary.items.map((i) => (
                  <th key={i.id}>{i.label}</th>
                ))}
                <th>{S.stats.total}</th>
                <th>{S.stats.ratersCol}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>{r.rank ?? '—'}</td>
                  {wide ? (
                    <>
                      <td>{seatOf(r)}</td>
                      <td>{personName(r)}</td>
                    </>
                  ) : (
                    <td>{`${seatOf(r)} ${personName(r)}`.trim()}</td>
                  )}
                  {r.averageRow.map((m, i) => (
                    <td key={i}>{f1(m)}</td>
                  ))}
                  <td>
                    <strong>{f1(r.total)}</strong>
                  </td>
                  <td>{isLowSample(r.raters) ? <span class="tag warn">{S.stats.lowRaters(r.raters)}</span> : r.raters}</td>
                </tr>
              ))}
              <tr class="flag">
                <td colSpan={wide ? 3 : 2}>{S.stats.classMean}</td>
                {summary.classItemMeans.map((m, i) => (
                  <td key={i}>{f1(m)}</td>
                ))}
                <td>
                  <strong>{f1(summary.classMean.value)}</strong>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </>
    );
  }
  const gap = selfVsOthersMemo(summary).find((g) => g.key === t.key);
  return (
    <>
      <div class="tiles">
        <Tile label={S.stats.total} value={f1(t.total)} />
        <Tile label={S.stats.classMean} value={f1(summary.classMean.value)} note={S.stats.classMeanNote(summary.classMean.included)} />
        <Tile label={extra().stats.rank} value={S.stats.rank(t.rank)} />
        <Tile label={extra().stats.rating} value={S.stats.raters(t.raters)} />
      </div>
      <section class="card">
        <h3>{S.stats.itemsTitle}</h3>
        <Chart
          svg={pairedBarsSvg(
            summary.items.map((it, i) => ({ label: it.label, a: t.averageRow[i] ?? null, b: summary.classItemMeans[i] ?? null })),
            { title: S.stats.itemsTitle, max: st.session?.scale.max ?? 10, aName: S.stats.mine, bName: S.stats.classAvg, w },
          )}
        />
      </section>
      <section class="card">
        <h3>{S.stats.selfTitle}</h3>
        {!gap?.hasSelf ? (
          <p class="hint">{S.stats.selfNone}</p>
        ) : (
          <div class="table-wrap">
            <table class="roster-table">
              <thead>
                <tr>
                  <th>{extra().stats.question}</th>
                  <th>{extra().stats.self}</th>
                  <th>{extra().stats.others}</th>
                  <th>{extra().stats.gap}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {gap.items.map((g, i) => (
                  <tr key={g.itemId}>
                    <td>{summary.items[i]?.label}</td>
                    <td>{f1(g.self)}</td>
                    <td>{f1(g.others)}</td>
                    <td>{g.gap === null || g.self === null || g.others === null ? '—' : diffText(g.self, g.others)}</td>
                    <td>{g.kind === 'over' ? S.stats.selfOver : g.kind === 'under' ? S.stats.selfUnder : g.kind === 'aligned' ? S.stats.selfAligned : S.stats.selfUnknown}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {t.selfComment && (
          <p data-testid="self-comment">
            <strong>{S.stats.selfComment}</strong>
            {t.selfComment}
          </p>
        )}
        <p class="hint">{S.stats.gapNote}</p>
      </section>
    </>
  );
}

/* ───────── 意見調查 ───────── */

/** 衍生資料的單格記憶（#322）：統計頁每次重繪（打評語、toast）都會跑到這裡，資料沒變就沿用上次結果。 */
const selfVsOthersMemo = memoLast((summary: FeedbackSummary) => selfVsOthers(summary), (summary) => [summary]);
