import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAuth, DRIVE_FILE_SCOPE } from '../../src/google/auth';
import type { TokenResp } from '../../src/google/auth';
import { googleFetch } from '../../src/google/http';

function setup() {
  let cb: (r: TokenResp) => void = () => {};
  const auth = createAuth({
    clientId: 'c', scope: DRIVE_FILE_SCOPE,
    makeTokenClient: (c) => { cb = c; return { requestAccessToken() {} }; },
    now: () => 0,
  });
  return { auth, respond: (r: TokenResp) => cb(r) };
}
const res = (status: number) => new Response('x', { status });
const authHeader = (call: unknown[]) => new Headers((call[1] as RequestInit).headers).get('Authorization');
const tick = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => vi.unstubAllGlobals());

describe('googleFetch', () => {
  it('sends bearer token and returns the response', async () => {
    const f = vi.fn().mockResolvedValue(res(200));
    vi.stubGlobal('fetch', f);
    const { auth, respond } = setup();
    respond({ access_token: 't1', expires_in: 3600 });
    const r = await googleFetch(auth, 'https://x/y', { method: 'POST' });
    expect(r.status).toBe(200);
    expect(authHeader(f.mock.calls[0])).toBe('Bearer t1');
    expect((f.mock.calls[0][1] as RequestInit).method).toBe('POST');
  });

  it('fetch waits for reconnect and retries once', async () => {
    const f = vi.fn().mockResolvedValueOnce(res(401)).mockResolvedValueOnce(res(200));
    vi.stubGlobal('fetch', f);
    const { auth, respond } = setup();
    respond({ access_token: 'old', expires_in: 3600 });
    const p = googleFetch(auth, 'https://x/y');
    await tick();
    expect(auth.state()).toBe('expired');
    expect(f).toHaveBeenCalledTimes(1);
    auth.reconnect();
    respond({ access_token: 'new', expires_in: 3600 });
    const r = await p;
    expect(r.status).toBe(200);
    expect(f).toHaveBeenCalledTimes(2);
    expect(authHeader(f.mock.calls[0])).toBe('Bearer old');
    expect(authHeader(f.mock.calls[1])).toBe('Bearer new');
  });

  it('waits before the first request when the token is expired', async () => {
    const f = vi.fn().mockResolvedValue(res(200));
    vi.stubGlobal('fetch', f);
    const { auth, respond } = setup();
    respond({ access_token: 'old', expires_in: 3600 });
    auth.markExpired();
    const p = googleFetch(auth, 'https://x/y');
    await tick();
    expect(f).not.toHaveBeenCalled();
    respond({ access_token: 'new', expires_in: 3600 });
    await p;
    expect(f).toHaveBeenCalledTimes(1);
    expect(authHeader(f.mock.calls[0])).toBe('Bearer new');
  });

  it('returns a second 401 without looping', async () => {
    const f = vi.fn().mockResolvedValue(res(401));
    vi.stubGlobal('fetch', f);
    const { auth, respond } = setup();
    respond({ access_token: 'old', expires_in: 3600 });
    const p = googleFetch(auth, 'https://x/y');
    await tick();
    respond({ access_token: 'new', expires_in: 3600 });
    expect((await p).status).toBe(401);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('concurrent requests share one reconnect', async () => {
    const f = vi.fn().mockResolvedValueOnce(res(401)).mockResolvedValueOnce(res(401)).mockResolvedValue(res(200));
    vi.stubGlobal('fetch', f);
    const { auth, respond } = setup();
    respond({ access_token: 'old', expires_in: 3600 });
    const p1 = googleFetch(auth, 'https://x/1');
    const p2 = googleFetch(auth, 'https://x/2');
    await tick();
    respond({ access_token: 'new', expires_in: 3600 });
    expect((await p1).status).toBe(200);
    expect((await p2).status).toBe(200);
    expect(f).toHaveBeenCalledTimes(4);
  });

  it('rejects when signed out', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { auth } = setup();
    await expect(googleFetch(auth, 'https://x/y')).rejects.toThrow('サインアウトされました');
  });

  it('a late 401 for an old token does not cancel a fresh token', async () => {
    let resolveB: (r: Response) => void = () => {};
    const f = vi.fn()
      .mockResolvedValueOnce(res(401))
      .mockImplementationOnce(() => new Promise<Response>((r) => { resolveB = r; }))
      .mockResolvedValue(res(200));
    vi.stubGlobal('fetch', f);
    const { auth, respond } = setup();
    respond({ access_token: 'old', expires_in: 3600 });
    const pA = googleFetch(auth, 'https://x/a');
    const pB = googleFetch(auth, 'https://x/b');
    await tick();
    respond({ access_token: 'new', expires_in: 3600 });
    expect((await pA).status).toBe(200);
    resolveB(res(401));
    expect((await pB).status).toBe(200);
    expect(auth.state()).toBe('active');
    expect(auth.token()).toBe('new');
    expect(authHeader(f.mock.calls[3])).toBe('Bearer new');
  });

  describe('retry on 429 / 5xx', () => {
    const active = () => { const x = setup(); x.respond({ access_token: 't', expires_in: 3600 }); return x.auth; };
    const noJitter = { random: () => 1 };

    it('retries 429 with exponential backoff and returns the success', async () => {
      const f = vi.fn().mockResolvedValueOnce(res(429)).mockResolvedValueOnce(res(503)).mockResolvedValueOnce(res(200));
      vi.stubGlobal('fetch', f);
      const delays: number[] = [];
      const r = await googleFetch(active(), 'https://x/y', undefined, { sleep: async (ms) => { delays.push(ms); }, ...noJitter });
      expect(r.status).toBe(200);
      expect(f).toHaveBeenCalledTimes(3);
      expect(delays).toEqual([1000, 2000]);
    });

    it('applies jitter within 50%-100% of the backoff', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(res(500)).mockResolvedValueOnce(res(200)));
      const delays: number[] = [];
      await googleFetch(active(), 'https://x/y', undefined, { sleep: async (ms) => { delays.push(ms); }, random: () => 0 });
      expect(delays).toEqual([500]);
    });

    it('gives up after 4 attempts and returns the last response', async () => {
      const f = vi.fn().mockResolvedValue(res(429));
      vi.stubGlobal('fetch', f);
      const delays: number[] = [];
      const r = await googleFetch(active(), 'https://x/y', undefined, { sleep: async (ms) => { delays.push(ms); }, ...noJitter });
      expect(r.status).toBe(429);
      expect(f).toHaveBeenCalledTimes(4);
      expect(delays).toEqual([1000, 2000, 4000]);
    });

    it('honours Retry-After (seconds)', async () => {
      const f = vi.fn()
        .mockResolvedValueOnce(new Response('x', { status: 429, headers: { 'Retry-After': '7' } }))
        .mockResolvedValueOnce(res(200));
      vi.stubGlobal('fetch', f);
      const delays: number[] = [];
      await googleFetch(active(), 'https://x/y', undefined, { sleep: async (ms) => { delays.push(ms); }, ...noJitter });
      expect(delays).toEqual([7000]);
    });

    it('does not retry a POST on 5xx (the write may have been applied)', async () => {
      const f = vi.fn().mockResolvedValue(res(503));
      vi.stubGlobal('fetch', f);
      const r = await googleFetch(active(), 'https://x/y', { method: 'POST' }, { sleep: async () => { throw new Error('no sleep'); } });
      expect(r.status).toBe(503);
      expect(f).toHaveBeenCalledTimes(1);
    });

    it('retries a POST on 429 (rejected before processing)', async () => {
      const f = vi.fn().mockResolvedValueOnce(res(429)).mockResolvedValueOnce(res(200));
      vi.stubGlobal('fetch', f);
      const r = await googleFetch(active(), 'https://x/y', { method: 'POST' }, { sleep: async () => {}, ...noJitter });
      expect(r.status).toBe(200);
      expect(f).toHaveBeenCalledTimes(2);
    });

    it('retries GET and PUT on 503', async () => {
      for (const method of [undefined, 'GET', 'PUT']) {
        const f = vi.fn().mockResolvedValueOnce(res(503)).mockResolvedValueOnce(res(200));
        vi.stubGlobal('fetch', f);
        const r = await googleFetch(active(), 'https://x/y', method ? { method } : undefined, { sleep: async () => {}, ...noJitter });
        expect(r.status).toBe(200);
        expect(f).toHaveBeenCalledTimes(2);
      }
    });

    it('does not retry other 4xx', async () => {
      const f = vi.fn().mockResolvedValue(res(403));
      vi.stubGlobal('fetch', f);
      const r = await googleFetch(active(), 'https://x/y', undefined, { sleep: async () => { throw new Error('no sleep'); } });
      expect(r.status).toBe(403);
      expect(f).toHaveBeenCalledTimes(1);
    });
  });
});
