import { useRef, useState } from "preact/hooks";
import {
  dismiss,
  go,
  importSettings,
  openSurveyFile,
  reauthorize,
  set,
  useApp,
} from "../../app/store";
import { isTouchDevice, recentSurveys } from "../../storage";
import { strings as S } from "../strings";
import { sourceName } from "../strings-extra";
import { Icon, Notice } from "../parts/parts";
import { LazyFig } from "../parts/LazyDiagram";
import { rich } from "../parts/rich";
import { googleConfigured } from "./google-on";
import { LazyGoogleConnectDialog as GoogleConnectDialog } from "./LazyGoogleConnect";
import { LazyCloudRestoreDialog } from "./LazyCloudRestore";
import { leftBox } from "../drop";
import { loadDemo } from "../demo";

// iOS 的「檔案」選擇器遇到不認得的副檔名會把檔案灰掉：試算表加上 MIME，設定檔在觸控裝置不設限（讀進來再檢查格式）。
const SURVEY_ACCEPT =
  ".xlsx,.csv,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/tab-separated-values";
const CONFIG_ACCEPT = ".sfh,.json,application/json";

export function FolderNotices() {
  const st = useApp();
  const f = st.folder;
  const touch = isTouchDevice();
  return (
    <>
      {f.state === "needsPermission" && (
        <Notice
          kind="warn"
          title={S.folder.reauthTitle(f.name)}
          actions={
            <>
              <button
                class="btn primary small"
                type="button"
                onClick={() => void reauthorize()}
              >
                {S.folder.reauth}
              </button>
              <button
                class="btn secondary small"
                type="button"
                onClick={() => set({ folderDialog: true })}
              >
                {S.folder.repick}
              </button>
            </>
          }
        >
          {S.folder.reauthBody}
        </Notice>
      )}
      {f.state === "unsupported" &&
        !st.prefs.dismissed.includes("unsupported") && (
          <div class="notice-line" role="status" data-testid="unsupported-line">
            <Icon name="info" />
            <span>{touch ? S.folder.touchLine : S.folder.desktopLine}</span>
            <button
              class="btn ghost small"
              type="button"
              aria-label={S.folder.closeLine}
              onClick={() => dismiss("unsupported")}
            >
              {S.close}
            </button>
          </div>
        )}
    </>
  );
}

export function Home() {
  const st = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const cfgRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [googleOpen, setGoogleOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const googleOn = googleConfigured();
  const recent = recentSurveys(st.data);
  const f = st.folder;

  const pick = (file: File | undefined) => {
    if (file) void openSurveyFile(file);
  };

  return (
    <main class="page home" id="main">
      {googleOpen && (
        <GoogleConnectDialog
          onClose={() => setGoogleOpen(false)}
          onExcel={() => {
            setGoogleOpen(false);
            fileRef.current?.click();
          }}
        />
      )}
      {restoreOpen && <LazyCloudRestoreDialog onClose={() => setRestoreOpen(false)} />}
      <FolderNotices />
      <h1>{S.home.title}</h1>
      <p class="lead">{S.home.lead}</p>
      <div class="home-grid">
        <section class="home-start" aria-label={S.home.pickFile}>
          <div
            class={`drop${over ? " over" : ""}`}
            data-testid="drop"
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={(e) => {
              if (leftBox(e.currentTarget as HTMLElement, e.relatedTarget)) setOver(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              pick(e.dataTransfer?.files?.[0]);
            }}
          >
            <Icon name="upload" />
            <strong class="drop-main">{S.home.drop}</strong>
            <span class="drop-or">{S.home.dropOr}</span>
          </div>
          <div class="open-buttons">
            <button
              class="btn primary open-main"
              type="button"
              onClick={() => fileRef.current?.click()}
            >
              {S.home.pickFile}
            </button>
            <button
              class="btn secondary"
              type="button"
              data-testid="home-demo"
              onClick={() => void loadDemo()}
            >
              {S.home.tryDemo}
            </button>
          </div>
          <p class="hint open-why">
            <span>{S.home.before}</span>
            <button class="btn ghost small" type="button" onClick={() => cfgRef.current?.click()}>
              {S.home.openConfig}
            </button>
            {googleOn && (
              <button class="btn ghost small" type="button" data-testid="home-cloud-restore" onClick={() => setRestoreOpen(true)}>
                {S.cloud.restore.entry}
              </button>
            )}
            {googleOn ? (
              <button class="btn ghost small" type="button" onClick={() => setGoogleOpen(true)}>
                {S.home.openSheet}
              </button>
            ) : (
              <span>{S.home.openSheetWhy}</span>
            )}
          </p>
          <input
            ref={fileRef}
            type="file"
            hidden
            accept={SURVEY_ACCEPT}
            data-testid="file-input"
            onChange={(e) => {
              pick(e.currentTarget.files?.[0]);
              e.currentTarget.value = "";
            }}
          />
          <input
            ref={cfgRef}
            type="file"
            hidden
            accept={isTouchDevice() ? undefined : CONFIG_ACCEPT}
            data-testid="config-input"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              if (file) void importSettings(file);
              e.currentTarget.value = "";
            }}
          />
          <ol class="home-steps">
            {S.home.steps.map(([t, d], i) => (
              <li key={t} class="card">
                <span class="tag accent" aria-hidden="true">{i + 1}</span>
                <strong>{t}</strong>
                <span class="hint">{d}</span>
              </li>
            ))}
          </ol>
          <nav class="home-help" aria-label={S.home2.help}>
            <h2 class="home-help-h">{S.home2.help}</h2>
            <button
              class="btn ghost small"
              type="button"
              onClick={() => go("templates")}
            >
              {S.home2.templates}
            </button>
            <button
              class="btn ghost small"
              type="button"
              onClick={() => go("guide")}
            >
              {S.home2.guide}
            </button>
            <details class="howto">
              <summary>{S.load.howExport}</summary>
              <LazyFig id="m2a" />
              <p>{rich(S.load.howExportBody)}</p>
              <button class="btn ghost small" type="button" onClick={() => go("guide")}>
                {S.load.howExportFull}
              </button>
            </details>
          </nav>
        </section>

        <div class="home-side">
        <section class="home-outputs" aria-labelledby="outputs-h">
          <h2 id="outputs-h">{S.home.outputs}</h2>
          <ul>
            {S.home.outputNames.map((n, i) => (
              <li key={n}>
                <span class={`mini mini-${i}`} aria-hidden="true">
                  <i class="mini-title" />
                  <i class="mini-stats" />
                  <i class="mini-rows" />
                </span>
                <span class="hint">{n}</span>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="recent-h">
          <h2 id="recent-h">{S.home.recent}</h2>
          {recent.length > 0 ? (
            <>
              <p class="hint">{S.home.recentLead}</p>
              <ul class="cards">
                {recent.map((r) => {
                  const more = st.pendingRecent === r.id;
                  return (
                    <li key={r.id}>
                      <button
                        class="card-btn"
                        type="button"
                        aria-label={`${r.name}${S.inputSep}${S.home.kindNames[r.kind]}`}
                        onClick={() => {
                          set({ pendingRecent: r.id });
                          fileRef.current?.click();
                        }}
                      >
                        <strong>{r.name}</strong>
                        <span class="meta">
                          {S.home.kindNames[r.kind]} · {sourceName(r.sourceLabel)}
                        </span>
                        <span class="meta">
                          {S.home.lastUsed(
                            r.lastUsed
                              .slice(5)
                              .replace("-", "/")
                              .replace(/^0/, ""),
                          )}
                          <span class="tag">{S.home.autoFill}</span>
                        </span>
                        {more && <span class="hint">{S.home.recentPick}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <p class="empty">
              {f.state === "needsPermission"
                ? S.home.recentNeedAuth
                : f.state === "ready"
                  ? S.home.recentEmpty
                  : S.home.recentNeedFolder}
            </p>
          )}
        </section>
        </div>
      </div>

      <footer class="folder-bar">
        <span class="folder-line">
          <Icon name="folder" />
          <span>{S.folder.label}</span>
          <strong data-testid="folder-name">
            {f.state === "ready"
              ? f.store.name
              : f.state === "needsPermission"
                ? f.name
                : S.folder.none}
          </strong>
          {f.state === "ready" && (
            <span class="tag ok">{S.folder.connected}</span>
          )}
          {f.state === "unsupported" && (
            <span class="tag">{S.folder.unsupportedShort}</span>
          )}
          {(f.state === "none" || f.state === "ready") && (
            <button
              class="btn ghost small"
              type="button"
              onClick={() => set({ folderDialog: true })}
            >
              {f.state === "ready" ? S.folder.repick : S.folder.choose}
            </button>
          )}
        </span>
        <span class="privacy-line">{S.privacy.join("")}</span>
        <a
          class="privacy-link"
          href={`${import.meta.env.BASE_URL}privacy.html`}
          target="_blank"
          rel="noopener"
        >
          {S.privacyPolicy}
        </a>
      </footer>
    </main>
  );
}
