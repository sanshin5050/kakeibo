import type { Auth, AuthState } from './auth';

// Resolves once auth is active again; rejects if the user signs out meanwhile.
function waitForActive(auth: Auth): Promise<void> {
  return new Promise((resolve, reject) => {
    const check = (s: AuthState): boolean => {
      if (s === 'active') { resolve(); return true; }
      if (s === 'signedOut') { reject(new Error('サインアウトされました')); return true; }
      return false;
    };
    if (check(auth.state())) return;
    const off = auth.subscribe((s) => { if (check(s)) off(); });
  });
}

function send(token: string, input: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}

export interface RetryOptions {
  sleep?: (ms: number) => Promise<void>;
  /** Returns [0, 1); used for jitter. */
  random?: () => number;
}

const MAX_ATTEMPTS = 4;
const BASE_DELAY_MS = 1000;
const MAX_RETRY_AFTER_MS = 60_000;

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function retryDelay(res: Response, attempt: number, random: () => number): number {
  const header = res.headers.get('Retry-After');
  const seconds = header === null ? NaN : Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
  return BASE_DELAY_MS * 2 ** attempt * (0.5 + 0.5 * random());
}

/** Sends the request; 429 is retried for any method, 5xx only for GET and PUT, with exponential backoff and jitter (max 4 attempts). */
export async function googleFetch(
  auth: Auth, input: string, init?: RequestInit, opts: RetryOptions = {},
): Promise<Response> {
  const sleep = opts.sleep ?? defaultSleep;
  const random = opts.random ?? Math.random;
  for (let attempt = 0; ; attempt++) {
    const res = await fetchOnce(auth, input, init);
    // 5xx may follow a half-applied write, so only idempotent methods retry it; 429 is rejected before processing.
    const method = (init?.method ?? 'GET').toUpperCase();
    const retryable = res.status === 429 || (res.status >= 500 && (method === 'GET' || method === 'PUT'));
    if (!retryable || attempt >= MAX_ATTEMPTS - 1) return res;
    await sleep(retryDelay(res, attempt, random));
  }
}

async function fetchOnce(auth: Auth, input: string, init?: RequestInit): Promise<Response> {
  const first = auth.token();
  if (first !== null) {
    const res = await send(first, input, init);
    if (res.status !== 401) return res;
    // A late 401 for an old token must not discard a newer token.
    if (auth.token() === first) auth.markExpired();
  } else {
    auth.markExpired();
  }
  await waitForActive(auth);
  const retry = auth.token();
  if (retry === null) throw new Error('トークンを取得できませんでした');
  // The retry reuses `init`, so bodies must be re-readable (string/Blob/FormData, not a ReadableStream).
  return send(retry, input, init); // exactly one retry; a second 401 goes to the caller
}
