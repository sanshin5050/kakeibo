export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export type AuthState = 'signedOut' | 'active' | 'expired';
export interface TokenResp { access_token?: string; expires_in?: number; error?: string }
export interface TokenClientLike { requestAccessToken(opts?: { prompt?: string }): void }

export interface Auth {
  state(): AuthState;
  subscribe(fn: (s: AuthState) => void): () => void;
  signIn(): void;
  reconnect(): void;
  /** Forget the token; the next signIn asks which account to use. */
  signOut(): void;
  token(): string | null;
  markExpired(): void;
}

const EXPIRY_MARGIN_MS = 60_000;
const MAX_LIFETIME_MS = 3_600_000;
const TOKEN_KEY = 'kakeibo.token';
const CHOOSE_KEY = 'kakeibo.chooseAccount';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function createAuth(opts: {
  clientId: string;
  scope: string;
  makeTokenClient: (cb: (resp: TokenResp) => void) => TokenClientLike;
  now: () => number;
  /** Where to keep the token across reloads (sessionStorage). Without it the token lives in memory only. */
  storage?: Store;
}): Auth {
  if (opts.scope !== DRIVE_FILE_SCOPE) throw new Error('許可されていないスコープです');

  // Every storage call may throw (blocked storage, quota): fall back to memory only.
  const store = {
    get(k: string): string | null { try { return opts.storage?.getItem(k) ?? null; } catch { return null; } },
    set(k: string, v: string) { try { opts.storage?.setItem(k, v); } catch { /* memory only */ } },
    remove(k: string) { try { opts.storage?.removeItem(k); } catch { /* memory only */ } },
  };

  let accessToken: string | null = null;
  let expiresAt = 0;
  let state: AuthState = 'signedOut';
  const listeners = new Set<(s: AuthState) => void>();

  // Restore a token saved before a reload, only if it is still valid and plausible.
  const saved = store.get(TOKEN_KEY);
  if (saved !== null) {
    let ok = false;
    try {
      const v = JSON.parse(saved) as { token?: unknown; expiresAt?: unknown } | null;
      const now = opts.now();
      if (v && typeof v.token === 'string' && v.token !== '' && typeof v.expiresAt === 'number'
        && Number.isFinite(v.expiresAt) && now < v.expiresAt && v.expiresAt - now <= MAX_LIFETIME_MS) {
        accessToken = v.token;
        expiresAt = v.expiresAt;
        state = 'active';
        ok = true;
      }
    } catch { /* corrupt value */ }
    if (!ok) store.remove(TOKEN_KEY);
  }

  const setState = (next: AuthState) => {
    if (next === state) return;
    state = next;
    for (const fn of [...listeners]) fn(next);
  };

  // Set by signOut, also in memory in case storage is unavailable.
  let chooseAccount = store.get(CHOOSE_KEY) !== null;
  // After signOut, responses to requests made before it are dropped until the next request.
  let ignoreResponses = false;
  const client = opts.makeTokenClient((resp) => {
    if (ignoreResponses) return;
    if (resp.error || !resp.access_token) return; // popup closed etc.: keep current state
    accessToken = resp.access_token;
    expiresAt = opts.now() + (resp.expires_in ?? 0) * 1000 - EXPIRY_MARGIN_MS;
    store.set(TOKEN_KEY, JSON.stringify({ token: accessToken, expiresAt }));
    chooseAccount = false;
    store.remove(CHOOSE_KEY);
    setState('active');
  });

  const markExpired = () => {
    if (state !== 'active') return;
    accessToken = null;
    store.remove(TOKEN_KEY);
    setState('expired');
  };

  return {
    state: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    signIn() {
      ignoreResponses = false;
      client.requestAccessToken({ prompt: chooseAccount ? 'select_account' : '' });
    },
    reconnect() {
      ignoreResponses = false;
      client.requestAccessToken({ prompt: '' });
    },
    signOut() {
      ignoreResponses = true;
      accessToken = null;
      expiresAt = 0;
      store.remove(TOKEN_KEY);
      chooseAccount = true;
      store.set(CHOOSE_KEY, '1');
      setState('signedOut');
    },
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
