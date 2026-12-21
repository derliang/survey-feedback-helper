import { defineConfig, devices } from '@playwright/test';

// 以 chromium 模擬桌機、平板、手機（含觸控）；base 路徑與正式站相同
// 連接埠可用 PORT 覆寫（多個 worktree 同時跑 e2e 時各用自己的連接埠）。
// 本專案沒有 GitHub Actions，唯一的關卡是本機 npm run ci（不會設 CI），所以以下不依 CI 判斷（#351）：
// - forbidOnly 一律開：不小心留下的 test.only 會直接報錯，不會「只跑一個卻顯示全綠」
// - 不重用已在跑的伺服器：連接埠被占用時直接失敗，避免測到別的 worktree 的 dist
// E2E_ALL_BROWSERS=1 時另加 WebKit 與 Firefox，只跑標了 @smoke 的關鍵流程
// （需先 npx playwright install webkit firefox，免費；預設不跑，npm run ci 只需要 Chromium）。
const PORT = Number(process.env.PORT ?? 4173);
const ORIGIN = `http://localhost:${PORT}/survey-feedback-helper/`;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: ORIGIN, trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run preview',
    url: ORIGIN,
    env: { PORT: String(PORT) },
    reuseExistingServer: false,
    timeout: 60_000,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    {
      name: 'tablet',
      use: { ...devices['Desktop Chrome'], viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true },
    },
    {
      name: 'phone',
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    },
    ...(process.env.E2E_ALL_BROWSERS === '1'
      ? [
          { name: 'webkit', grep: /@smoke/, use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } } },
          { name: 'firefox', grep: /@smoke/, use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 800 } } },
        ]
      : []),
  ],
});
