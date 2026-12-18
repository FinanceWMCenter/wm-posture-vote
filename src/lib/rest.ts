// Pembungkus fetch tipis ke PostgREST Supabase. Dipakai halaman vote & admin (tanpa supabase-js agar ringan).
import { SUPABASE_KEY, SUPABASE_URL } from './config';

const TIMEOUT_MS = 10_000;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number, // 0 = jaringan/timeout
    readonly code: string | null, // SQLSTATE dari PostgREST bila ada
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Status HTTP yang layak dicoba lagi. */
export function isRetryableStatus(status: number): boolean {
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: {
        apikey: SUPABASE_KEY,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(init.headers ?? {}),
      },
    });
  } catch (e) {
    const timeout = e instanceof DOMException && e.name === 'AbortError';
    throw new ApiError(timeout ? 'timeout' : 'network', 0, null, true);
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  const body: unknown = text ? safeJson(text) : null;
  if (!res.ok) {
    const b = (body ?? {}) as { message?: string; code?: string };
    throw new ApiError(b.message ?? `HTTP ${res.status}`, res.status, b.code ?? null, isRetryableStatus(res.status));
  }
  return body as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** GET tabel/view. `query` = query string PostgREST tanpa '?', nilai sudah di-encode pemanggil. */
export function restGet<T>(table: string, query: string): Promise<T> {
  return request<T>(`${table}?${query}`, { method: 'GET' });
}

/** Panggil fungsi RPC. */
export function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  return request<T>(`rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) });
}
