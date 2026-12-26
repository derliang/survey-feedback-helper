// 選課分組志願的讀寫。
import { type CourseState, courseFileName, mergeCourse, parseCourse, reconcileCourse, serializeCourse, stampCourse } from '../course-app';
import type { FolderStore } from '../../storage';
import { type GuardedCodec, guardedRead, guardedWrite } from '../../storage/guarded-file';
import { createDebouncedFile } from '../../storage/debounced-file';
import { extra } from '../../ui/strings-extra';
import { getState, noticeRecovery, recoveryFileName, set, setSession } from './core';
import { noteFolderWriteError } from './folder';

const courseCodec: GuardedCodec<CourseState> = { serialize: serializeCourse, parse: parseCourse, merge: mergeCourse };

/* ───────── 選課分組志願 ───────── */

let courseLoadedFor: string | null = null;

/** 選課狀態是從哪個資料夾讀回來的；寫檔時不同就先讀回合併（#269 同類問題）。 */
let courseLoaded: { id: string; store: FolderStore } | null = null;

let courseRecovery: { id: string; file: string } | null = null;

const courseFile = createDebouncedFile();

/**
 * 進名額與分配畫面時讀回這份問卷的名額與結果（資料夾沒有就從空白開始）。
 * 讀取失敗時鎖住原檔，修改改存復原檔（#270）；讀檔期間換了問卷就丟掉結果（#281）。
 */
export async function loadCourse(opts: { force?: boolean } = {}): Promise<void> {
  const { session, folder } = getState();
  if (!session) return;
  if (!opts.force && courseLoadedFor === session.surveyId) return;
  const id = session.surveyId;
  courseLoadedFor = id;
  if (folder.state !== "ready" || session.demo) {
    set({ courseLocked: false });
    return;
  }
  await courseFile.flush();
  const r = await guardedRead(folder.store, courseFileName(id), courseCodec);
  const locked = r.kind === "locked";
  const file = r.kind === "ok" ? r.value : null;
  const s = getState().session;
  if (s?.surveyId !== id) return;
  if (locked) {
    courseRecovery = { id, file: recoveryFileName(courseFileName(id)) };
    set({ courseLocked: true, toast: extra().store.courseUnreadable });
    return;
  }
  courseLoaded = { id, store: folder.store };
  courseRecovery = null;
  const edited = (opts.force && getState().courseUnsaved) || courseFile.pending();
  if (file) setSession({ course: reconcileCourse(edited ? mergeCourse(file, s.course) : file, s) });
  set({ courseLocked: false });
  if (edited) scheduleCourseWrite();
}

interface CourseJob {
  id: string;
  course: CourseState;
  recovery: string | null;
}

async function writeCourse(job: CourseJob): Promise<void> {
  const isCurrent = () => getState().session?.surveyId === job.id;
  const folder = getState().folder;
  if (folder.state !== "ready") {
    if (isCurrent()) set({ courseUnsaved: true });
    return;
  }
  const store = folder.store;
  try {
    const res = await guardedWrite(
      { store, file: courseFileName(job.id), value: job.course, recovery: job.recovery, known: courseLoaded?.id === job.id && courseLoaded.store === store },
      courseCodec,
    );
    if (res.kind === "recovery") {
      if (isCurrent()) set({ courseUnsaved: true });
      noticeRecovery(job.recovery!);
      return;
    }
    courseLoaded = { id: job.id, store };
    const file = res.fromFile;
    if (file && isCurrent()) setSession((cur) => ({ course: mergeCourse(file, cur.course) }));
    if (isCurrent() && !courseFile.queued()) set({ courseUnsaved: false });
  } catch (e) {
    const why = await noteFolderWriteError(e);
    if (isCurrent()) set({ courseUnsaved: true, toast: why ?? extra().store.courseWriteFail });
    else if (why) set({ toast: why });
  }
}

function scheduleCourseWrite(): void {
  const { session, courseLocked } = getState();
  if (!session || session.demo) return;
  const job: CourseJob = {
    id: session.surveyId,
    course: session.course,
    recovery: courseLocked && courseRecovery?.id === session.surveyId ? courseRecovery.file : null,
  };
  courseFile.schedule(() => writeCourse(job));
}

/** 改名額、規則或結果，稍後存回資料夾（連續輸入時合併成一次寫入）。示範資料不寫入。 */
export function updateCourse(fn: (c: CourseState) => CourseState): void {
  const s = getState().session;
  if (!s) return;
  // 優先名單、納入名單記下每列的內容指紋，資料列異動時才認得出來（#271）
  setSession({ course: stampCourse(reconcileCourse(fn(s.course), s), s) });
  scheduleCourseWrite();
}

/** 換一份問卷或重新開始時歸零。 */
export function resetCourse(): void {
  courseLoadedFor = null;
  courseLoaded = null;
  courseRecovery = null;
}
