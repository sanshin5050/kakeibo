export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export type AuthState = 'signedOut' | 'active' | 'expired';
export interface TokenResp { access_token?: string; expires_in?: number; error?: string }
export interface TokenClientLike { requestAccessToken(opts?: { prompt?: string }): void }

export interface Auth {
  state(): AuthState;
  subscribe(fn: (s: AuthState) => void): () => void;
  signIn(): void;
  reconnect(): void;
  token(): string | null;
  markExpired(): void;
}

const EXPIRY_MARGIN_MS = 60_000;

export function createAuth(opts: {
  clientId: string;
  scope: string;
  makeTokenClient: (cb: (resp: TokenResp) => void) => TokenClientLike;
  now: () => number;
}): Auth {
  if (opts.scope !== DRIVE_FILE_SCOPE) throw new Error('許可されていないスコープです');

  // Access token lives in memory only: never persisted anywhere.
  let accessToken: string | null = null;
  let expiresAt = 0;
  let state: AuthState = 'signedOut';
  const listeners = new Set<(s: AuthState) => void>();

  const setState = (next: AuthState) => {
    if (next === state) return;
    state = next;
    for (const fn of [...listeners]) fn(next);
  };

  let granted = false; // consent is only needed for the first grant in a session
  const client = opts.makeTokenClient((resp) => {
    if (resp.error || !resp.access_token) return; // popup closed etc.: keep current state
    accessToken = resp.access_token;
    granted = true;
    expiresAt = opts.now() + (resp.expires_in ?? 0) * 1000 - EXPIRY_MARGIN_MS;
    setState('active');
  });

  const markExpired = () => {
    if (state !== 'active') return;
    accessToken = null;
    setState('expired');
  };

  return {
    state: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    signIn: () => client.requestAccessToken({ prompt: granted ? '' : 'consent' }),
    reconnect: () => client.requestAccessToken({ prompt: '' }),
    token() {
      if (state === 'active' && opts.now() >= expiresAt) markExpired();
      return state === 'active' ? accessToken : null;
    },
    markExpired,
  };
}

// ---- Production wrapper around Google Identity Services (not unit tested) ----

interface GisTokenClient { requestAccessToken(overrideConfig?: { prompt?: string }): void }
interface GisOauth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (resp: TokenResp) => void;
  }): GisTokenClient;
}
declare const google: { accounts: { oauth2: GisOauth2 } };

const GSI_SRC = 'https://accounts.google.com/gsi/client';
let gsiLoading: Promise<void> | null = null;

function loadGsi(): Promise<void> {
  gsiLoading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GSI_SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { gsiLoading = null; reject(new Error('Googleのスクリプトを読み込めませんでした')); };
    document.head.appendChild(s);
  });
  return gsiLoading;
}

export function makeGisTokenClient(
  clientId: string,
  scope: string,
  cb: (resp: TokenResp) => void,
): TokenClientLike {
  let inner: GisTokenClient | null = null;
  const init = () => {
    inner ??= google.accounts.oauth2.initTokenClient({ client_id: clientId, scope, callback: cb });
    return inner;
  };
  // Preload at construction: requestAccessToken must run synchronously inside the
  // user's click, otherwise popup blockers (notably iOS Safari) block the popup.
  loadGsi().then(init, () => { /* retried on the next requestAccessToken */ });
  return {
    requestAccessToken(o) {
      if (inner) { inner.requestAccessToken(o); return; }
      // loadGsi() resets on failure, so each request retries the load.
      loadGsi().then(
        () => init().requestAccessToken(o),
        () => cb({ error: 'script_load_failed' }),
      );
    },
  };
}
