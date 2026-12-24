// 從 StatsView.tsx 拆出（#337）。
import { fixed1 } from '../../../core/text';
import { type TargetResult, cellText } from '../../../core';
import { extra } from '../../strings-extra';

export const ui = () => extra().statsUi;

export const f1 = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : fixed1(n));

export const pct = (x: number): string => `${Math.round(x * 100)}%`;

export const personName = (t: TargetResult): string => cellText(t.person.name) || t.key;

export const seatOf = (t: TargetResult): string => cellText(t.person.seat);

/* ───────── 報告回饋 ───────── */
