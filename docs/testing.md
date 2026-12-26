# 測試總覽與覆蓋範圍

> 2026-11-01 整理。指令與 CI 流程見 [CLAUDE.md](../CLAUDE.md)〈測試與建置指令〉；`npm run ci` 依序跑全部。

## 自動化測試一覽

| 層 | 位置 | 涵蓋 |
|---|---|---|
| 統計核心（純函式，不碰瀏覽器 API） | `src/core/*.test.ts` | 平均與去極端值（mean）、量表（scale）、選擇題與評分（survey）、報告回饋彙整與權重（feedback）、票選與同票抽籤（vote）、資料檢查（check）、名單比對（roster）、欄位標題辨識（headers）、去識別化（anonymize）、名單外人名偵測（possible-names）、表格與 csv／xlsx 讀取（table、xlsx）、進階統計（advanced）、趨勢（trend）、選課志願分配（course）、樣本資料集（sample-dataset）、**效能壓力（perf）** |
| 接線與流程 | `src/app/*.test.ts` | 開檔與編碼（app）、統計接線與審稿（stats）、常用評語（phrases）、輸出模型（render）、設定與英文骨架（polish）、**樣本對照精靈（sample-wizard：填寫者／被評對象雙欄、個人回饋單平均列）**、**Google 表單虛構樣本（form-samples：核取方塊、格狀題、線性量表、票選）**、票選候選人模式（vote-candidates）、統計設定隨問卷存與沿用（stats-memory） |
| 輸出 | `src/export/*.test.ts` | Excel／Word／PDF 內容與版面、批次輸出、視覺回歸 |
| 編輯器 | `src/editor/editor.test.ts` | 範本編輯、版面計算 |
| 儲存與 Google | `src/storage/*.test.ts`、`src/google/google.test.ts` | 設定檔存取、備份還原、Google 連線邏輯（不連真的 Google） |
| 介面字串 | `src/ui/strings.en.test.ts` | 英文介面覆蓋率（繁中有的鍵英文都有，除了待核對的段落） |
| 發布 | `scripts/release-meta.test.mjs` | 版本資訊 |
| 端對端（Playwright，桌機／平板／手機觸控） | `tests/e2e/*.spec.ts` | 開檔到輸出的主流程（app、smoke）、統計畫面（stats）、輸出（export）、編輯器（editor）、介面細節（polish）、設定備份（settings-backup）、**問卷主流程驗收（survey-flow：意見調查到三種輸出並核對檔案內容、報告回饋 Word、異常檔案、同名不同座號、復原）** |
| 靜態檢查 | `npm run typecheck`、`lint`、`check:privacy`、`check:licenses`、`check:google-scopes`、`check:budget` | 型別、程式風格與核心不碰瀏覽器 API、不含學生資料、授權與費用、Google 權限範圍、首頁大小 |

測試資料一律虛構；xlsx 在測試時才用 `tests/e2e/fixtures.ts` 的 `makeXlsx` 產生，repo 內不放任何 xlsx／csv。

`tests/e2e/acceptance.spec.ts`：四種問卷類型 × 繁中／英文 × 三種畫面逐頁巡檢（無橫向溢出、可操作元件都有名稱、無 console 錯誤），以及重複填答取捨、改寫留言、英文介面輸出。

## 已知尚未涵蓋

- 真機測試（iOS Safari、Android Chrome）：見 [real-device-checklist.md](real-device-checklist.md)，需要人拿真的裝置。
- Google 表單的**真實匯出檔**：`form-samples.test.ts` 的欄位標題是依描述自編的近似（例如格狀題的「題目 [列名]」寫法），尚未對照真實匯出，待核對。
- 英文介面：`google`、`guide`、`tpl` 三段已於 2026-11-04 補上英文（見 `strings.en.test.ts` 註解），但其中 Google 英文介面名稱尚未對照真實英文介面，句尾標「(to be verified)」，待核對（硬規則 10）；範本編輯器與範本庫於 PR #88 起走 `strings-editor.ts`，範本內的預設區塊標籤與示範學生姓名屬使用者資料，不翻譯。
- 首屏 2 秒：2026-11-07 重測在機器忙碌時模擬 Slow 4G 仍有 1.8～2.4 秒，真機未量，見 [performance.md](performance.md)。
