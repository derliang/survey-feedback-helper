// 編輯器預覽裡的輸出區塊（數字卡、對照條、素面表、留言卡）：資料和實際輸出同一份，尺寸用同一組 pt 常數。
import { BAR_LEGEND_H, BAR_MARK, CELL_FILL, GEO, HERO_FILL, KPI, PLAIN, RUN, TONES, type BarsBlock, type KpisBlock, type TableBlock } from '../../export/model';

type Scale = { s: number };
const px = (pt: number, s: number) => `${(pt * s).toFixed(2)}px`;

export function Kpis({ b, s }: { b: KpisBlock } & Scale) {
  return (
    <div style={{ display: 'flex', gap: px(KPI.gap, s) }}>
      {b.cards.map((c) => (
        <div
          key={c.label}
          style={{
            flex: `${c.main ? KPI.mainWeight : 1} 1 0`,
            minWidth: 0,
            overflowWrap: 'anywhere',
            padding: `${px(KPI.padY, s)} ${px(KPI.padX, s)}`,
            borderRadius: px(KPI.radius, s),
            background: c.main ? TONES.next.fill : 'var(--doc-card)',
            border: `1px solid ${c.main ? TONES.next.fill : RUN.rule}`,
          }}
        >
          <div style={{ fontSize: px(KPI.labelSize, s), lineHeight: px(KPI.labelLh, s), color: RUN.color }}>{c.label}</div>
          <div style={{ fontSize: px(c.main ? KPI.mainSize : KPI.valueSize, s), lineHeight: px(KPI.valueLh, s), fontWeight: 700, color: c.main ? HERO_FILL : PLAIN.ink }}>{c.value}</div>
          {c.note && <div style={{ fontSize: px(KPI.noteSize, s), lineHeight: px(KPI.noteLh, s), color: RUN.color }}>{c.note}</div>}
        </div>
      ))}
    </div>
  );
}

export function Bars({ b, s }: { b: BarsBlock } & Scale) {
  const pct = (v: number) => `${Math.max(0, Math.min(1, v)) * 100}%`;
  return (
    <div class="ph-bars">
      {b.legend && <div style={{ fontSize: px(9, s), lineHeight: px(BAR_LEGEND_H, s), color: PLAIN.head }}>{b.legend}</div>}
      {b.rows.map((r, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: px(GEO.barGap, s), minHeight: px(GEO.barRow, s), fontSize: px(10.5, s), color: PLAIN.ink }}>
          <span style={{ width: px(b.labelW, s), flex: 'none', overflowWrap: 'anywhere' }}>{r.label}</span>
          <span style={{ flex: 1, position: 'relative', height: px(GEO.barH, s), background: 'var(--doc-sunk)' }}>
            <span style={{ display: 'block', height: '100%', width: pct(r.ratio), background: b.color }} />
            {r.mark !== undefined && <span style={{ position: 'absolute', top: px(-2, s), bottom: px(-2, s), left: pct(r.mark), width: px(2, s), background: BAR_MARK }} />}
          </span>
          <b style={{ width: px(b.valueW, s) }}>{r.text}</b>
          {b.noteW ? <b style={{ width: px(b.noteW, s), color: r.noteColor ?? PLAIN.head }}>{r.note}</b> : null}
        </div>
      ))}
    </div>
  );
}

export function DocTable({ b, s }: { b: TableBlock } & Scale) {
  const sum = b.widths.reduce((a, c) => a + c, 0) || 1;
  const cell = (i: number) => ({ width: `${((b.widths[i] ?? 0) / sum) * 100}%`, textAlign: b.align?.[i] ?? (i === 0 ? ('left' as const) : ('center' as const)), height: px(b.rowH, s), padding: `0 ${px(b.padX ?? GEO.cellPadX, s)}` });
  return (
    <table style={{ borderCollapse: 'collapse', width: '100%', tableLayout: 'fixed', fontSize: px(b.size, s) }}>
      <thead>
        <tr>
          {b.header.map((t, i) => (
            <th key={i} style={{ ...cell(i), ...(b.plain ? { borderBottom: `1.5px solid ${PLAIN.ink}`, color: PLAIN.head } : { background: '#1f4e79', color: 'var(--doc-card)' }) }}>
              {t}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {b.rows.map((r, ri) => (
          <tr key={ri} style={{ fontWeight: b.emphasisRows?.includes(ri) ? 700 : 400 }}>
            {r.map((t, i) => {
              const mark = b.marks?.[ri]?.[i];
              return (
                <td key={i} style={{ ...cell(i), borderBottom: `1px solid ${RUN.rule}`, ...(mark ? { background: CELL_FILL[mark] } : {}) }}>
                  {t}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Quote({ text, s }: { text: string } & Scale) {
  return <div style={{ background: TONES.quote.fill, padding: px(GEO.calloutPad, s), paddingLeft: px(GEO.calloutPad + GEO.calloutBar, s), fontSize: px(GEO.calloutSize, s) }}>{text}</div>;
}
