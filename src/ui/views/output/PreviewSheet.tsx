// 從 OutputView.tsx 拆出（#337）。
import { useMemo } from 'preact/hooks';
import { personalInputs, allPeople } from '../../../app/output';
import { teacherCommentHits } from '../../../app/output-check';
import { PreviewActions } from '../ReviewParts';
import { findPossibleNames, type PossibleName } from '../../../core/possible-names';
import { strings as S } from '../../strings';
import { Notice, Sheet } from '../../parts/parts';
import { extra } from '../../strings-extra';
import type { PreviewPrep, HiddenHere } from './common';

/** 把提醒的人名用警示底標出。 */
function markParts(text: string, hits: PossibleName[]): preact.ComponentChildren[] {
  const parts: preact.ComponentChildren[] = [];
  let at = 0;
  hits.forEach((h, i) => {
    if (h.start > at) parts.push(text.slice(at, h.start));
    parts.push(
      <mark key={i} class={'pn pn-' + h.level} title={h.level === 'high' ? S.output.possibleNameHigh : S.output.possibleNameLow}>
        {h.text}
      </mark>,
    );
    at = h.end;
  });
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

/** 老師的話、個別版本的文字：不會自動遮蔽姓名，名單上其他人的姓名與可能的人名都標出。 */
function UnmaskedText({ text, hits }: { text: string; hits: PossibleName[] }) {
  if (hits.length === 0) return <span>{text}</span>;
  return (
    <span>
      {markParts(text, hits)} <span class="tag warn">{S.output.unmaskedNameTag}</span>
    </span>
  );
}

/** 逐則預覽的留言：可能含名單外人名的用警示底標出（只是提醒，沒標出不代表沒有）。 */
function FlaggedComment({ text, itemKey, hiddenHere, onHide }: { text: string; itemKey: string; hiddenHere: boolean; onHide: () => void }) {
  const hits: PossibleName[] = useMemo(() => findPossibleNames(text, { includeLow: true }), [text]);
  if (hits.length === 0) {
    return (
      <li class={hiddenHere ? 'cm-text hidden' : undefined} data-testid="preview-comment">
        <PreviewActions itemKey={itemKey} text={text} hidden={hiddenHere} onHide={onHide}>
          <span>{text}</span>
        </PreviewActions>
      </li>
    );
  }
  const parts = markParts(text, hits);
  const high = hits.some((h) => h.level === 'high');
  return (
    <li class={'flagged-comment ' + (high ? 'high' : 'low')} data-testid="flagged-comment">
      <PreviewActions itemKey={itemKey} text={text} hidden={hiddenHere} onHide={onHide}>
        <span>
          {parts} <span class="tag warn">{S.output.possibleNameTag}</span>
        </span>
      </PreviewActions>
    </li>
  );
}

/** 輸出學生版、家長版前逐則看過的預覽面板。 */
export function PreviewSheet(props: {
  personal: ReturnType<typeof personalInputs>;
  people: ReturnType<typeof allPeople>;
  prep: PreviewPrep | 'fail' | null;
  ready: PreviewPrep | null;
  confirmed: boolean;
  setConfirmed: (v: boolean) => void;
  hiddenHere: HiddenHere;
  setHiddenHere: (f: (h: HiddenHere) => HiddenHere) => void;
  onClose: () => void;
  onDone: (ready: PreviewPrep) => void;
}) {
  const { personal, people, prep, ready, confirmed, setConfirmed, hiddenHere, setHiddenHere, onClose, onDone } = props;
  return (
        <Sheet
          wide
          title={S.output.previewTitle}
          onClose={onClose}
          footer={
            <>
              {(!confirmed || ready === null) && (
                <p class="hint sheet-why" data-testid="preview-why">
                  {ready === null ? extra().output.whyLoading : extra().output.whyTick}
                </p>
              )}
              <button class="btn secondary" type="button" onClick={onClose}>
                {S.close}
              </button>
              <button
                class="btn primary grow"
                type="button"
                disabled={!confirmed || ready === null}
                onClick={() => ready && onDone(ready)}
              >
                {confirmed ? S.output.previewDone : S.output.previewTick}
              </button>
            </>
          }
        >
          <Notice kind="warn">{S.output.warnBody}</Notice>
          <p class="hint">{S.output.possibleNameNote}</p>
          {prep === 'fail' ? (
            <Notice kind="bad">{S.output.previewLoadFail}</Notice>
          ) : (
            ready === null && (
              <Notice kind="info" role="status">
                {S.output.previewLoading}
              </Notice>
            )
          )}
          <ul class="plain-ul preview-list" data-testid="preview">
            {personal.map((p) => (
              <li key={p.key}>
                <strong>{p.fileName}</strong>
                {(() => {
                  const gone = Object.entries(hiddenHere).filter(([k, v]) => v.who === p.key && !p.commentKeys.includes(k));
                  const teacher = p.input.teacherComment;
                  const extra = ready?.docs[p.key]?.extra ?? [];
                  const self = p.input.student.name;
                  if (p.comments.length === 0 && gone.length === 0 && !teacher && extra.length === 0) return <p class="hint">{S.output.previewEmpty}</p>;
                  return (
                    <ul class="plain-list">
                      {teacher && (
                        <li data-testid="preview-teacher">
                          <span class="hint">{S.output.previewTeacher}</span> <UnmaskedText text={teacher} hits={teacherCommentHits(teacher, people, self)} />
                        </li>
                      )}
                      {extra.length > 0 && (
                        <li data-testid="preview-override">
                          <span class="hint">{S.output.previewOverride}</span>
                          <ul class="plain-list">
                            {extra.map((t, i) => (
                              <li key={i}>
                                <UnmaskedText text={t} hits={teacherCommentHits(t, people, self)} />
                              </li>
                            ))}
                          </ul>
                        </li>
                      )}
                      {p.comments.map((c, i) => (
                        <FlaggedComment
                          key={p.commentKeys[i] ?? i}
                          text={c}
                          itemKey={p.commentKeys[i] ?? ''}
                          hiddenHere={false}
                          onHide={() => setHiddenHere((h) => ({ ...h, [p.commentKeys[i] ?? '']: { who: p.key, text: c } }))}
                        />
                      ))}
                      {gone.map(([k, v]) => (
                        <FlaggedComment key={k} text={v.text} itemKey={k} hiddenHere onHide={() => undefined} />
                      ))}
                    </ul>
                  );
                })()}
              </li>
            ))}
          </ul>
          <label class="check check-inline">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed((e.target as HTMLInputElement).checked)} />
            {S.output.previewConfirm}
          </label>
        </Sheet>
  );
}
