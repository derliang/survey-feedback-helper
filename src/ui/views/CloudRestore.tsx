// 從 Google 雲端硬碟讀回設定（DESIGN.md 5.51）：只在老師按按鈕時讀；先給看內容，確認後才合併。
import { useRef, useState } from 'preact/hooks';
import { hasCloudToken } from '../../app/cloud';
import { disconnectGoogle, findCloudBackup, restoreFromCloud, useAppSelector, importSettings, type CloudLookup } from '../../app/store';
import { isTouchDevice } from '../../storage';
import { isEmptyFolderData } from '../../storage/folder-data';
import { strings as S } from '../strings';
import { Notice, Sheet } from '../parts/parts';
import { LazyGoogleConnectDialog as GoogleConnectDialog } from './LazyGoogleConnect';
import { whenLong } from './cloud-when';

type Step = { s: 'intro' } | { s: 'login'; select?: boolean } | { s: 'finding' } | Exclude<CloudLookup, { status: 'login' }>;

export function CloudRestoreDialog({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<Step>({ s: 'intro' });
  const local = useAppSelector((a) => a.data);
  const fileRef = useRef<HTMLInputElement>(null);
  /** 每找一次加 1；取消或重找後，舊的結果不再套用。 */
  const run = useRef(0);
  const R = S.cloud.restore;

  const find = async () => {
    const mine = ++run.current;
    setStep({ s: 'finding' });
    const r = await findCloudBackup();
    if (mine !== run.current) return;
    setStep(r.status === 'login' ? { s: 'login' } : r);
  };
  const cancel = () => {
    run.current++;
    onClose();
  };

  if ('s' in step && step.s === 'login') {
    // 登入成功時對話框會先呼叫 onClose：有權杖就接著找檔，沒有就是老師取消了
    return <GoogleConnectDialog loginOnly noBackup selectAccount={step.select} onClose={() => (hasCloudToken() ? void find() : cancel())} onExcel={cancel} />;
  }

  const useFile = (
    <button class="btn secondary" type="button" data-testid="cloud-restore-file" onClick={() => fileRef.current?.click()}>
      {R.useFile}
    </button>
  );
  const close = (
    <button class="btn secondary" type="button" onClick={cancel}>
      {S.google.cancel}
    </button>
  );
  let title: string = R.title;
  let body;
  let footer;
  if ('s' in step && step.s === 'intro') {
    body = (
      <>
        <p>{R.intro}</p>
        <p class="hint">{R.introNote}</p>
      </>
    );
    footer = (
      <>
        {close}
        <button class="btn primary grow" type="button" data-testid="cloud-restore-go" onClick={() => (hasCloudToken() ? void find() : setStep({ s: 'login' }))}>
          {S.google.go}
        </button>
      </>
    );
  } else if ('s' in step) {
    title = R.finding;
    body = <p role="status">{R.findingNote}</p>;
    footer = close;
  } else if (step.status === 'ok') {
    const d = step.data;
    title = R.found;
    const rows: [string, string][] = [
      [R.surveys, R.surveysN(d.surveys.length)],
      [R.rosters, R.rostersN(d.rosters.length, d.rosters.reduce((n, r) => n + r.students.length, 0))],
      [R.phrases, R.phrasesN((d.phrases ?? []).reduce((n, c) => n + c.phrases.length, 0))],
    ];
    body = (
      <>
        <p>{R.fileInfo(whenLong(step.modified))}</p>
        <dl class="kv" data-testid="cloud-restore-summary">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {!isEmptyFolderData(local) && (
          <Notice kind="info" title={R.hasLocal(local.surveys.length, local.rosters.length)}>
            <p>{R.mergeRule}</p>
          </Notice>
        )}
        <p class="hint">{R.notIncluded}</p>
      </>
    );
    footer = (
      <>
        {close}
        <button
          class="btn primary grow"
          type="button"
          data-testid="cloud-restore-apply"
          onClick={() => {
            onClose();
            void restoreFromCloud(d);
          }}
        >
          {R.apply}
        </button>
      </>
    );
  } else if (step.status === 'none') {
    body = <Notice kind="warn" title={R.noneTitle}>{R.none}</Notice>;
    footer = (
      <>
        {close}
        <button
          class="btn secondary"
          type="button"
          data-testid="cloud-restore-switch"
          onClick={() => {
            disconnectGoogle();
            setStep({ s: 'login', select: true });
          }}
        >
          {R.switchAccount}
        </button>
        {useFile}
      </>
    );
  } else if (step.status === 'net') {
    body = <Notice kind="bad" title={R.netTitle}>{R.net}</Notice>;
    footer = (
      <>
        {close}
        <button class="btn primary grow" type="button" data-testid="cloud-restore-retry" onClick={() => void find()}>
          {R.retry}
        </button>
      </>
    );
  } else {
    body = <Notice kind="bad" title={R.badTitle}>{R.bad}</Notice>;
    footer = (
      <>
        {close}
        {useFile}
      </>
    );
  }

  return (
    <Sheet confirm title={title} onClose={cancel} footer={footer}>
      <div data-testid="cloud-restore">{body}</div>
      <input
        ref={fileRef}
        type="file"
        hidden
        data-testid="cloud-restore-input"
        accept={isTouchDevice() ? undefined : '.sfh,.json,application/json'}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          if (!file) return;
          onClose();
          void importSettings(file);
        }}
      />
    </Sheet>
  );
}
