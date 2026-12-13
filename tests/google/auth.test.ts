import { describe, expect, it, vi } from 'vitest';
import { createAuth, DRIVE_FILE_SCOPE } from '../../src/google/auth';
import type { TokenResp } from '../../src/google/auth';

function setup() {
  let cb: (r: TokenResp) => void = () => {};
  const prompts: Array<string | undefined> = [];
  let t = 1_000_000;
  const auth = createAuth({
    clientId: 'cid',
    scope: DRIVE_FILE_SCOPE,
    makeTokenClient: (c) => {
      cb = c;
      return { requestAccessToken: (o) => { prompts.push(o?.prompt); } };
    },
    now: () => t,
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

  it('signIn uses consent prompt, reconnect uses empty prompt', () => {
    const { auth, prompts } = setup();
    auth.signIn();
    auth.reconnect();
    expect(prompts).toEqual(['consent', '']);
  });

  it('asks for consent only until the first grant in a session', () => {
    const { auth, prompts, respond } = setup();
    auth.signIn();
    respond({ error: 'popup_closed' }); // nothing granted yet
    auth.signIn();
    respond({ access_token: 't1', expires_in: 3600 });
    auth.signIn();
    auth.reconnect();
    expect(prompts).toEqual(['consent', 'consent', '', '']);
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

  it('does not store token in web storage', () => {
    const ls = vi.spyOn(Storage.prototype, 'setItem');
    const { auth, respond } = setup();
    respond({ access_token: 'secret-token', expires_in: 3600 });
    auth.markExpired();
    respond({ access_token: 'secret-token-2', expires_in: 3600 });
    expect(ls).not.toHaveBeenCalled();
    ls.mockRestore();
  });
});
