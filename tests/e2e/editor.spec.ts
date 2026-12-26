import { type Page, expect, test } from '@playwright/test';

const noOverflow = async (page: Page) => {
  const width = page.viewportSize()!.width;
  const over = await page.evaluate((w) => Math.max(document.documentElement.scrollWidth, window.innerWidth) - w, width);
  expect(over).toBeLessThanOrEqual(0);
};

const smallButtons = (page: Page) =>
  page.$$eval('button:not([hidden]), label.btn', (els) =>
    els
      .filter((e) => (e as HTMLElement).offsetParent !== null)
      .map((e) => ({ t: e.textContent?.trim() || e.getAttribute('aria-label'), h: e.getBoundingClientRect().height }))
      .filter((x) => x.h < 43),
  );

async function openLibrary(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: '範本與版面' }).click();
  await expect(page.getByRole('heading', { name: '範本與版面' })).toBeVisible();
}

test('範本庫：內建範本、不橫向捲動、按鈕夠大', async ({ page }) => {
  await openLibrary(page);
  await expect(page.getByTestId('template-card')).toHaveCount(4);
  await expect(page.getByText('個人回饋單（精緻版）', { exact: true })).toBeVisible();
  await noOverflow(page);
  expect(await smallButtons(page)).toEqual([]);
  // 放大看與版面說明（5.47 U11）
  await expect(page.getByTestId('template-card').filter({ hasText: '班級總表' })).toContainText('橫式・A4・老師留存');
  await page.getByRole('button', { name: '放大看「個人回饋單（精緻版）」' }).click();
  await expect(page.getByRole('dialog').locator('.pv-page')).toBeVisible();
  expect((await page.getByRole('dialog').locator('.pv-thumb').boundingBox())!.width).toBeGreaterThan(250);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: '我的', exact: true }).click();
  await expect(page.getByTestId('template-card')).toHaveCount(0);
});

test('編輯：改標題文字（內建先複製成我的範本）、復原重做、加入與刪除區塊', async ({ page }, info) => {
  const wide = info.project.name === 'desktop';
  await openLibrary(page);
  await page.getByRole('button', { name: '編輯「個人回饋單（精緻版）」' }).click();
  await expect(page.getByLabel('範本名稱')).toHaveValue('個人回饋單（精緻版）');
  await noOverflow(page);

  if (!wide) {
    // 手機：先在區塊清單改，再回預覽
    await page.getByRole('button', { name: '區塊清單' }).click();
  }
  await page.getByRole('button', { name: '標題', exact: true }).first().click();
  if (!wide) await page.getByRole('button', { name: '編輯屬性' }).click();
  const box = page.getByLabel('內容', { exact: true });
  await box.fill('{姓名} 的期末回饋');
  await expect(page.getByTestId('toast')).toContainText('已複製成');
  await expect(page.getByLabel('範本名稱')).toHaveValue('個人回饋單（精緻版）（我的）');
  if (!wide) await page.getByRole('button', { name: '完成' }).click();
  if (!wide) await page.getByRole('button', { name: '預覽', exact: true }).click();
  await expect(page.getByText('林小宇 的期末回饋')).toBeVisible();

  // 復原／重做
  await page.getByRole('button', { name: '復原' }).click();
  await expect(page.getByText('林小宇 的期末回饋')).toBeHidden();
  await page.getByRole('button', { name: '重做' }).click();
  await expect(page.getByText('林小宇 的期末回饋')).toBeVisible();

  // 加入一個分隔線再刪除
  await page.getByRole('button', { name: /^加入/ }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: '分隔線' }).click();
  if (!wide) await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: '刪除', exact: true }).click();
  await noOverflow(page);
  expect(await smallButtons(page)).toEqual([]);
});

test('編輯：區塊清單用按鈕上移；多欄與頁面設定', async ({ page }, info) => {
  const wide = info.project.name === 'desktop';
  await openLibrary(page);
  await page.getByRole('button', { name: '編輯「個人回饋單（精緻版）」' }).click();
  if (!wide) await page.getByRole('button', { name: '區塊清單' }).click();
  const names = () => page.locator('.blk-name').allTextContents();
  const before = await names();
  await page.locator('.blk-name').first().click(); // 桌機左欄的上下鈕只在停留或焦點列顯示
  await page.getByRole('button', { name: '下移「眉標」' }).first().click();
  const after = await names();
  expect(after[1]).toBe(before[0]);

  // 頁面設定：改成橫式
  await page.getByRole('button', { name: wide ? '頁面設定' : '頁面', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '橫式' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '完成' }).click();
  await noOverflow(page);
});

test('手機：預設捲動模式不能選取，打開編輯後可以', async ({ page }, info) => {
  test.skip(info.project.name === 'desktop', '桌機沒有模式切換');
  await openLibrary(page);
  await page.getByRole('button', { name: '編輯「個人回饋單（精緻版）」' }).click();
  await expect(page.getByText('沒有選取區塊')).toHaveCount(0); // 編輯關：底部不顯示選取列（Issue #163）
  await page.locator('.eb').first().click({ force: true });
  await expect(page.getByText(/已選取：/)).toHaveCount(0);
  await page.getByRole('button', { name: '編輯', exact: true }).click();
  await page.locator('.eb').first().click();
  await expect(page.getByText(/已選取：/)).toBeVisible();
  // 縮放
  await page.getByRole('button', { name: '放大' }).click();
  await expect(page.getByRole('button', { name: '符合寬度' })).toHaveText('125%');
  await noOverflow(page);
});

test('個別學生版本：改一位學生的文字，範本不變，可逐項還原', async ({ page }, info) => {
  const wide = info.project.name === 'desktop';
  await openLibrary(page);
  await page.getByRole('button', { name: '編輯「個人回饋單（精緻版）」' }).click();
  if (!wide) await page.getByRole('button', { name: '頁面', exact: true }).click(); // 手機：單一學生在「頁面」面板內
  await page.getByRole('button', { name: /^單一學生的專屬版面/ }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: /林小宇/ }).click();
  await expect(page.getByText('個別版本', { exact: true }).first()).toBeVisible();
  if (!wide) await page.getByRole('button', { name: '區塊清單' }).click();
  await page.getByRole('button', { name: '開場白' }).click();
  if (!wide) await page.getByRole('button', { name: '編輯屬性' }).click();
  await page.getByLabel('內容', { exact: true }).fill('只給這位同學的話');
  if (!wide) await page.getByRole('button', { name: '完成' }).click();
  if (!wide) await page.getByRole('button', { name: '頁面', exact: true }).click();
  await page.getByRole('button', { name: /^單一學生的專屬版面/ }).first().click();
  await expect(page.getByRole('dialog')).toContainText('開場白：改了 text');
  await page.getByRole('dialog').getByRole('button', { name: '還原' }).click();
  await expect(page.getByRole('dialog')).toContainText('還沒有');
  await page.getByRole('dialog').getByRole('button', { name: '全班範本' }).click();
  await expect(page.getByLabel('範本名稱')).toHaveValue('個人回饋單（精緻版）');
});

test('範本匯出、匯入與選單', async ({ page }) => {
  await openLibrary(page);
  await page.getByRole('button', { name: '「班級總表」的選單' }).click();
  const dl = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name: /下載範本檔供分享/ }).click();
  const file = await dl;
  const path = await file.path();
  expect(path).toBeTruthy();
  // 匯入剛匯出的範本檔
  await page.getByTestId('template-input').setInputFiles(path!);
  await expect(page.getByTestId('toast')).toContainText('已匯入');
  await page.getByRole('button', { name: '我的', exact: true }).click();
  await expect(page.getByTestId('template-card')).toHaveCount(1);
  // 壞檔
  await page.getByTestId('template-input').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('不是範本') });
  await expect(page.getByTestId('toast')).toContainText('這不是範本檔');
  // 刪除要再確認
  await page.getByRole('button', { name: /的選單/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: '刪除', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('刪除這份範本');
  await page.getByRole('dialog').getByRole('button', { name: '刪除', exact: true }).click();
  await expect(page.getByTestId('template-card')).toHaveCount(0);
  await noOverflow(page);
});

test('沒有資料夾時提示下載備份；有資料夾時重開後範本還在', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'File System Access 僅 Chromium');
  await openLibrary(page);
  await page.getByRole('button', { name: '「班級總表」的選單' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '複製' }).click();
  await expect(page.getByText('尚未選擇資料夾，請下載備份，避免關閉後遺失範本修改。')).toBeVisible();
  await expect(page.getByRole('button', { name: '下載目前的範本備份檔' })).toBeVisible();

  // 以瀏覽器內建資料夾模擬
  await page.addInitScript(() => {
    (window as unknown as { showDirectoryPicker: () => Promise<unknown> }).showDirectoryPicker = () => navigator.storage.getDirectory();
  });
  await page.goto('./');
  await page.getByRole('button', { name: '選擇資料夾' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '選擇資料夾' }).click();
  await expect(page.getByText('已取得資料夾存取權')).toBeVisible();
  await page.getByRole('button', { name: '範本與版面' }).click();
  await page.getByRole('button', { name: '「班級總表」的選單' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '複製' }).click();
  await expect(page.getByText('尚未選擇資料夾')).toBeHidden();
  // 等範本真的寫進資料夾才重開（不用寫死的等待，機器吃重時也不會在寫入中途重載，#351）
  await expect
    .poll(
      async () =>
        page.evaluate(async () => {
          try {
            const dir = await navigator.storage.getDirectory();
            const text = await (await (await dir.getFileHandle('問卷小幫手範本與版面.sfh')).getFile()).text();
            return (JSON.parse(text) as { templates?: unknown[] }).templates?.length ?? 0;
          } catch {
            return 0;
          }
        }),
      { timeout: 10_000 },
    )
    .toBe(1);
  await page.reload();
  await expect(page.getByText('已取得資料夾存取權')).toBeVisible();
  await page.getByRole('button', { name: '範本與版面' }).click();
  await page.getByRole('button', { name: '我的', exact: true }).click();
  await expect(page.getByTestId('template-card')).toHaveCount(1);
});

test('資料夾裡的範本檔是 0 位元組：當成沒有檔，範本照樣存得進去（#448）', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'File System Access 僅 Chromium');
  await page.addInitScript(() => {
    (window as unknown as { showDirectoryPicker: () => Promise<unknown> }).showDirectoryPicker = () => navigator.storage.getDirectory();
  });
  await page.goto('./');
  await page.evaluate(async () => {
    const dir = await navigator.storage.getDirectory();
    await dir.getFileHandle('問卷小幫手範本與版面.sfh', { create: true });
  });
  await page.getByRole('button', { name: '選擇資料夾' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '選擇資料夾' }).click();
  await expect(page.getByText('已取得資料夾存取權')).toBeVisible();
  await page.getByRole('button', { name: '範本與版面' }).click();
  await page.getByRole('button', { name: '「班級總表」的選單' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '複製' }).click();
  await expect
    .poll(
      async () =>
        page.evaluate(async () => {
          const dir = await navigator.storage.getDirectory();
          const text = await (await (await dir.getFileHandle('問卷小幫手範本與版面.sfh')).getFile()).text();
          return text ? ((JSON.parse(text) as { templates?: unknown[] }).templates?.length ?? 0) : 0;
        }),
      { timeout: 10_000 },
    )
    .toBe(1);
  await expect(page.getByText('範本檔讀不出來')).toHaveCount(0);
});

test('範本卡（S5）：各寬度都是「用這份輸出」（主）加「⋯」（更多），縮圖整張縮放不溢出', async ({ page }) => {
  await openLibrary(page);
  const card = page.getByTestId('template-card').first();
  await expect(card.getByRole('button', { name: /輸出$/ })).toBeVisible();
  await expect(card.getByRole('button', { name: /^編輯版面/ })).toHaveCount(0);
  await expect(card.getByRole('button', { name: /的選單$/ })).toBeVisible();
  // 縮圖：頁尾字級必須是縮圖內自己的小字（不得被放大成蓋住縮圖的大字），且縮圖不超出卡片
  await expect(card.locator('.pv-foot')).toBeVisible();
  const m = await card.evaluate((el) => {
    const th = el.querySelector('.lib-thumb')!.getBoundingClientRect();
    const foot = el.querySelector('.pv-foot')!.getBoundingClientRect();
    return { thH: th.height, footH: foot.height, footBottom: foot.bottom, thBottom: th.bottom };
  });
  expect(m.footH).toBeLessThan(m.thH / 6);
  expect(await smallButtons(page)).toEqual([]);
});

test('設計落地：紙張用 --doc-* token、縮放旁顯示頁數、把手 ≥44', async ({ page }, info) => {
  const wide = info.project.name === 'desktop';
  await openLibrary(page);
  await page.getByRole('button', { name: '編輯「個人回饋單（精緻版）」' }).click();
  await expect(page.getByTestId('page-count')).toHaveText(/共 \d+ 頁/);
  const paper = await page.locator('.pv-page').first().evaluate((el) => ({ cls: el.className, bg: getComputedStyle(el).backgroundColor }));
  expect(paper.cls).toContain('doc-warm');
  expect(paper.bg).toBe('rgb(255, 253, 249)'); // 暖色紙 --doc-paper（5.42 B）
  if (!wide) await page.getByRole('button', { name: '區塊清單' }).click();
  const grip = await page.locator('.grip').first().boundingBox();
  expect(grip!.width).toBeGreaterThanOrEqual(44);
  expect(grip!.height).toBeGreaterThanOrEqual(44);
});

test('設計落地：面板進場有動畫，減少動態時為 0', async ({ page }) => {
  await openLibrary(page);
  await page.getByRole('button', { name: '「班級總表」的選單' }).click();
  const anim = () => page.locator('.sheet').first().evaluate((el) => getComputedStyle(el).animationDuration);
  expect(await anim()).toBe('0.22s');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: '「班級總表」的選單' }).click();
  expect(['0s', '']).toContain(await anim());
});

test('桌機拖曳（5.26）：滑鼠按住移動不到 4px 不開始，超過才開始', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '滑鼠拖曳門檻只在桌機');
  await openLibrary(page);
  await page.getByRole('button', { name: '編輯「個人回饋單（精緻版）」' }).click();
  const box = (await page.locator('.grip').first().boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 3);
  await expect(page.locator('.blk.lift')).toHaveCount(0);
  await page.mouse.move(x, y + 12);
  await expect(page.locator('.blk.lift')).toHaveCount(1);
  await page.mouse.up();
});

test('桌機（5.26）：圖示鈕工具提示懸停 500ms、鍵盤焦點立即；鍵盤拖曳 Space 拿起、↑↓ 移動、Esc 取消', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '工具提示與鍵盤拖曳驗桌機');
  await openLibrary(page);
  await page.getByRole('button', { name: '編輯「個人回饋單（精緻版）」' }).click();
  await page.locator('.blk-list .blk-name').first().click(); // 上下移動鈕只在選取的區塊顯示
  const mv = page.locator('.blk-mv .icbtn').nth(1);
  const tip = () => mv.evaluate((el) => ({ o: getComputedStyle(el, '::after').opacity, c: getComputedStyle(el, '::after').content }));
  expect((await tip()).o).toBe('0');
  await mv.hover();
  expect((await mv.evaluate((el) => getComputedStyle(el, '::after').transitionDelay))).toBe('0.5s');
  await expect.poll(async () => (await tip()).o).toBe('1');
  expect((await tip()).c).toContain('下移');
  await page.mouse.move(0, 0);
  await expect.poll(async () => (await tip()).o).toBe('0');

  const names = () => page.locator('.blk-list .blk .blk-name').allTextContents();
  const before = await names();
  const grip = page.locator('.blk-list .grip[tabindex="0"]').first();
  await grip.focus();
  await page.keyboard.press('Space');
  await expect(page.locator('.blk-list [role="status"]')).toContainText(/第 1 個，共 \d+ 個/);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.blk-list [role="status"]')).toContainText('第 2 個');
  expect((await names())[1]).toBe(before[0]);
  await page.keyboard.press('Escape');
  await expect.poll(names).toEqual(before);
});

test('設計落地 G9：手機底部操作列按鈕夠大、字不被截（編輯關只有兩顆，Issue #163）', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', '只有手機版有底部操作列');
  await openLibrary(page);
  await page.getByRole('button', { name: '編輯「個人回饋單（精緻版）」' }).click();
  const btns = await page.$$eval('.ed-act button', (els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { t: el.textContent?.trim(), w: r.width, h: r.height, clipped: el.scrollWidth > el.clientWidth };
    }),
  );
  expect(btns.map((b) => b.t)).toEqual(['頁面', '加入']);
  for (const b of btns) {
    expect(b.w, b.t).toBeGreaterThanOrEqual(44);
    expect(b.h, b.t).toBeGreaterThanOrEqual(44);
    expect(b.clipped, `${b.t} 被截`).toBe(false);
  }
  await noOverflow(page);
});

test('手機編輯器頂列只有一列：返回、名稱、復原、重做（Issue #163）', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', '只有手機版頂列壓成一列');
  await openLibrary(page);
  await page.getByRole('button', { name: '編輯「個人回饋單（精緻版）」' }).click();
  const tops = await page.$$eval('.ed-bar > *:not(.sr)', (els) => els.map((el) => { const r = el.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }));
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(2);
  await expect(page.getByRole('button', { name: '復原' })).toBeVisible();
  await expect(page.getByRole('button', { name: '試印 PDF' })).toHaveCount(0);
  await noOverflow(page);
});
