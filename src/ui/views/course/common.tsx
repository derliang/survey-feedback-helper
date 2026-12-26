// 從 CourseView.tsx 拆出（#337）。
import type { Assignment } from '../../../core';
import { type CourseState, countInput, parseCount } from '../../../app/course-app';
import { extra } from '../../strings-extra';
import { strings as S } from '../../strings';

export const C = () => S.course;

export const PENDING = '__pending__';

export function NumInput(props: { value: string; label: string; onChange: (v: string) => void; bad?: boolean; describedBy?: string; testid?: string }) {
  const invalid = props.value.trim() !== '' && parseCount(props.value) === null;
  const bad = props.bad || invalid;
  return (
    <>
    <input
      class={`input num${bad ? ' bad' : ''}`}
      type="text"
      inputMode="numeric"
      aria-label={props.label}
      aria-invalid={bad ? 'true' : undefined}
      aria-describedby={props.describedBy}
      data-testid={props.testid}
      value={props.value}
      onInput={(e) => props.onChange(countInput(e.currentTarget.value))}
    />
    {invalid && <span class="field-err">{extra().course.badNumber}</span>}
    </>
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

/** 「復原」要回到的狀態；basis 與 ranAt 一起還原，過期警告才不會不見（#440）。 */
export type Snapshot = Pick<CourseState, 'result' | 'seed' | 'basis' | 'ranAt'>;

/* ───────── 名額與規則 ───────── */
