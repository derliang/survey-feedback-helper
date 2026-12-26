// 目前開著的問卷：開檔、認得舊設定、統計選項、重新開始。
import { type AppState, type Session, type SheetPool, getState, go, set, setSession, today } from './core';
import { type FileLike, LoadError, type SheetCandidate, recommendedSheet, sheetsFromFile, surveyNameFromFile } from '../load';
import { type PhraseCategory, type SavedSurvey, emptyFolderData, upsertRoster, upsertSurvey } from '../../storage';
import { QUICK_TEMPLATES, TEMPLATE_ID_PREFIX, templateAsSurvey } from '../quick-templates';
import { type RosterRow, isMixedClasses, rosterFromRows } from '../roster-input';
import { type StatsCarry, restoreStats, toSavedStats } from '../stats-memory';
import { type StatsOpts, defaultStatsOpts } from '../stats-opts';
import { type Table, recognizeConfig } from '../../core';
import { analyzeColumns, applySavedMapping, detectScale, detectScaleLabels, inferKind, toSavedLabels, toSavedMapping } from '../columns';
import { createDebouncedFile, flushAllDebounced } from '../../storage/debounced-file';
import { emptyCourseState } from '../course-app';
import { enTemplates, loadEnTemplates } from '../en-templates';
import { extra } from '../../ui/strings-extra';
import { persist } from './folder';
import { resetCourse } from './course-store';
import { resetReview } from './review-store';

function newId(): string {
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** 開啟問卷檔。找得到相似的已存設定就先問老師「是不是之前的」。 */
export async function openSurveyFile(file: FileLike): Promise<void> {
  let loaded;
  try {
    [loaded] = await Promise.all([sheetsFromFile(file), loadEnTemplates()]);
  } catch (e) {
    set({ error: e instanceof LoadError ? e.reason : "unreadable" });
    return;
  }
  offerSheets(file.name, loaded.sheets, loaded.skipped, undefined);
}

/** Google 試算表直讀來的表格：與開 Excel 檔同一條路（辨識已存設定、進對應欄位）。多個分頁有資料時沿用「選擇工作表」頁。 */
export function openSurveyTable(
  table: Table,
  name: string,
  pool?: { sheets: SheetCandidate[]; skipped: string[] },
): void {
  const label = "Google 試算表";
  if (pool && pool.sheets.length >= 2) return offerSheets(name, pool.sheets, pool.skipped, label);
  startSession(table, name, { sourceLabel: label });
}

/** 只有一張有資料就直接開始；2 張以上先讓老師選（預選資料列最多的那張）。 */
function offerSheets(
  fileName: string,
  sheets: SheetCandidate[],
  skipped: string[],
  sourceLabel: string | undefined,
): void {
  const first = sheets[0];
  if (!first) return;
  if (sheets.length === 1) {
    startSession(first.table, fileName, sourceLabel ? { sourceLabel } : {});
    return;
  }
  const best = recommendedSheet(sheets);
  set({
    sheetPick: {
      mode: "open",
      fileName,
      sourceLabel: sourceLabel ?? "Excel 檔",
      pool: { sheets, skipped, index: best },
      selected: best,
    },
    error: null,
  });
}

export function pickSheet(index: number): void {
  set((s) => (s.sheetPick ? { sheetPick: { ...s.sheetPick, selected: index } } : {}));
}

export function cancelSheetPick(): void {
  set({ sheetPick: null });
}

/** 準備資料頁的「更換工作表」：回到選擇頁，預選目前這張。 */
export function requestSheetChange(): void {
  const s = getState().session;
  if (!s?.sheetPool) return;
  set({
    sheetPick: {
      mode: "change",
      fileName: s.fileName,
      sourceLabel: s.sourceLabel,
      pool: s.sheetPool,
      selected: s.sheetPool.index,
    },
  });
}

/** 「用這張工作表」／「更換」：開始（或重新開始）這份問卷的準備流程。 */
export function confirmSheet(): void {
  const pick = getState().sheetPick;
  if (!pick) return;
  const chosen = pick.pool.sheets[pick.selected];
  if (!chosen) return;
  const pool: SheetPool = { ...pick.pool, index: pick.selected };
  if (pick.mode === "change") {
    const old = getState().session;
    // 同一張就不動；換了才重新判斷欄位（學生名單、問卷名稱與編號保留）
    if (old && old.sheetPool?.index === pick.selected) return set({ sheetPick: null });
    startSession(chosen.table, pick.fileName, {
      sourceLabel: pick.sourceLabel,
      pool,
      keep: old ?? undefined,
    });
    return;
  }
  startSession(chosen.table, pick.fileName, { sourceLabel: pick.sourceLabel, pool });
}

/** 示範資料（教學頁 R-001）：不比對、不存進資料夾、不進「最近的問卷」，重新開始即清除。 */
export function openDemoTable(table: Table, rosterRows: RosterRow[]): void {
  startSession(table, "示範資料.xlsx", { demo: true, rosterRows });
}

function startSession(
  table: Table,
  fileName: string,
  opts: {
    demo?: boolean;
    rosterRows?: RosterRow[];
    sourceLabel?: string;
    pool?: SheetPool;
    /** 更換工作表時帶著走的舊工作階段：名稱、編號與學生名單保留，其餘重來。 */
    keep?: Session;
  },
): void {
  const file = { name: fileName };
  const { data, pendingRecent } = opts.demo
    ? { data: emptyFolderData(), pendingRecent: null }
    : getState();
  let hit = recognizeConfig(
    table.headers,
    data.surveys.map((s) => ({
      id: s.id,
      name: s.name,
      headers: s.headers,
      mapping: s.mapping,
    })),
  );
  if (!hit && pendingRecent) {
    const want = data.surveys.find((s) => s.id === pendingRecent);
    if (want)
      hit = recognizeConfig(
        table.headers,
        [
          {
            id: want.id,
            name: want.name,
            headers: want.headers,
            mapping: want.mapping,
          },
        ],
        0.5,
      );
  }
  let saved = hit
    ? data.surveys.find((s) => s.id === hit?.config.id)
    : undefined;
  if (!hit) {
    // 沒有之前存過的：看看是不是用快速範本的題目建的表單（標題相符就自動帶入）
    const tpls = [...QUICK_TEMPLATES.map(templateAsSurvey), ...enTemplates()];
    hit = recognizeConfig(
      table.headers,
      tpls.map((t) => ({
        id: t.id,
        name: t.name,
        headers: t.headers,
        mapping: t.mapping,
      })),
    );
    const tplHit = hit;
    saved = tplHit ? tpls.find((t) => t.id === tplHit.config.id) : undefined;
  }
  const keep = opts.keep;
  const cols = analyzeColumns(table);
  const { kind, reason } = inferKind(cols);
  const session: Session = {
    fileName: file.name,
    sourceLabel: opts.sourceLabel ?? (/\.(csv|tsv|txt)$/i.test(file.name) ? "CSV／TSV 檔" : "Excel 檔"),
    name: keep?.name ?? surveyNameFromFile(file.name),
    table,
    cols,
    kind,
    kindReason: reason,
    kindConfirmed: false,
    scale: detectScale(table, cols),
    scaleConfirmed: false,
    scaleLabels: detectScaleLabels(table, cols),
    themes: [],
    mappingConfirmed: false,
    sheetPool: opts.pool && opts.pool.sheets.length >= 2 ? opts.pool : null,
    recognition:
      saved && hit ? { survey: saved, similarity: hit.similarity } : null,
    surveyId: keep?.surveyId ?? newId(),
    previousRows: null,
    rosterRows: keep ? keep.rosterRows : (opts.rosterRows ?? null),
    rosterMixed: keep?.rosterMixed ?? false,
    rosterSkipped: keep?.rosterSkipped ?? false,
    rosterName: keep ? keep.rosterName : opts.demo ? "示範名單" : "",
    demo: opts.demo === true,
    resolutions: {},
    excluded: [],
    titleMerges: {},
    checkHandled: [],
    course: emptyCourseState(),
  };
  set({ ...sessionReset(), session, route: "prepare", sub: null });
}

/**
 * 換問卷（含更換工作表）或重新開始時歸零的欄位（#280）。先把排程中的審稿、選課寫入送出（#279）：
 * 寫入工作已帶著當下的內容與鎖定狀態，歸零之後才完成也不會寫錯檔。
 */
function sessionReset(): Partial<AppState> {
  resetReview();
  resetCourse();
  void flushAllDebounced();
  return {
    sheetPick: null,
    error: null,
    pendingRecent: null,
    stats: defaultStatsOpts(),
    statsCarry: null,
    review: null,
    reviewUnsaved: false,
    reviewLocked: false,
    statSel: null,
    courseUnsaved: false,
    courseLocked: false,
  };
}

/** 「是之前的問卷」：帶入已存的對應，跳過欄位對應精靈。 */
export function acceptRecognition(): void {
  const s = getState().session;
  if (!s?.recognition) return;
  // 剛改完就重開同一份：辨識時拿到的可能還是上一次寫入前的內容，以目前的設定為準
  const hit = s.recognition.survey;
  const saved = getState().data.surveys.find((x) => x.id === hit.id) ?? hit;
  const cols = applySavedMapping(s.table, saved.mapping, saved.labels);
  const roster = saved.rosterId
    ? getState().data.rosters.find((r) => r.id === saved.rosterId)
    : undefined;
  // 快速範本不是老師存過的問卷（#282）：只帶入對應、量表與題型；名稱保留檔名、不算「比上次多幾筆」，每份各用自己的編號
  const isTpl = saved.id.startsWith(TEMPLATE_ID_PREFIX);
  setSession({
    recognition: null,
    recognitionDeferred: false,
    surveyId: isTpl ? newId() : saved.id,
    name: isTpl ? s.name : saved.name,
    kind: saved.kind,
    kindConfirmed: true,
    kindReason: extra().store.kindReasonSaved,
    cols,
    scale: saved.scale,
    scaleConfirmed: true,
    scaleLabels: saved.scaleLabels ?? null,
    themes: saved.themes ?? [],
    mappingConfirmed: true,
    previousRows: isTpl ? null : saved.rowCount,
    rosterRows: roster
      ? roster.students.map((st) => ({
          class: st.class,
          seat: String(st.seat),
          name: st.name,
        }))
      : null,
    rosterMixed: roster ? isMixedClasses(roster.students) : false,
    rosterName: roster?.name ?? "",
  });
  if (saved.stats && !isTpl) {
    const { stats, carry } = restoreStats(saved.stats, s.table);
    set({ stats, statsCarry: carry });
  }
  void saveSurvey();
}

export function rejectRecognition(): void {
  setSession({ recognition: null, recognitionDeferred: false });
}

/** 先關掉「是不是之前的問卷」面板，不回答（#333）：之後還能在頁頭按「套用」。 */
export function deferRecognition(): void {
  setSession({ recognitionDeferred: true });
}

/** 把目前的對應與統計設定存進設定（資料夾或待下載）。不含作答資料（例外見 SavedStats）。 */
export async function saveSurvey(): Promise<void> {
  const { session, stats, statsCarry } = getState();
  if (session) await writeSurvey(session, stats, statsCarry);
}

async function writeSurvey(s: Session, stats: StatsOpts, carry: StatsCarry | null): Promise<void> {
  if (s.demo) return;
  const { data } = getState();
  // 老師還沒改過就原樣寫回：開錯檔案、有些設定套不上時，上次存的不會因此不見
  const savedStats = carry && !carry.touched ? carry.saved : toSavedStats(s.kind, s.table, s.excluded, stats, today());
  const survey: SavedSurvey = {
    id: s.surveyId,
    name: s.name,
    kind: s.kind,
    sourceLabel: s.sourceLabel,
    headers: s.table.headers,
    mapping: toSavedMapping(s.cols),
    labels: toSavedLabels(s.cols),
    scale: s.scale,
    ...(s.scaleLabels ? { scaleLabels: s.scaleLabels } : {}),
    ...(s.themes && s.themes.length > 0 ? { themes: s.themes } : {}),
    lastUsed: today(),
    rowCount: s.table.rows.length,
    rosterId: s.rosterRows ? `r-${s.surveyId}` : null,
    ...(savedStats ? { stats: savedStats } : {}),
  };
  let next = upsertSurvey(data, survey);
  if (s.rosterRows) {
    const { students } = rosterFromRows(s.rosterRows);
    next = upsertRoster(next, {
      id: `r-${s.surveyId}`,
      name: s.rosterName || `${s.name} 名單`,
      students,
    });
  }
  await persist(next);
}

export function requestRestart(): void {
  if (getState().session) set({ confirmRestart: true });
  else go("home");
}

export function restart(): void {
  set({ ...sessionReset(), confirmRestart: false, session: null, route: "home", sub: null });
}

/** 存常用評語庫（跟著設定檔：有資料夾就寫進去，沒有就等老師下載）。 */
export function savePhrases(phrases: PhraseCategory[]): Promise<void> {
  return persist({ ...getState().data, phrases });
}

/* ───────── 統計選項與審稿 ───────── */

const statsFile = createDebouncedFile();

/** 改統計選項，並稍後跟問卷設定一起存（連續調整時合併成一次）。示範資料只改記憶體。 */
export function setStats(patch: Partial<StatsOpts>): void {
  set((s) => ({ stats: { ...s.stats, ...patch }, statsCarry: s.statsCarry && { ...s.statsCarry, touched: true } }));
  scheduleStatsWrite();
}

function scheduleStatsWrite(): void {
  const { session, stats, statsCarry } = getState();
  if (!session || session.demo) return;
  statsFile.schedule(() => {
    // 還是同一份問卷就用最新狀態；已經換問卷的話，寫排程當下的內容
    const now = getState();
    return now.session?.surveyId === session.surveyId ? writeSurvey(now.session, now.stats, now.statsCarry) : writeSurvey(session, stats, statsCarry);
  });
}

/** 「改回預設值」：只改統計選項，不動欄位對應與名單。抽籤編號沒有預設值，換掉會讓已公布的抽籤結果變動，所以留著。 */
export function resetStats(): void {
  set((s) => ({ stats: { ...defaultStatsOpts(), seed: s.stats.seed }, statsCarry: null }));
  scheduleStatsWrite();
}

/** 沿用的票選設定重算票數核對過了（stats-check.ts）；不算老師改過，不觸發存檔。 */
export function settleStatsCarry(next: { stats: StatsOpts; carry: StatsCarry }): void {
  set({ stats: next.stats, statsCarry: next.carry });
}
