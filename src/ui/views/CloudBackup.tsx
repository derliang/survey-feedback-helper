import { useState } from "preact/hooks";
import { hasCloudToken } from "../../app/cloud";
import { answerCloudGuard, backupToDrive, disconnectGoogle, set, setCloudBackup, useApp } from "../../app/store";
import { googleConfigured } from "./google-on";
import { LazyGoogleConnectDialog as GoogleConnectDialog } from "./LazyGoogleConnect";
import { LazyCloudRestoreDialog } from "./LazyCloudRestore";
import { whenLong } from "./cloud-when";
import { CloudExplain, CloudSwitch, saveMessage } from "./CloudParts";
import { SETTINGS_FILE, isEmptyFolderData } from "../../storage/folder-data";
import { strings as S } from "../strings";
import { Icon, Notice, Sheet } from "../parts/parts";

function whenFull(ts: number): string {
  return new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
    .format(new Date(ts))
    .replace(/\//g, "-");
}

function when(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** 「名稱：說明」切成兩段（含冒號的名稱留在前段）。 */
function splitHead(t: string): [string, string] {
  const i = t.search(/[\uFF1A:]/);
  return i < 0 ? [t, ""] : [t.slice(0, i + 1), t.slice(i + 1)];
}

/** 設定頁「雲端備份（選用）」：關／開且運作中／開但這次還沒登入／暫停 */
export function CloudCard() {
  const st = useApp();
  const [ask, setAsk] = useState<"on" | "off" | "login" | "where" | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [alsoDisconnect, setAlsoDisconnect] = useState(false);
  /** 未登入就打開開關：先登入，成功後才跳確認卡（DESIGN 5.28 Y1b）。 */
  const [loginFirst, setLoginFirst] = useState(false);
  if (!googleConfigured()) return null;
  const on = st.prefs.cloudBackup;
  const signed = hasCloudToken();
  return (
    <section class="card" data-testid="cloud-card">
      <h2>{S.cloud.title}</h2>
      <CloudSwitch
        on={on}
        onChange={(v) => {
          setAlsoDisconnect(false);
          setLoginFirst(v && !signed);
          setAsk(v ? (signed ? "on" : "login") : "off");
        }}
      />
      {!on && <p class="hint">{S.cloud.offStatus}</p>}
      {on && st.cloud.paused && (
        <Notice kind="warn" title={S.cloud.paused}>
          <p>{saveMessage(st.cloud.paused, st.folder.state === "ready")}</p>
          <p data-testid="cloud-last-ok">
            <strong>{st.cloud.lastSaved ? S.cloud.lastOk(whenFull(st.cloud.lastSaved)) : S.cloud.lastOkNone}</strong>
          </p>
        </Notice>
      )}
      {on && st.cloudGuard && (
        <Notice
          kind="warn"
          title={S.cloud.guardHeldTitle}
          actions={
            <button class="btn secondary small" type="button" data-testid="cloud-guard-handle" onClick={() => void backupToDrive(true)}>
              {S.cloud.guardHandle}
            </button>
          }
        >
          {st.cloudGuard.data ? S.cloud.guardHeld : S.cloud.guardBad}
        </Notice>
      )}
      {on && !signed && !st.cloud.paused && (
        <Notice kind="warn">
          <p>{S.cloud.needLogin}</p>
          {disconnected && <p data-testid="cloud-disconnected">{S.cloud.disconnected}</p>}
        </Notice>
      )}
      {on && signed && !st.cloud.paused && !st.cloudGuard && (
        <p class="hint">
          <strong>{S.cloud.running}</strong> {S.cloud.onStatus}{" "}
          {st.cloud.lastSaved
            ? S.cloud.lastSaved(when(st.cloud.lastSaved))
            : S.cloud.neverSaved}{" "}
          {S.cloud.where(SETTINGS_FILE)}
        </p>
      )}
      {on && (
        <div class="btn-row">
          {(!signed || st.cloud.paused) && (
            <button class="btn primary" type="button" onClick={() => setAsk("login")}>
              {st.cloud.paused ? S.cloud.relogin : S.cloud.login}
            </button>
          )}
          {signed && (
            <button class="btn secondary" type="button" onClick={() => void backupToDrive(true)}>
              {S.cloud.syncNow}
            </button>
          )}
          {signed && !st.cloud.paused && (
            <button
              class="btn secondary"
              type="button"
              data-testid="cloud-disconnect"
              onClick={() => {
                disconnectGoogle();
                setDisconnected(true);
              }}
            >
              {S.cloud.disconnect}
            </button>
          )}
        </div>
      )}
      <p class="hint">{S.cloud.order}</p>
      <button class="btn ghost" type="button" data-testid="cloud-where" onClick={() => setAsk("where")}>
        {S.cloud.whereTitle}
      </button>
      {ask === "on" && (
        <Sheet
          confirm
          title={S.cloud.confirmTitle}
          onClose={() => setAsk(null)}
          footer={
            <>
              <button class="btn secondary grow" type="button" onClick={() => setAsk(null)}>
                {S.cloud.confirmNo}
              </button>
              <button
                class="btn primary grow"
                type="button"
                data-testid="cloud-confirm-on"
                onClick={() => {
                  setAsk(null);
                  setCloudBackup(true);
                }}
              >
                {S.cloud.confirmOk}
              </button>
            </>
          }
        >
          <p>{S.cloud.confirmLead}</p>
          <CloudExplain boxed title={S.cloud.confirmBoxTitle} />
        </Sheet>
      )}
      {ask === "off" && (
        <Sheet
          confirm
          title={S.cloud.offTitle}
          onClose={() => setAsk(null)}
          footer={
            <>
              <button class="btn secondary grow" type="button" onClick={() => setAsk(null)}>
                {S.cloud.offKeep}
              </button>
              <button
                class="btn primary grow"
                type="button"
                data-testid="cloud-confirm-off"
                onClick={() => {
                  setAsk(null);
                  setCloudBackup(false, alsoDisconnect);
                }}
              >
                {S.cloud.offOk}
              </button>
            </>
          }
        >
          <p>{S.cloud.offLead}</p>
          <ul class="plain-list">
            <li>{S.cloud.offBody1}</li>
            <li>{S.cloud.offBody2}</li>
            <li>{S.cloud.offBody3}</li>
          </ul>
          <label class="g-check">
            <input
              type="checkbox"
              checked={alsoDisconnect}
              onChange={(e) => setAlsoDisconnect((e.currentTarget as HTMLInputElement).checked)}
            />
            <span>{S.cloud.offAlso}</span>
          </label>
        </Sheet>
      )}
      {ask === "login" && (
        <GoogleConnectDialog
          loginOnly
          onClose={() => setAsk(null)}
          onExcel={() => setAsk(null)}
          onSignedIn={() => {
            setDisconnected(false);
            if (loginFirst) setAsk("on");
          }}
        />
      )}
      {ask === "where" && (
        <Sheet
          wide
          title={S.cloud.whereTitle}
          onClose={() => setAsk(null)}
          footer={
            <button class="btn primary grow" type="button" onClick={() => setAsk(null)}>
              {S.cloud.gotIt}
            </button>
          }
        >
          <ol class="where-order">
            {S.cloud.whereList.map((t) => {
              const [head, body] = splitHead(t);
              return (
                <li key={t}>
                  <strong>{head}</strong>
                  {body}
                </li>
              );
            })}
          </ol>
          <h3>{S.cloud.whereCases}</h3>
          <ul class="where-cases">
            {S.cloud.whereCaseList.map((t) => {
              const [head, body] = splitHead(t);
              return (
                <li key={t}>
                  <strong>{head.replace(/[\uFF1A:]\s*$/, "")}</strong>
                  <span class="hint">{body.trim()}</span>
                </li>
              );
            })}
          </ul>
          <Notice kind="info">{S.cloud.whereRestore}</Notice>
          <Notice kind="warn">{S.cloud.whereOverwrite}</Notice>
        </Sheet>
      )}
    </section>
  );
}

/** 設定頁「從 Google 雲端硬碟讀回」卡（DESIGN 5.51）。 */
export function CloudRestoreCard() {
  const [open, setOpen] = useState(false);
  if (!googleConfigured()) return null;
  return (
    <section class="card" data-testid="cloud-restore-card">
      <h2>{S.cloud.restore.title}</h2>
      <p>{S.cloud.restore.cardLead}</p>
      <div class="btn-row">
        <button class="btn secondary" type="button" data-testid="cloud-restore-open" onClick={() => setOpen(true)}>
          {S.cloud.restore.entry}
        </button>
      </div>
      <p class="hint">{S.cloud.restore.twoKinds}</p>
      {open && <LazyCloudRestoreDialog onClose={() => setOpen(false)} />}
    </section>
  );
}

/** 開始備份前的覆蓋詢問（DESIGN 5.49）：關閉、Esc 等同「先不要備份」。 */
export function CloudGuardDialog() {
  const st = useApp();
  const g = st.cloudGuard;
  if (!g?.open) return null;
  const answer = (c: "merge" | "overwrite" | "later") => () => void answerCloudGuard(c);
  const title = g.data ? S.cloud.guardTitle : S.cloud.guardBadTitle;
  const overwrite = !isEmptyFolderData(st.data) && (
    <button class="btn secondary" type="button" data-testid="cloud-guard-overwrite" onClick={answer("overwrite")}>
      {S.cloud.guardOverwrite}
    </button>
  );
  const [before, strong, after] = S.cloud.guardWarn;
  return (
    <Sheet confirm title={title} onClose={answer("later")}>
      {g.data ? (
        <p>
          {S.cloud.guardLead(whenLong(g.modified), g.data.surveys.length)}
          {before}
          <strong>{strong}</strong>
          {after}
        </p>
      ) : (
        <p>{S.cloud.guardBad}</p>
      )}
      <div class="stack cloud-guard">
        {g.data ? (
          <>
            <button class="btn primary" type="button" data-testid="cloud-guard-merge" onClick={answer("merge")}>
              {S.cloud.guardMerge}
            </button>
            {overwrite}
            <button class="btn ghost" type="button" data-testid="cloud-guard-later" onClick={answer("later")}>
              {S.cloud.guardLater}
            </button>
          </>
        ) : (
          <>
            <button class="btn primary" type="button" data-testid="cloud-guard-later" onClick={answer("later")}>
              {S.cloud.guardLater}
            </button>
            {overwrite}
          </>
        )}
      </div>
    </Sheet>
  );
}

/** 失敗提示：圖示、role=alert、不自動消失、可有動作鈕與關閉鈕。 */
export function CloudAlert() {
  const st = useApp();
  const [login, setLogin] = useState(false);
  const kind = st.cloudAlert;
  if (!kind) return null;
  const hasFolder = st.folder.state === "ready";
  const message = saveMessage(kind, hasFolder);
  const action =
    kind === "network"
      ? { label: S.cloud.retry, run: () => void backupToDrive(true) }
      : kind === "auth"
        ? { label: S.cloud.relogin, run: () => setLogin(true) }
        : null;
  return (
    <>
      <div class="toast toast-bad" role="alert" data-testid="cloud-alert">
        <Icon name="warn" />
        <span>{message}</span>
        {action && (
          <button class="btn secondary" type="button" onClick={action.run}>
            {action.label}
          </button>
        )}
        <button
          class="toast-x"
          type="button"
          aria-label={S.cloud.close}
          onClick={() => set({ cloudAlert: null })}
        >
          ✕
        </button>
      </div>
      {login && (
        <GoogleConnectDialog
          loginOnly
          onClose={() => setLogin(false)}
          onExcel={() => setLogin(false)}
        />
      )}
    </>
  );
}
