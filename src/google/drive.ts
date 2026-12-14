type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;
export type FileKind = 'household' | 'personal';

const FILES = 'https://www.googleapis.com/drive/v3/files';

async function check(res: Response): Promise<void> {
  if (res.ok) return;
  let msg = '';
  try { msg = ((await res.json()) as { error?: { message?: string } }).error?.message ?? ''; } catch { /* not JSON */ }
  throw new Error(`Drive API error ${res.status}: ${msg}`);
}

async function request<T>(fetchFn: FetchFn, url: string, body?: unknown): Promise<T> {
  const init: RequestInit = body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
  const res = await fetchFn(url, init);
  await check(res);
  return (await res.json()) as T;
}

export async function createKakeiboSpreadsheet(fetchFn: FetchFn, kind: FileKind, title: string): Promise<string> {
  const data = await request<{ id: string }>(fetchFn, FILES, {
    name: title,
    mimeType: 'application/vnd.google-apps.spreadsheet',
    appProperties: { kakeiboRole: kind },
  });
  return data.id;
}

export async function findOwnFiles(fetchFn: FetchFn): Promise<{ id: string; kind: FileKind; name: string }[]> {
  const role = (v: FileKind) => `appProperties has { key='kakeiboRole' and value='${v}' }`;
  const q = `(${role('household')} or ${role('personal')}) and trashed=false`;
  const params = new URLSearchParams({ q, fields: 'files(id,name,appProperties)' });
  const data = await request<{ files?: { id: string; name: string; appProperties?: Record<string, string> }[] }>(fetchFn, `${FILES}?${params}`);
  const out: { id: string; kind: FileKind; name: string }[] = [];
  for (const f of data.files ?? []) {
    const kind = f.appProperties?.kakeiboRole;
    if (kind === 'household' || kind === 'personal') out.push({ id: f.id, kind, name: f.name });
  }
  return out;
}

/** The kakeiboRole this app stamped on a file, or null for any other file. Works for picked files under drive.file. */
export async function fileRole(fetchFn: FetchFn, fileId: string): Promise<FileKind | null> {
  const data = await request<{ appProperties?: Record<string, string> }>(
    fetchFn, `${FILES}/${encodeURIComponent(fileId)}?fields=appProperties`);
  const role = data.appProperties?.kakeiboRole;
  return role === 'household' || role === 'personal' ? role : null;
}

export async function shareWith(fetchFn: FetchFn, fileId: string, email: string, message?: string): Promise<void> {
  const extra = message ? `&emailMessage=${encodeURIComponent(message)}` : '';
  await request(
    fetchFn,
    `${FILES}/${encodeURIComponent(fileId)}/permissions?sendNotificationEmail=true${extra}`,
    { role: 'writer', type: 'user', emailAddress: email },
  );
}

/** Removes every non-owner permission for the email. Resolves true if at least one was deleted. */
export async function revokeAccess(fetchFn: FetchFn, fileId: string, email: string): Promise<boolean> {
  const base = `${FILES}/${encodeURIComponent(fileId)}/permissions`;
  const data = await request<{ permissions?: { id: string; emailAddress?: string; role?: string }[] }>(
    fetchFn, `${base}?fields=permissions(id,emailAddress,role)`);
  const target = email.toLowerCase();
  const hits = (data.permissions ?? []).filter(
    (p) => p.role !== 'owner' && p.emailAddress?.toLowerCase() === target);
  for (const p of hits) {
    const del = await fetchFn(`${base}/${encodeURIComponent(p.id)}`, { method: 'DELETE' }); // 204, no body
    if (del.status !== 404) await check(del); // already gone counts as removed
  }
  return hits.length > 0;
}

/** The signed-in user's email. Works under drive.file (no extra scope). */
export async function myEmail(fetchFn: FetchFn): Promise<string> {
  const data = await request<{ user?: { emailAddress?: string } }>(
    fetchFn,
    'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)',
  );
  const email = data.user?.emailAddress;
  if (!email) throw new Error('メールアドレスを取得できませんでした');
  return email;
}
