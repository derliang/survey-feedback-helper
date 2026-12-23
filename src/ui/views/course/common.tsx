// 從 CourseView.tsx 拆出（#337）。
import type { Assignment } from '../../../core';
import { strings as S } from '../../strings';

export const C = () => S.course;

export const PENDING = '__pending__';

export function NumInput(props: { value: string; label: string; onChange: (v: string) => void; bad?: boolean; describedBy?: string; testid?: string }) {
  return (
    <input
      class={`input num${props.bad ? ' bad' : ''}`}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      aria-label={props.label}
      aria-invalid={props.bad ? 'true' : undefined}
      aria-describedby={props.describedBy}
      data-testid={props.testid}
      value={props.value}
      onInput={(e) => props.onChange(e.currentTarget.value.replace(/[^0-9]/g, ''))}
    />
  );
}

export function Bar({ value, max, bad }: { value: number; max: number; bad?: boolean }) {
  const w = max <= 0 ? 0 : Math.min(100, Math.round((value / max) * 100));
  return (
    <div class={`cbar${bad ? ' bad' : ''}`} aria-hidden="true">
      <span style={{ width: `${w}%` }} />
    </div>
  );
}

export interface Snapshot {
  result: Assignment[] | null;
  seed: string;
}

/* ───────── 名額與規則 ───────── */
