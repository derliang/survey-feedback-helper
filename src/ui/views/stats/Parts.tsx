// 從 StatsView.tsx 拆出（#337）。
import type { ComponentChildren } from 'preact';
import { set } from '../../../app/store';
import { ui } from './common';

export function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div class="tile">
      <span class="tile-l">{label}</span>
      <span class={`tile-n${[...value].length > 4 ? ' long' : ''}`}>{value}</span>
      {note && <span class="hint">{note}</span>}
    </div>
  );
}

export function WorkList({ title, entries, sel }: { title: string; entries: { key: string; name: string; note?: string }[]; sel: string }) {
  return (
    <nav class="wb-list" aria-label={title}>
      <h2>{title}</h2>
      <ul class="plain-ul">
        {entries.map((e) => (
          <li key={e.key}>
            <button type="button" class={`rowbtn${sel === e.key ? ' on' : ''}`} aria-current={sel === e.key ? 'true' : undefined} onClick={() => set({ statSel: e.key })}>
              <span class="rb-main">
                <strong>{e.name}</strong>
                {e.note && <span class="rb-note">{e.note}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** 進階設定：預設收合，只顯示目前設定摘要。 */
export function Advanced({ summary, children }: { summary: string; children: ComponentChildren }) {
  return (
    <details class="card adv" data-testid="advanced">
      <summary>
        <span class="adv-t">
          <strong>{ui().advTitle}</strong>
          <span class="hint">{summary}</span>
        </span>
        <span class="adv-chev" aria-hidden="true" />
      </summary>
      <div class="adv-body">{children}</div>
    </details>
  );
}

/* ───────── 畫面 ───────── */
