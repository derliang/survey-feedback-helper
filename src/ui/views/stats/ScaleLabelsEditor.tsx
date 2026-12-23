// 從 StatsView.tsx 拆出（#337）。
import { setSession, useAppSelector } from '../../../app/store';
import { extra } from '../../strings-extra';
import { SCALE_PRESETS, type ScaleLabel, validateLabels } from '../../../core';

/** 量表標籤編輯（稿 11d）：1～5 分可套用同意程度／滿意度／頻率，也能逐分自訂；沒設定時 1～5 分用同意程度預設。 */
export function ScaleLabelsEditor() {
  const st = { session: useAppSelector((a) => a.session) };
  const s = st.session!;
  const L = extra().scaleLabels;
  const five = s.scale.min === 1 && s.scale.max === 5;
  const cur: ScaleLabel[] = s.scaleLabels ?? (five ? [...SCALE_PRESETS.agree] : []);
  const same = (a: readonly ScaleLabel[]) => a.length === cur.length && a.every((x) => cur.find((c) => c.value === x.value)?.label === x.label);
  const presetKey = five ? (['agree', 'satisfy', 'freq'] as const).find((k) => same(SCALE_PRESETS[k])) ?? 'custom' : 'custom';
  const values = Array.from({ length: s.scale.max - s.scale.min + 1 }, (_, i) => s.scale.min + i);
  const dup = validateLabels(cur.filter((l) => l.label.trim() !== '')).some((m) => m.code === 'dupLabel');
  const setLabel = (v: number, text: string) => {
    const next = values.map((x) => ({ value: x, label: x === v ? text : cur.find((c) => c.value === x)?.label ?? '' }));
    setSession({ scaleLabels: next });
  };
  return (
    <details class="card scale-labels" data-testid="scale-labels">
      <summary>
        <h3 class="summary-h">{L.title}</h3>
      </summary>
      <p class="hint">{L.help}</p>
      {five && (
        <div class="field">
          <span class="label">{L.preset}</span>
          <div class="seg" role="group" aria-label={L.preset}>
            {(['agree', 'satisfy', 'freq'] as const).map((k) => (
              <button key={k} type="button" class={presetKey === k ? 'on' : ''} aria-pressed={presetKey === k} onClick={() => setSession({ scaleLabels: [...SCALE_PRESETS[k]] })}>
                {L[k]}
              </button>
            ))}
            <button type="button" class={presetKey === 'custom' ? 'on' : ''} aria-pressed={presetKey === 'custom'} onClick={() => setSession({ scaleLabels: values.map((v) => ({ value: v, label: cur.find((c) => c.value === v)?.label ?? '' })) })}>
              {L.custom}
            </button>
          </div>
        </div>
      )}
      <div class="label-grid">
        {values.map((v) => (
          <label key={v} class="label-cell">
            <b>{v}</b>
            <input class="input" value={cur.find((c) => c.value === v)?.label ?? ''} aria-label={L.score(v)} onInput={(e) => setLabel(v, (e.target as HTMLInputElement).value)} />
          </label>
        ))}
      </div>
      {dup && <p class="hint" role="status">{L.dup}</p>}
      {s.scaleLabels && (
        <button class="btn ghost small" type="button" onClick={() => setSession({ scaleLabels: null })}>
          {L.reset}
        </button>
      )}
    </details>
  );
}
