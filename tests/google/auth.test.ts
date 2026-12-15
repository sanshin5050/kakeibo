import { describe, expect, it, vi } from 'vitest';
import { createAuth, DRIVE_FILE_SCOPE } from '../../src/google/auth';
import type { TokenResp } from '../../src/google/auth';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
function memStorage(init: Record<string, string> = {}): Store & { data: Map<string, string> } {
  const data = new Map(Object.entries(init));
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
    removeItem: (k) => { data.delete(k); },
  };
}
const throwing: Store = {
  getItem: () => { throw new Error('denied'); },
  setItem: () => { throw new Error('denied'); },
  removeItem: () => { throw new Error('denied'); },
};

function setup(storage?: Store, start = 1_000_000) {
  let cb: (r: TokenResp) => void = () => {};
  const prompts: Array<string | undefined> = [];
  let t = start;
  const auth = createAuth({
    clientId: 'cid',
    scope: DRIVE_FILE_SCOPE,
    makeTokenClient: (c) => {
      cb = c;
      return { requestAccessToken: (o) => { prompts.push(o?.prompt); } };
    },
    now: () => t,
    storage,
  });
  return { auth, respond: (r: TokenResp) => cb(r), prompts, advance: (ms: number) => { t += ms; } };
}

describe('auth', () => {
  it('starts signedOut with no token', () => {
    const { auth } = setup();
    expect(auth.state()).toBe('signedOut');
    expect(auth.token()).toBeNull();
  });

  it('rejects scopes other than drive.file', () => {
    expect(() => createAuth({ clientId: 'c', scope: 'https://www.googleapis.com/auth/drive', makeTokenClient: () => ({ requestAccessToken() {} }), now: () => 0 })).toThrow();
  });

  it('signIn and reconnect use an empty prompt by default', () => {
    const { auth, prompts } = setup();
    auth.signIn();
    auth.reconnect();
    expect(prompts).toEqual(['', '']);
  });

  it('after signOut the next signIn asks to choose an account, until a grant', () => {
    const st = memStorage();
    const { auth, prompts, respond } = setup(st);
    respond({ access_token: 't1', expires_in: 3600 });
    auth.signOut();
    expect(st.data.get('kakeibo.chooseAccount')).toBe('1');
    auth.signIn();
    respond({ error: 'popup_closed' });
    auth.signIn();
    auth.reconnect();
    respond({ access_token: 't2', expires_in: 3600 });
    expect(st.data.has('kakeibo.chooseAccount')).toBe(false);
    auth.signIn();
    expect(prompts).toEqual(['select_account', 'select_account', '', '']);
  });

  it('remembers the account choice in memory when storage is missing or throws', () => {
    for (const st of [undefined, throwing]) {
      const { auth, prompts } = setup(st);
      auth.signOut();
      auth.signIn();
      expect(prompts).toEqual(['select_account']);
    }
  });

  it('a chooseAccount flag from a previous page load is honoured', () => {
    const { auth, prompts } = setup(memStorage({ 'kakeibo.chooseAccount': '1' }));
    auth.signIn();
    expect(prompts).toEqual(['select_account']);
  });

  it('signOut drops the token, clears storage and notifies', () => {
    const st = memStorage();
    const { auth, respond } = setup(st);
    const seen: string[] = [];
    auth.subscribe((s) => seen.push(s));
    respond({ access_token: 'tok', expires_in: 3600 });
    expect(st.data.has('kakeibo.token')).toBe(true);
    auth.signOut();
    expect(auth.state()).toBe('signedOut');
    expect(auth.token()).toBeNull();
    expect(st.data.has('kakeibo.token')).toBe(false);
    expect(seen).toEqual(['active', 'signedOut']);
  });

  it('ignores a token response that arrives after signOut', () => {
    const { auth, respond } = setup(memStorage());
    auth.signIn(); // request made before signOut
    auth.signOut();
    respond({ access_token: 'late', expires_in: 3600 });
    expect(auth.state()).toBe('signedOut');
    expect(auth.token()).toBeNull();
  });

  it('accepts a response to a request made after signOut', () => {
    const { auth, respond } = setup(memStorage());
    auth.signOut();
    auth.signIn();
    respond({ access_token: 'new', expires_in: 3600 });
    expect(auth.token()).toBe('new');
  });

  it('expires after expires_in minus 60s', () => {
    const { auth, respond, advance } = setup();
    const seen: string[] = [];
    auth.subscribe((s) => seen.push(s));
    respond({ access_token: 'tok', expires_in: 3600 });
    expect(auth.state()).toBe('active');
    expect(auth.token()).toBe('tok');
    advance(3539_000);
    expect(auth.token()).toBe('tok');
    advance(1_000);
    expect(auth.token()).toBeNull();
    expect(auth.state()).toBe('expired');
    expect(seen).toEqual(['active', 'expired']);
  });

  it('markExpired makes token null; reconnect callback restores', () => {
    const { auth, respond } = setup();
    respond({ access_token: 'a', expires_in: 3600 });
    auth.markExpired();
    expect(auth.state()).toBe('expired');
    expect(auth.token()).toBeNull();
    respond({ access_token: 'b', expires_in: 3600 });
    expect(auth.token()).toBe('b');
  });

  it('error response keeps initial state signedOut and expired when expired, without throwing', () => {
    const { auth, respond } = setup();
    respond({ error: 'popup_closed' });
    expect(auth.state()).toBe('signedOut');
    respond({ access_token: 'a', expires_in: 3600 });
    auth.markExpired();
    respond({ error: 'access_denied' });
    expect(auth.state()).toBe('expired');
  });

  it('unsubscribe stops notifications', () => {
    const { auth, respond } = setup();
    const fn = vi.fn();
    const off = auth.subscribe(fn);
    off();
    respond({ access_token: 'a', expires_in: 3600 });
    expect(fn).not.toHaveBeenCalled();
  });

  it('does not store the token without storage', () => {
    const ls = vi.spyOn(Storage.prototype, 'setItem');
    const { auth, respond } = setup();
    respond({ access_token: 'secret-token', expires_in: 3600 });
    auth.markExpired();
    respond({ access_token: 'secret-token-2', expires_in: 3600 });
    expect(ls).not.toHaveBeenCalled();
    ls.mockRestore();
  });

  describe('persistence', () => {
    const T0 = 1_000_000;
    const put = (v: unknown) => memStorage({ 'kakeibo.token': typeof v === 'string' ? v : JSON.stringify(v) });

    it('writes {token, expiresAt} on every grant', () => {
      const st = memStorage();
      const { respond } = setup(st);
      respond({ access_token: 'tok', expires_in: 3600 });
      expect(JSON.parse(st.data.get('kakeibo.token')!)).toEqual({ token: 'tok', expiresAt: T0 + 3540_000 });
      respond({ access_token: 'tok2', expires_in: 3600 });
      expect(JSON.parse(st.data.get('kakeibo.token')!).token).toBe('tok2');
    });

    it('restores an unexpired token after a reload', () => {
      const st = memStorage();
      const a = setup(st);
      a.respond({ access_token: 'tok', expires_in: 3600 });
      const b = setup(st, T0 + 600_000);
      expect(b.auth.state()).toBe('active');
      expect(b.auth.token()).toBe('tok');
    });

    it('does not restore, and removes, an expired token', () => {
      const st = put({ token: 'x', expiresAt: T0 });
      const { auth } = setup(st);
      expect(auth.state()).toBe('signedOut');
      expect(st.data.has('kakeibo.token')).toBe(false);
    });

    it.each([
      ['not json', 'oops{'],
      ['null', 'null'],
      ['empty token', { token: '', expiresAt: T0 + 1000 }],
      ['non-string token', { token: 5, expiresAt: T0 + 1000 }],
      ['non-number expiresAt', { token: 'x', expiresAt: 'soon' }],
      ['missing expiresAt', { token: 'x' }],
      ['too far in the future', { token: 'x', expiresAt: T0 + 3_600_001 }],
    ])('does not restore a bad value (%s) and removes it', (_n, v) => {
      const st = put(v);
      const { auth } = setup(st);
      expect(auth.state()).toBe('signedOut');
      expect(auth.token()).toBeNull();
      expect(st.data.has('kakeibo.token')).toBe(false);
    });

    it('restores a token exactly one hour from expiry', () => {
      const { auth } = setup(put({ token: 'x', expiresAt: T0 + 3_600_000 }));
      expect(auth.state()).toBe('active');
    });

    it('removes the stored token on expiry and markExpired', () => {
      const st = memStorage();
      const { auth, respond, advance } = setup(st);
      respond({ access_token: 'a', expires_in: 3600 });
      auth.markExpired();
      expect(st.data.has('kakeibo.token')).toBe(false);
      respond({ access_token: 'b', expires_in: 3600 });
      advance(3540_000);
      expect(auth.token()).toBeNull();
      expect(st.data.has('kakeibo.token')).toBe(false);
    });

    it('keeps working in memory when storage throws', () => {
      const { auth, respond } = setup(throwing);
      expect(auth.state()).toBe('signedOut');
      respond({ access_token: 'a', expires_in: 3600 });
      expect(auth.token()).toBe('a');
      auth.markExpired();
      auth.signOut();
      expect(auth.state()).toBe('signedOut');
    });
  });
});
