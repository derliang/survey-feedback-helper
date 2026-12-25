import { GoogleApiError } from "./types";

export type FetchLike = (
  url: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text?(): Promise<string>;
  headers?: { get(name: string): string | null };
}>;

/** 每個請求最多等多久（含讀回應內容）；超過就中止並當成連線問題（#345）。 */
export const REQUEST_TIMEOUT_MS = 20_000;
/** 429 與 5xx 最多重試幾次（#345）。 */
export const MAX_RETRIES = 2;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 這次失敗能不能重試：429 都可以（請求沒被處理）；5xx 只限不會重複建立資料的方法（GET、PATCH、PUT）。 */
function retryable(method: string, status: number): boolean {
  if (status === 429) return true;
  return status >= 500 && method !== "POST";
}

/** 等多久再重試：有 Retry-After（秒）就照它（最多 30 秒），否則 1、2 秒指數退避。 */
function retryDelay(attempt: number, retryAfter: string | null | undefined): number {
  const sec = Number(retryAfter);
  if (retryAfter && Number.isFinite(sec) && sec >= 0) return Math.min(sec, 30) * 1000;
  return 1000 * 2 ** attempt;
}

/** 從 Google 錯誤內容取 reason：舊式 errors[0].reason → google.rpc.ErrorInfo 的 details[].reason → status → message。 */
export function errorReason(body: unknown): string {
  const e = (body as {
    error?: {
      message?: string;
      status?: string;
      errors?: { reason?: string }[];
      details?: { reason?: string }[];
    };
  })?.error;
  return (
    e?.errors?.[0]?.reason ??
    e?.details?.find((d) => d?.reason)?.reason ??
    e?.status ??
    e?.message ??
    ""
  );
}

/** 一次請求加上逾時：時間到就中止，丟出 TimeoutError（DOMException）。 */
async function withTimeout<T>(job: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new DOMException("Google 回應逾時", "TimeoutError");
      ctrl.abort(err);
      reject(err);
    }, REQUEST_TIMEOUT_MS);
  });
  try {
    return await Promise.race([job(ctrl.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** GET JSON；失敗丟 GoogleApiError（帶 HTTP 狀態與 Google 回的 reason／message）。 */
export async function getJson(
  fetchFn: FetchLike,
  url: string,
  token: string,
  apiKey?: string,
): Promise<unknown> {
  return sendJson(fetchFn, url, token, {}, apiKey);
}

/** GET 檔案內容（alt=media），原樣回傳文字；失敗的處理與 getJson 相同。 */
export async function getText(fetchFn: FetchLike, url: string, token: string): Promise<string> {
  return request(fetchFn, url, token, {}, (res) => res.text!());
}

/** 寫入用（POST／PATCH）：失敗同樣丟 GoogleApiError。429 與 5xx 會等一下再重試（POST 只重試 429）。 */
export async function sendJson(
  fetchFn: FetchLike,
  url: string,
  token: string,
  init: { method?: string; headers?: Record<string, string>; body?: string },
  apiKey?: string,
): Promise<unknown> {
  const full = apiKey
    ? `${url}${url.includes("?") ? "&" : "?"}key=${encodeURIComponent(apiKey)}`
    : url;
  return request(fetchFn, full, token, init, (res) => res.json());
}

async function request<T>(
  fetchFn: FetchLike,
  url: string,
  token: string,
  init: { method?: string; headers?: Record<string, string>; body?: string },
  read: (res: Awaited<ReturnType<FetchLike>>) => Promise<T>,
): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  for (let attempt = 0; ; attempt++) {
    const r = await withTimeout(async (signal) => {
      const res = await fetchFn(url, {
        ...init,
        signal,
        headers: { ...init.headers, Authorization: `Bearer ${token}` },
      });
      if (res.ok) return { ok: true as const, body: await read(res) };
      let reason = "";
      try {
        reason = errorReason(await res.json());
      } catch {
        /* 回應不是 JSON，只留狀態碼 */
      }
      return { ok: false as const, status: res.status, reason, retryAfter: res.headers?.get("retry-after") };
    });
    if (r.ok) return r.body;
    if (attempt < MAX_RETRIES && retryable(method, r.status)) {
      await sleep(retryDelay(attempt, r.retryAfter));
      continue;
    }
    throw new GoogleApiError(r.status, r.reason);
  }
}
