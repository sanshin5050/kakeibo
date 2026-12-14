import { describe, expect, it } from 'vitest';
import { createKakeiboSpreadsheet, fileRole, findOwnFiles, myEmail, revokeAccess, shareWith } from '../../src/google/drive';

function recorder(reply: unknown, status = 200) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchFn = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(reply), { status });
  };
  return { calls, fetchFn };
}

describe('drive', () => {
  it('createKakeiboSpreadsheet creates a tagged spreadsheet and returns its id', async () => {
    const r = recorder({ id: 'F1' });
    const id = await createKakeiboSpreadsheet(r.fetchFn, 'household', '家計');
    expect(id).toBe('F1');
    expect(r.calls[0].url).toBe('https://www.googleapis.com/drive/v3/files');
    expect(r.calls[0].init?.method).toBe('POST');
    expect(JSON.parse(r.calls[0].init?.body as string)).toEqual({
      name: '家計',
      mimeType: 'application/vnd.google-apps.spreadsheet',
      appProperties: { kakeiboRole: 'household' },
    });
  });

  it('findOwnFiles queries by role, excludes trash, and maps results', async () => {
    const r = recorder({ files: [
      { id: 'a', name: 'H', appProperties: { kakeiboRole: 'household' } },
      { id: 'b', name: 'P', appProperties: { kakeiboRole: 'personal' } },
      { id: 'c', name: 'X', appProperties: { kakeiboRole: 'other' } },
    ] });
    const files = await findOwnFiles(r.fetchFn);
    expect(files).toEqual([
      { id: 'a', kind: 'household', name: 'H' },
      { id: 'b', kind: 'personal', name: 'P' },
    ]);
    const q = new URL(r.calls[0].url).searchParams;
    expect(q.get('q')).toBe(
      "(appProperties has { key='kakeiboRole' and value='household' } or appProperties has { key='kakeiboRole' and value='personal' }) and trashed=false",
    );
    expect(q.get('fields')).toBe('files(id,name,appProperties)');
  });

  it('shareWith grants writer with a notification email', async () => {
    const r = recorder({});
    await shareWith(r.fetchFn, 'F1', 'a@example.com');
    const u = new URL(r.calls[0].url);
    expect(u.pathname).toBe('/drive/v3/files/F1/permissions');
    expect(u.searchParams.get('sendNotificationEmail')).toBe('true');
    expect(JSON.parse(r.calls[0].init?.body as string)).toEqual({ role: 'writer', type: 'user', emailAddress: 'a@example.com' });
  });

  it('throws with status and message on failure', async () => {
    const r = recorder({ error: { message: 'nope' } }, 403);
    await expect(shareWith(r.fetchFn, 'F1', 'a@example.com')).rejects.toThrow(/403.*nope/);
  });
});

describe('myEmail', () => {
  it('reads the signed-in user email from Drive about', async () => {
    const r = recorder({ user: { emailAddress: 'me@example.com' } });
    expect(await myEmail(r.fetchFn)).toBe('me@example.com');
    const u = new URL(r.calls[0].url);
    expect(u.origin + u.pathname).toBe('https://www.googleapis.com/drive/v3/about');
    expect(u.searchParams.get('fields')).toBe('user(emailAddress)');
  });

  it('fileRole reads the kakeiboRole appProperty of a file', async () => {
    const r = recorder({ appProperties: { kakeiboRole: 'household' } });
    expect(await fileRole(r.fetchFn, 'F 1')).toBe('household');
    expect(r.calls[0].url).toBe('https://www.googleapis.com/drive/v3/files/F%201?fields=appProperties');
    expect(await fileRole(recorder({}).fetchFn, 'F2')).toBeNull();
    expect(await fileRole(recorder({ appProperties: { kakeiboRole: 'x' } }).fetchFn, 'F2')).toBeNull();
  });
});

describe('shareWith message and revokeAccess', () => {
  it('shareWith puts an encoded emailMessage in the URL only when given', async () => {
    const r = recorder({});
    await shareWith(r.fetchFn, 'F1', 'a@example.com', 'こんにちは https://x.example/?a=1&b=2');
    const u = new URL(r.calls[0].url);
    expect(u.searchParams.get('sendNotificationEmail')).toBe('true');
    expect(u.searchParams.get('emailMessage')).toBe('こんにちは https://x.example/?a=1&b=2');
    expect(r.calls[0].url).toContain('emailMessage=' + encodeURIComponent('こんにちは https://x.example/?a=1&b=2'));
    const r2 = recorder({});
    await shareWith(r2.fetchFn, 'F1', 'a@example.com');
    expect(new URL(r2.calls[0].url).searchParams.has('emailMessage')).toBe(false);
  });

  function permFetch(perms: unknown, listStatus = 200) {
    const calls: { url: string; method: string }[] = [];
    const fetchFn = async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ url, method });
      if (method === 'DELETE') return new Response(null, { status: 204 });
      return new Response(JSON.stringify(perms), { status: listStatus });
    };
    return { calls, fetchFn };
  }

  it('revokeAccess deletes the matching writer permission case-insensitively', async () => {
    const r = permFetch({ permissions: [
      { id: 'p1', emailAddress: 'Owner@Example.com', role: 'owner' },
      { id: 'p2', emailAddress: 'Taro@Example.com', role: 'writer' },
    ] });
    expect(await revokeAccess(r.fetchFn, 'F1', 'taro@example.com')).toBe(true);
    expect(r.calls[0].url).toBe('https://www.googleapis.com/drive/v3/files/F1/permissions?fields=permissions(id,emailAddress,role)');
    const dels = r.calls.filter((c) => c.method === 'DELETE');
    expect(dels.map((d) => d.url)).toEqual(['https://www.googleapis.com/drive/v3/files/F1/permissions/p2']);
  });

  it('revokeAccess never deletes the owner', async () => {
    const r = permFetch({ permissions: [{ id: 'p1', emailAddress: 'owner@example.com', role: 'owner' }] });
    expect(await revokeAccess(r.fetchFn, 'F1', 'owner@example.com')).toBe(false);
    expect(r.calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('revokeAccess returns false without DELETE when nothing matches', async () => {
    const r = permFetch({ permissions: [{ id: 'p2', emailAddress: 'x@example.com', role: 'writer' }] });
    expect(await revokeAccess(r.fetchFn, 'F1', 'y@example.com')).toBe(false);
    expect(r.calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(await revokeAccess(permFetch({}).fetchFn, 'F1', 'y@example.com')).toBe(false);
  });

  it('revokeAccess treats a 404 on DELETE as already removed', async () => {
    const fetchFn = async (_u: string, init?: RequestInit) =>
      init?.method === 'DELETE'
        ? new Response('{}', { status: 404 })
        : new Response(JSON.stringify({ permissions: [{ id: 'p2', emailAddress: 'a@example.com', role: 'writer' }] }));
    expect(await revokeAccess(fetchFn, 'F1', 'a@example.com')).toBe(true);
  });

  it('revokeAccess throws on a non-OK list response', async () => {
    const r = permFetch({ error: { message: 'denied' } }, 403);
    await expect(revokeAccess(r.fetchFn, 'F1', 'a@example.com')).rejects.toThrow(/403.*denied/);
  });
});
