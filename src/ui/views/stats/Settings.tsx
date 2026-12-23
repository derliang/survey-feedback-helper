// 從 StatsView.tsx 拆出（#337）。
import type { FeedbackSummary } from '../../../core';
import type { Question } from '../../../app/analysis';
import { setStats, useAppSelector } from '../../../app/store';
import { strings as S } from '../../strings';
import { OptionGroup } from '../../parts/parts';

export function FeedbackSettings({ summary }: { summary: FeedbackSummary }) {
  const st = { stats: useAppSelector((a) => a.stats) };
  const o = st.stats;
  return (
    <section class="card">
      <h3>{S.stats.settingsTitle}</h3>
      <div class="field">
        <span class="label">{S.stats.trim}</span>
        <OptionGroup
          label={S.stats.trim}
          value={o.trim}
          options={[
            { value: 0, label: S.stats.trimOff },
            { value: 1, label: S.stats.trimOne },
          ]}
          onChange={(k) => setStats({ trim: k })}
        />
        <p class="hint">{S.stats.trimHelp}</p>
      </div>
      <ReversedField items={summary.items.map((it) => ({ index: Number(it.id), label: it.label }))} />
    </section>
  );
}

/** 反向計分題的勾選（報告回饋與意見調查共用，Issue #365）。 */
function ReversedField({ items }: { items: { index: number; label: string }[] }) {
  const o = useAppSelector((a) => a.stats);
  return (
    <div class="field">
      <span class="label">{S.stats.reversedTitle}</span>
      {items.map((it) => (
        <label key={it.index} class="check">
          <input type="checkbox" checked={o.reversed.includes(it.index)} onChange={(e) => setStats({ reversed: (e.target as HTMLInputElement).checked ? [...o.reversed, it.index] : o.reversed.filter((x) => x !== it.index) })} />
          {it.label}
        </label>
      ))}
      <p class="hint">{S.stats.reversedHelp}</p>
    </div>
  );
}

/** 意見調查的統計設定：量表題可以標成反向題（Issue #365）。 */
export function OpinionSettings({ qs }: { qs: Question[] }) {
  const items = qs.filter((q) => q.kind === 'score').map((q) => ({ index: q.col.index, label: q.col.label }));
  if (items.length === 0) return null;
  return (
    <section class="card" data-testid="opinion-settings">
      <h3>{S.stats.settingsTitle}</h3>
      <ReversedField items={items} />
    </section>
  );
}

/* ───────── 審稿卡、頁頂提醒、進階設定 ───────── */
