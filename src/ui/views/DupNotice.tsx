// 重複填答還沒處理時的提醒（#397）：只提醒，不替老師排除、不改票數。
import { pendingChecks, checkReport } from '../../app/progress';
import { go, type Session } from '../../app/store';
import { extra } from '../strings-extra';
import { Notice } from '../parts/parts';

/** 票選的同人多票由防弊檢查處理（有自己的閘門與規則），這裡不重複提醒。 */
export function DupNotice({ s }: { s: Session }) {
  if (s.kind === 'vote' || !pendingChecks(s).includes('duplicates')) return null;
  return (
    <Notice
      kind="warn"
      actions={
        <button class="btn secondary small" type="button" onClick={() => go('prepare', 'check')}>
          {extra().check.dupGo}
        </button>
      }
    >
      {extra().check.dupPending(checkReport(s).duplicates.length)}
    </Notice>
  );
}
