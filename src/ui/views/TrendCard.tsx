import { useMemo, useState } from 'preact/hooks';
import { type FeedbackSummary, type Table } from '../../core';
import { useApp } from '../../app/store';
import { tableFromFile } from '../../app/load';
import { surveyNameFromFile } from '../../app/load';
import { type ExtraWave, consecutiveDrops, summaryFromTable, trendOf } from '../../app/trend';
import { strings as S } from '../strings';
import { linesSvg } from '../chart-svg';
import { Notice } from '../parts/parts';
import { SafeSvg } from '../parts/SafeSvg';

const f2 = (n: number | null): string => (n === null ? '—' : (Math.round(n * 100) / 100).toFixed(2));
const dir = (k: 'up' | 'down' | 'flat' | 'unknown'): string => S.trend[k];

/** 歷次趨勢：加入之前的問卷檔（只在記憶體），並排看各題班均的變化。 */
export function TrendCard({ current, label, max, wide }: { current: FeedbackSummary; label: string; max: number; wide: boolean }) {
  // 只存讀進來的表格；彙整跟著目前問卷的對應、反向題與去極端值即時重算（#278）
  const [files, setFiles] = useState<{ id: string; label: string; table: Table }[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const { session, stats } = useApp();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 只看算趨勢用得到的欄位
  const ref = useMemo(() => (session ? { cols: session.cols, scale: session.scale, opts: { trim: stats.trim, reversed: stats.reversed } } : undefined), [session?.cols, session?.scale, stats.trim, stats.reversed]);
  const extras = useMemo<ExtraWave[]>(() => files.map((f) => ({ id: f.id, label: f.label, summary: summaryFromTable(f.table, ref) })), [files, ref]);
  const trend = useMemo(() => trendOf(extras, { label: `${label}${S.paren(S.trend.current)}`, summary: current }), [extras, current, label]);
  const enough = trend.labels.length >= 2;

  const onFiles = async (picked: FileList | null) => {
    if (!picked) return;
    setMsg(null);
    const added: { id: string; label: string; table: Table }[] = [];
    for (const f of Array.from(picked)) {
      const name = surveyNameFromFile(f.name);
      try {
        const table = await tableFromFile(f);
        if (!summaryFromTable(table, ref)) setMsg(S.trend.notFeedback(name));
        else added.push({ id: `${Date.now()}-${added.length}-${name}`, label: name, table });
      } catch {
        setMsg(S.trend.unreadable(name));
      }
    }
    if (added.length > 0) setFiles((cur) => [...cur, ...added]);
  };

  const drops = enough ? consecutiveDrops(trend) : [];
  const svg = enough
    ? linesSvg([{ label: S.trend.classMean, values: trend.classMean.points.map((p) => p.value) }, ...trend.items.map((s) => ({ label: s.label, values: s.points.map((p) => p.value) }))].slice(0, 4), trend.labels, { title: S.trend.chartTitle, max, w: wide ? 560 : 340 })
    : '';

  return (
    <section class="card" data-testid="trend">
      <h2>{S.trend.title}</h2>
      <p class="hint">{S.trend.lead}</p>
      <label class="btn secondary small">
        {S.trend.add}
        <input type="file" accept=".xlsx,.csv,.tsv" multiple class="sr" aria-label={S.trend.addAria} data-testid="trend-input" onChange={(e) => void onFiles((e.target as HTMLInputElement).files)} />
      </label>
      {msg && <Notice kind="warn">{msg}</Notice>}
      {extras.length > 0 && (
        <ul class="plain-list">
          {extras.map((x) => (
            <li key={x.id}>
              {x.label}{' '}
              <button class="linkbtn" type="button" onClick={() => setFiles((cur) => cur.filter((c) => c.id !== x.id))}>
                {S.trend.remove}
              </button>
            </li>
          ))}
        </ul>
      )}
      {!enough && <p class="hint">{S.trend.needTwo}</p>}
      {drops.map((d) => (
        <Notice key={d.label} kind="warn">
          {S.trend.drops(d.label, f2(d.from), f2(d.to))}
        </Notice>
      ))}
      {enough && (
        <>
          <figure class="chart-fig">
            <SafeSvg class="chart" svg={svg} />
          </figure>
          <div class="table-wrap">
            <table class="roster-table" data-testid="trend-table">
              <thead>
                <tr>
                  <th>{S.trend.colItem}</th>
                  {trend.labels.map((l) => (
                    <th key={l}>{l}</th>
                  ))}
                  <th>{S.trend.colChange}</th>
                </tr>
              </thead>
              <tbody>
                {[trend.classMean, ...trend.items].map((s) => (
                  <tr key={s.key}>
                    <th scope="row">{s.label}</th>
                    {s.points.map((p, i) => (
                      <td key={i}>{f2(p.value)}</td>
                    ))}
                    <td>
                      {s.change === null ? '—' : `${s.change > 0 ? '+' : ''}${f2(s.change)} `}
                      {dir(s.direction)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p class="hint">{S.trend.matchNote}</p>
        </>
      )}
    </section>
  );
}
