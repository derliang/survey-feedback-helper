import { downloadReview, downloadSettings, loadCourse, loadReview, reauthorize, retrySettings, set, useApp } from '../../app/store';
import { isTouchDevice } from '../../storage';
import { strings as S } from '../strings';
import { Icon, TopBanner } from './parts';
import { useOffline } from '../../app/offline';
import { extra } from '../strings-extra';
import { useWide } from './media';

/**
 * 全站共用的「還沒存好」頁頂橫幅（G1）。放在頂端列正下方，不佔頁面內容的位置。
 * ① 設定有更新但沒有資料夾可寫；② 審稿進度改了卻沒存進資料夾（只在統計與輸出頁，且必須真的有改動，Issue #90）。
 * 兩條同時成立時只顯示審稿那條（頁頂最多一條存檔橫幅，Issue #218）。
 * 範本編輯器的「範本還沒存進資料夾」在 EditorView 內用同一個元件。
 */
export function SaveBanners() {
  const st = useApp();
  const touch = isTouchDevice();
  const phone = !useWide();
  const noFolder = st.folder.state !== 'ready';
  const onReviewPage = st.route === 'stats' || st.route === 'review' || st.route === 'output';
  const f = st.folder;
  // 原檔讀不到（#270）：先顯示「重試讀取」，這時不再疊一條「還沒存好」
  const reviewLocked = onReviewPage && !!st.review && st.reviewLocked;
  const courseLocked = !!st.session && st.session.kind === 'course' && st.courseLocked;
  const showReview = onReviewPage && !!st.review && st.reviewUnsaved && !reviewLocked;
  const offline = useOffline();
  return (
    <>
      {st.offlineReady && !offline && (
        <div class="top-banner offline-banner offline-ready" role="status" data-testid="banner-offline-ready">
          <div class="top-banner-in">
            <Icon name="check" />
            <span class="top-banner-text">{extra().offline.ready}</span>
          </div>
        </div>
      )}
      {offline && (
        <div class="top-banner offline-banner" role="status" data-testid="banner-offline">
          <div class="top-banner-in">
            <Icon name="info" />
            <span class="top-banner-text">{extra().offline.banner}</span>
          </div>
        </div>
      )}
      {f.state === 'needsPermission' && st.route !== 'home' && (
        <TopBanner
          id="reauth"
          action={
            <button class="btn secondary small" type="button" data-testid="banner-reauth-btn" onClick={() => void reauthorize()}>
              {S.folder.reauthShort}
            </button>
          }
        >
          {S.folder.reauthBanner(f.name)}
        </TopBanner>
      )}
      {/* 手機改由頂列「尚未保存」鈕處理（5.44），不佔版面 */}
      {!phone && noFolder && st.dirty && !showReview && !reviewLocked && !courseLocked && (
        <TopBanner
          id="settings"
          action={
            <>
              {f.state === 'none' && (
                <button class="btn secondary small" type="button" data-testid="banner-pick-folder" onClick={() => set({ folderDialog: true })}>
                  {S.folder.pickBtn}
                </button>
              )}
              <button class="btn secondary small" type="button" onClick={() => void downloadSettings()}>
                {touch ? S.folder.saveToFiles : S.folder.download}
              </button>
            </>
          }
        >
          {S.folder.dirtyTitle}
        </TopBanner>
      )}
      {st.settingsLocked && (
        <TopBanner
          id="settings-locked"
          action={
            <button class="btn secondary small" type="button" data-testid="banner-retry-settings" onClick={() => void retrySettings()}>
              {extra().store.retryRead}
            </button>
          }
        >
          {extra().store.settingsLocked}
        </TopBanner>
      )}
      {(reviewLocked || courseLocked) && (
        <TopBanner
          id={reviewLocked ? 'review-locked' : 'course-locked'}
          action={
            <button
              class="btn secondary small"
              type="button"
              data-testid="banner-retry-read"
              onClick={() => void (reviewLocked ? loadReview({ force: true }) : loadCourse({ force: true }))}
            >
              {extra().store.retryRead}
            </button>
          }
        >
          {reviewLocked ? extra().store.reviewLocked : extra().store.courseLocked}
        </TopBanner>
      )}
      {showReview && (
        <TopBanner
          id="review"
          action={
            <button class="btn secondary small" type="button" onClick={() => void downloadReview()}>
              {touch ? S.folder.saveToFiles : S.review.downloadReview}
            </button>
          }
        >
          {S.review.unsaved}
        </TopBanner>
      )}
    </>
  );
}
