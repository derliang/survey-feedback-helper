// 從 StatsView.tsx 拆出（#337）。
import { useState } from 'preact/hooks';
import { type FeedbackSummary, isLowSample, selfVsOthers } from '../../../core';
import { personOrder } from '../../../app/output';
import { set, useAppSelector } from '../../../app/store';
import { pageSlice } from '../../paging';
import { Pager } from '../../parts/Pager';
import { barsSvg, pairedBarsSvg } from '../../chart-svg';
import { strings as S } from '../../strings';
import { Notice } from '../../parts/parts';
import { extra } from '../../strings-extra';
import { diffText } from '../../../export/model';
import { memoLast } from '../../memo';
import { ui, f1, personName, seatOf } from './common';
import { Chart, ImageSave } from './ChartFigure';
import { Tile } from './Parts';
import { ScoreHints } from './ScoreHints';

/** 全班總覽（DESIGN 5.46 B）：先答「哪一項最弱」，名次、長條、各項分數合成一張表。 */
function ClassOverview({ summary, wide }: { summary: FeedbackSummary; wide: boolean }) {
  const session = useAppSelector((a) => a.session);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'score' | 'seat'>('score');
  const [page, setPage] = useState(0);
  const max = session?.scale.max ?? 10;
  // 比該項班級平均低滿分的 8%（滿分 10 時 0.8 分）就標 ▾
  const gap = max * 0.08;
  const X = extra().stats;
  const means = summary.classItemMeans;
  const known = means.filter((m): m is number => m !== null);
  const best = summary.items.length > 1 ? Math.max(...known) : null;
  const worst = summary.items.length > 1 ? Math.min(...known) : null;
  const rows = [...summary.targets]
    .sort((a, b) => (sort === 'score' ? (a.rank ?? 999) - (b.rank ?? 999) : personOrder(a.person, b.person)))
    .filter((r) => `${seatOf(r)} ${personName(r)}`.includes(q.trim()));
  // 超過 200 人分頁（#338）；班級平均列每頁都留著
  const pg = pageSlice(rows.length, page);
  const mean = summary.classMean.value;
  const imgSvg = barsSvg(
    [...summary.targets].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999)).map((r) => ({ label: personName(r), value: r.total ?? 0, note: f1(r.total) })),
    { title: S.stats.total, max, w: wide ? 560 : 340 },
  );
  const pos = (v: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  return (
    <>
      <div class="tiles">
        <Tile label={S.stats.classMean} value={f1(mean)} note={S.stats.classMeanNote(summary.classMean.included, summary.classMean.total)} />
        {summary.items.map((it, i) => (
          <Tile key={it.id} label={it.label} value={f1(means[i])} note={best !== worst && means[i] === best ? X.highest : best !== worst && means[i] === worst ? X.lowest : undefined} />
        ))}
        <Tile label={X.targets} value={S.stats.people(summary.targets.length)} />
      </div>
      {summary.problems.length > 0 && <Notice kind="warn">{S.stats.problems(summary.problems.length)}</Notice>}
      <ScoreHints />
      {summary.targets.some((t) => isLowSample(t.raters)) && <Notice kind="warn">{S.stats.lowRatersNote(summary.targets.filter((t) => isLowSample(t.raters)).length)}</Notice>}
      {summary.rankMayChange && <Notice kind="info">{S.stats.rankMayChange}</Notice>}
      <section class="card class-list">
        <div class="class-head">
          <h2>{X.classOverview}</h2>
          <input class="input" type="search" value={q} placeholder={X.search} aria-label={X.search} onInput={(e) => { setQ((e.target as HTMLInputElement).value); setPage(0); }} />
          <select class="input" value={sort} aria-label={X.sortBy} onChange={(e) => { setSort((e.target as HTMLSelectElement).value as 'score' | 'seat'); setPage(0); }}>
            <option value="score">{X.byScore}</option>
            <option value="seat">{X.bySeat}</option>
          </select>
        </div>
        <div class="table-wrap">
          <table class="roster-table stats-table">
            <thead>
              <tr>
                <th>{X.rank}</th>
                <th>{ui().student}</th>
                <th>{S.stats.total}</th>
                {wide && summary.items.map((i) => <th key={i.id}>{i.label}</th>)}
                {wide && <th>{S.stats.ratersCol}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.slice(pg.from, pg.to).map((r) => (
                <tr key={r.key} class="pickrow" onClick={() => set({ statSel: r.key })}>
                  <td>{r.rank ?? '—'}</td>
                  <td>
                    <button class="linkbtn" type="button">
                      {`${seatOf(r)} ${personName(r)}`.trim()}
                    </button>
                    {!wide && isLowSample(r.raters) && <span class="tag warn">{S.stats.lowRaters(r.raters)}</span>}
                  </td>
                  <td>
                    <span class="score">
                      <strong>{f1(r.total)}</strong>
                      {wide && r.total !== null && (
                        <span class="sbar" aria-hidden="true">
                          <i class={mean !== null && r.total < mean ? 'low' : ''} style={{ width: pos(r.total) }} />
                          {mean !== null && <b style={{ left: pos(mean) }} />}
                        </span>
                      )}
                    </span>
                  </td>
                  {wide &&
                    r.averageRow.map((m, i) => (
                      <td key={i}>
                        {f1(m)}
                        {m !== null && means[i] != null && (means[i] as number) - m >= gap - 1e-9 && '▾'}
                      </td>
                    ))}
                  {wide && <td>{isLowSample(r.raters) ? <span class="tag warn">{S.stats.lowRaters(r.raters)}</span> : r.raters}</td>}
                </tr>
              ))}
              <tr class="flag">
                <td colSpan={2}>{S.stats.classMean}</td>
                <td>
                  <strong>{f1(mean)}</strong>
                </td>
                {wide && means.map((m, i) => <td key={i}>{f1(m)}</td>)}
                {wide && <td />}
              </tr>
            </tbody>
          </table>
        </div>
        <Pager pg={pg} total={rows.length} onPage={setPage} testId="class-pager" />
        {wide && <p class="hint">{X.lowMark(f1(gap))}</p>}
        <ImageSave svg={imgSvg} note={[S.stats.people(summary.targets.length), mean === null ? '' : S.stats.imageMean(f1(mean), session?.scale.min ?? 0, max)].filter(Boolean).join(' · ')} />
      </section>
    </>
  );
}

export function FeedbackMain({ summary, sel, wide }: { summary: FeedbackSummary; sel: string; wide: boolean }) {
  const st = { session: useAppSelector((a) => a.session) };
  const w = wide ? 560 : 340;
  const t = summary.targets.find((x) => x.key === sel);
  if (!t) return <ClassOverview summary={summary} wide={wide} />;
  const gap = selfVsOthersMemo(summary).find((g) => g.key === t.key);
  return (
    <>
      <button class="linkbtn rv-back" type="button" onClick={() => set({ statSel: '' })}>
        {extra().stats.backToClass}
      </button>
      <h2>{`${seatOf(t)} ${personName(t)}`.trim()}</h2>
      <div class="tiles">
        <Tile label={S.stats.total} value={f1(t.total)} />
        <Tile label={S.stats.classMean} value={f1(summary.classMean.value)} note={S.stats.classMeanNote(summary.classMean.included)} />
        <Tile label={extra().stats.rank} value={S.stats.rank(t.rank)} />
        <Tile label={extra().stats.rating} value={S.stats.raters(t.raters)} />
      </div>
      <section class="card">
        <h3>{S.stats.itemsTitle}</h3>
        <Chart
          note={[`${seatOf(t)} ${personName(t)}`.trim(), S.stats.raters(t.raters), t.total === null ? '' : S.stats.imageMean(f1(t.total), st.session?.scale.min ?? 0, st.session?.scale.max ?? 10)].filter(Boolean).join(' · ')}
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
