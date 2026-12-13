import { describe, expect, it } from 'vitest';
import { createKakeiboSpreadsheet, fileRole, findOwnFiles, myEmail, shareWith } from '../../src/google/drive';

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
