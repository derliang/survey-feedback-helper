// #345 錯誤分類、逾時與重試；#346 一次讀完所有分頁並略過圖表分頁。
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSheetsApi } from "./api";
import { createPicker } from "./browser";
import { type FetchLike, getJson, REQUEST_TIMEOUT_MS } from "./http";
import { loadScript } from "./loader";
import { classifyGoogleError, failureMessage } from "./quota";
import { readSpreadsheet } from "./session";
import { GoogleApiError, type GoogleServices } from "./types";

type Res = Awaited<ReturnType<FetchLike>>;
const json = (status: number, body: unknown, headers: Record<string, string> = {}): Res => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
});

describe("Google 錯誤分類（#345）", () => {
  it("Drive 403 dailyLimitExceeded 是額度，不是沒有權限", () => {
    expect(classifyGoogleError(new GoogleApiError(403, "dailyLimitExceeded"))).toBe("quota");
  });
  it("5xx 是暫時性錯誤，提示稍後再試", () => {
    expect(classifyGoogleError(new GoogleApiError(500, "backendError"))).toBe("temporary");
    expect(classifyGoogleError(new GoogleApiError(503, ""))).toBe("temporary");
    expect(failureMessage("temporary")).toContain("稍後再試");
  });
  it("權限範圍不足歸「登入」：請重新連接並勾選權限", () => {
    expect(classifyGoogleError(new GoogleApiError(403, "ACCESS_TOKEN_SCOPE_INSUFFICIENT"))).toBe("auth");
    expect(classifyGoogleError(new GoogleApiError(403, "insufficientPermissions"))).toBe("auth");
  });
  it("檔案權限不足仍是沒有權限", () => {
    expect(classifyGoogleError(new GoogleApiError(403, "insufficientFilePermissions"))).toBe("no-access");
  });
  it("逾時與中止歸網路", () => {
    expect(classifyGoogleError(new DOMException("t", "TimeoutError"))).toBe("network");
    expect(classifyGoogleError(new DOMException("a", "AbortError"))).toBe("network");
  });
  it("Sheets API 的 google.rpc.ErrorInfo reason 會被讀到", async () => {
    const f: FetchLike = async () =>
      json(403, {
        error: {
          status: "PERMISSION_DENIED",
          details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }],
        },
      });
    const err = await getJson(f, "https://x", "t").catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 403, reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" });
  });
});

describe("逾時與重試（#345）", () => {
  afterEach(() => vi.useRealTimers());

  it("503 兩次、第三次 200：成功，只呼叫 3 次", async () => {
    vi.useFakeTimers();
    let n = 0;
    const f = vi.fn<FetchLike>(async () => (++n < 3 ? json(503, { error: { status: "UNAVAILABLE" } }) : json(200, { values: [["a"]] })));
    const p = createSheetsApi(f).values("t", "id", "A");
    await vi.runAllTimersAsync();
    expect(await p).toEqual([["a"]]);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("429 依 Retry-After 等待後重試，最多重試 2 次", async () => {
    vi.useFakeTimers();
    const f = vi.fn<FetchLike>(async () => json(429, { error: { status: "RESOURCE_EXHAUSTED" } }, { "retry-after": "3" }));
    const p = getJson(f, "https://x", "t").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(2_999);
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await p).toMatchObject({ status: 429 });
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("新建檔案（POST）遇到 5xx 不重試，避免重複建立", async () => {
    vi.useFakeTimers();
    const f = vi.fn<FetchLike>(async () => json(503, {}));
    const { sendJson } = await import("./http");
    const p = sendJson(f, "https://x", "t", { method: "POST", body: "{}" }).catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    expect(await p).toMatchObject({ status: 503 });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("請求永遠不回應：逾時後丟出，分類為網路", async () => {
    vi.useFakeTimers();
    const f: FetchLike = () => new Promise(() => {});
    const p = getJson(f, "https://x", "t").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 1);
    const err = await p;
    expect(classifyGoogleError(err)).toBe("network");
  });
});

describe("Picker 與腳本載入（#345）", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("gapi.load 失敗時 reject，不會永遠停在讀取中", async () => {
    const gapi = {
      load: (_n: string, cfg: { onerror?: () => void }) => cfg.onerror?.(),
    };
    const picker = createPicker({ apiKey: "k", appId: "a" }, async () => {}, () => ({ gapi, google: {} }) as never);
    await expect(picker.pickSpreadsheet("t")).rejects.toThrow();
  });

  it("腳本載入失敗時移除 <script>，重試不會累積重複標籤", async () => {
    const appended: { remove: () => void; onerror?: () => void }[] = [];
    let removed = 0;
    vi.stubGlobal("document", {
      createElement: () => ({ remove: () => void removed++ }),
      head: { appendChild: (el: { remove: () => void; onerror?: () => void }) => appended.push(el) },
    });
    const p = loadScript("https://example.invalid/a.js");
    appended[0]?.onerror?.();
    await expect(p).rejects.toThrow();
    expect(removed).toBe(1);
  });
});

describe("一次讀完所有分頁（#346）", () => {
  it("3 個分頁（1 個圖表頁）只送 2 個請求，圖表頁列在略過", async () => {
    const calls: string[] = [];
    const f: FetchLike = async (url) => {
      calls.push(url);
      if (url.includes("values:batchGet"))
        return json(200, {
          valueRanges: [
            { range: "'回覆'!A1:B3", values: [["姓名", "回饋"], ["小明", "好"], ["小華", "棒"]] },
            { range: "'空白'!A1", values: [] },
          ],
        });
      return json(200, {
        properties: { title: "問卷" },
        sheets: [
          { properties: { title: "回覆", sheetType: "GRID" } },
          { properties: { title: "圖表1", sheetType: "OBJECT" } },
          { properties: { title: "空白", sheetType: "GRID" } },
        ],
      });
    };
    const sheets = createSheetsApi(f);
    const svc = { sheets } as unknown as GoogleServices;
    const r = await readSpreadsheet(svc, "tok", "sid");
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain(encodeURIComponent("sheets.properties(title,sheetType,hidden)"));
    expect(calls[1]).toContain(`ranges=${encodeURIComponent("'回覆'")}`);
    expect(calls[1]).not.toContain(encodeURIComponent("'圖表1'"));
    expect(r.status).toBe("ok");
    if (r.status === "ok") {
      expect(r.sheets.map((s) => s.name)).toEqual(["回覆"]);
      expect(r.skipped).toEqual(["圖表1", "空白"]);
      expect(r.table.rows).toHaveLength(2);
    }
  });

  it("隱藏分頁不讀，列在略過", async () => {
    const f: FetchLike = async (url) =>
      url.includes("batchGet")
        ? json(200, { valueRanges: [{ values: [["a"], ["1"]] }] })
        : json(200, {
            properties: { title: "x" },
            sheets: [{ properties: { title: "A", sheetType: "GRID" } }, { properties: { title: "隱", sheetType: "GRID", hidden: true } }],
          });
    const info = await createSheetsApi(f).info("t", "id");
    expect(info.sheets).toEqual(["A"]);
    expect(info.skipped).toEqual(["隱"]);
  });
});
