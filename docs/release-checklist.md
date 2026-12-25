# 發布前檢查清單

> 2026-12-23 整理。發布指令與授權見 [CLAUDE.md](../CLAUDE.md)〈硬規則 2〉。這份清單的 Claude 部分由整合者做；「使用者部分」只能用本人的 Google 帳號做。

## 一、發布前（整合者）

1. `main` 是最新的：`git fetch` 後 `HEAD` = `origin/main`，工作樹乾淨。
2. `npm ci` 後 `npm run ci` 全綠（含 e2e；連接埠被占用時設 `PORT`）。
3. 升 `package.json` 版號，`CHANGELOG.md` 的 `[Unreleased]` 改成版本區段。
4. 執行發布的資料夾要有 `.env.local`（Google 三項設定，欄位見 `.env.example`；不進 git）。少了 `npm run release -- --yes` 會停下。
5. `npm run release` 先看 dry-run，再 `npm run release -- --yes`。
6. 發布後確認：`gh-pages` 的 SHA、正式站 <https://derliang.github.io/survey-feedback-helper/> 的 `version.json` 版號。
7. 在正式站用虛構資料輸出一次個人回饋單 PDF（字型解壓在 Worker 執行，#347 的內容安全政策下要能完成）。

## 二、發布後請使用者做（Google 只能在正式站實測）

內容安全政策（#347）可能擋掉 Google 的登入或選檔視窗，本機測不到。請用虛構資料的試算表。

1. 開正式站，首頁按「開啟試算表」，登入 Google。
2. 在彈出的選檔視窗選一份虛構的測試試算表，確認讀得到回覆。
3. 到「設定」打開「雲端備份（選用）」，改任一設定，確認出現備份成功的提示。

4. 覆蓋保護（5.49）：換一台電腦或另一個瀏覽器，先載入一份不同的虛構設定，再登入同一個帳號開啟備份，確認出現「雲端已經有一份備份」，按「先讀回來，再開始備份」後兩邊的問卷都在。

四步都正常就回「通過」。任一步卡住：回報是第幾步、畫面上的文字（或截圖），整合者再查。

## 三、已知限制（不擋發布）

- iPhone／Android 真機、Mac 的 Word、Google 文件開啟輸出檔：未實測，見 [real-device-checklist.md](real-device-checklist.md)。
- WebKit 與 Firefox 的 `@smoke` 流程（`E2E_ALL_BROWSERS=1`）需另行下載瀏覽器。
