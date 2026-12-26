// 審稿進度的讀寫。
import { type FolderStore, downloadText, saveFile } from '../../storage';
import { type GuardedCodec, guardedRead, guardedWrite } from '../../storage/guarded-file';
import { type Review, commentTextAt, emptyReview, mergeReview, parseReview, reviewFileName, serializeReview, setKeywords, stampReview } from '../review';
import { createDebouncedFile } from '../../storage/debounced-file';
import { extra } from '../../ui/strings-extra';
import { getState, noticeRecovery, recoveryFileName, set } from './core';
import { noteFolderWriteError } from './folder';

/** 這份審稿是從哪個資料夾讀回來的（id → 資料夾）；寫檔時資料夾不同（或還沒讀完）就先讀回合併，不直接覆蓋（#269、#270）。 */
let reviewLoaded: { id: string; store: FolderStore } | null = null;

/** 原檔讀不到時，這次修改改存的復原檔名（#270）。 */
let reviewRecovery: { id: string; file: string } | null = null;

const reviewFile = createDebouncedFile();

/**
 * 設定頁的「關鍵字提醒」（#273）：新建的審稿進度把它併進預設提醒詞。設定存在編輯器資料裡（延遲載入），
 * 由編輯器載入後提供；它晚於審稿建立時，只補進這次才新建、老師還沒動過的審稿。
 */
let settingsKeywords: (kind: string) => readonly string[] = () => [];

/** 目前的審稿是這次新建（資料夾裡沒有檔、老師還沒動過）。 */
let reviewIsNew = false;

function withSettingsKeywords(r: Review, kind: string): Review {
  const add = settingsKeywords(kind).filter((k) => !r.keywords.includes(k));
  return add.length ? setKeywords(r, [...r.keywords, ...add]) : r;
}

export function setSettingsKeywords(fn: (kind: string) => readonly string[]): void {
  settingsKeywords = fn;
  const { review, session } = getState();
  if (reviewIsNew && review && session && review.surveyId === session.surveyId) {
    const next = withSettingsKeywords(review, session.kind);
    if (next !== review) set({ review: next });
  }
}

/**
 * 進統計畫面時讀回這份問卷的審稿進度（資料夾沒有就從空白開始）。
 * 讀取失敗（不是「沒有檔」）時鎖住原檔：之後的修改改存復原檔，老師按「重試讀取」（force）成功才解鎖（#270）。
 * 示範資料不讀也不寫資料夾（#277）。
 */
export async function loadReview(opts: { force?: boolean } = {}): Promise<void> {
  const { session, folder, review } = getState();
  if (!session) return;
  if (!opts.force && review?.surveyId === session.surveyId) return;
  const id = session.surveyId;
  await reviewFile.flush(); // 先寫完排程中的修改再讀，避免讀到舊檔
  let loaded = emptyReview(id);
  let hadFile = false;
  let locked = false;
  let from: FolderStore | null = null;
  if (folder.state === "ready" && !session.demo) {
    const r = await guardedRead(folder.store, reviewFileName(id), reviewCodec(id));
    if (r.kind === "locked") locked = true;
    else {
      if (r.kind === "ok") {
        loaded = r.value;
        hadFile = true;
      }
      from = folder.store;
    }
  }
  // 讀檔期間換了問卷：這份結果不屬於目前的問卷（#281）
  if (getState().session?.surveyId !== id) return;
  if (!hadFile && !locked) loaded = withSettingsKeywords(loaded, session.kind);
  const cur = getState().review;
  const edited = cur?.surveyId === id && (getState().reviewUnsaved || reviewFile.pending());
  if (locked) {
    reviewRecovery = { id, file: recoveryFileName(reviewFileName(id)) };
    set({ review: cur?.surveyId === id ? cur : loaded, reviewLocked: true, toast: extra().store.reviewUnreadable });
    return;
  }
  if (from) reviewLoaded = { id, store: from };
  reviewRecovery = null;
  // 讀檔期間或鎖住期間老師已經改過：與檔案合併，記憶體中的修改為準
  const next = edited && cur ? mergeReview(loaded, cur) : loaded;
  reviewIsNew = !hadFile && !edited;
  // 剛讀進來、老師還沒動過審稿，沒有東西會遺失，所以不亮「尚未儲存」（Issue #90）；改了而存不進資料夾時 writeReview 才會亮。
  set({ review: next, reviewLocked: false, reviewUnsaved: edited ? getState().reviewUnsaved : false });
  if (edited) scheduleReviewWrite();
}

interface ReviewJob {
  review: Review;
  demo: boolean;
  recovery: string | null;
}

async function writeReview(job: ReviewJob): Promise<void> {
  if (job.demo) return;
  const id = job.review.surveyId;
  const isCurrent = () => getState().review?.surveyId === id;
  const folder = getState().folder;
  if (folder.state !== "ready") {
    if (isCurrent()) set({ reviewUnsaved: true });
    return;
  }
  const store = folder.store;
  try {
    // 原檔讀不到時只寫復原檔；讀的不是這個資料夾（或還沒讀完）時先讀回合併，不直接蓋掉
    const res = await guardedWrite(
      { store, file: reviewFileName(id), value: job.review, recovery: job.recovery, known: reviewLoaded?.id === id && reviewLoaded.store === store },
      reviewCodec(id),
    );
    if (res.kind === "recovery") {
      if (isCurrent()) set({ reviewUnsaved: true });
      noticeRecovery(job.recovery!);
      return;
    }
    reviewLoaded = { id, store };
    const file = res.fromFile;
    if (file && isCurrent()) set((st) => ({ review: st.review ? mergeReview(file, st.review) : mergeReview(file, job.review) }));
    if (isCurrent() && !reviewFile.queued()) set({ reviewUnsaved: false });
  } catch (e) {
    const why = await noteFolderWriteError(e);
    if (isCurrent()) set({ reviewUnsaved: true, toast: why ?? extra().store.reviewWriteFail });
    else if (why) set({ toast: why });
  }
}

const reviewCodec = (id: string): GuardedCodec<Review> => ({ serialize: serializeReview, parse: (t) => parseReview(t, id), merge: mergeReview });

function scheduleReviewWrite(): void {
  const { review, session, reviewLocked } = getState();
  if (!review || !session || session.demo) return;
  const job: ReviewJob = {
    review,
    demo: session.demo,
    recovery: reviewLocked && reviewRecovery?.id === review.surveyId ? reviewRecovery.file : null,
  };
  reviewFile.schedule(() => writeReview(job));
}

/** 改審稿並稍後存回資料夾（連續打字時合併成一次寫入）。示範資料只改記憶體（#277）。 */
export function updateReview(fn: (r: Review) => Review): void {
  const { review, session } = getState();
  if (!session) return;
  const base = review?.surveyId === session.surveyId ? review : withSettingsKeywords(emptyReview(session.surveyId), session.kind);
  reviewIsNew = false;
  // 審過的留言記下內容指紋，日後資料列異動時才認得出來（#271）
  set({ review: stampReview(fn(base), (k) => commentTextAt(session, k)) });
  scheduleReviewWrite();
}

export async function downloadReview(): Promise<void> {
  const { review } = getState();
  if (!review) return;
  const name = reviewFileName(review.surveyId);
  const text = serializeReview(review);
  const r = await saveFile(name, text, "application/json", () =>
    downloadText(name, text),
  );
  if (r !== "cancelled") set({ reviewUnsaved: false });
}

/** 換一份問卷或重新開始時歸零。 */
export function resetReview(): void {
  reviewLoaded = null;
  reviewIsNew = false;
  reviewRecovery = null;
}
