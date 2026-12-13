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

export async function googleFetch(auth: Auth, input: string, init?: RequestInit): Promise<Response> {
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
