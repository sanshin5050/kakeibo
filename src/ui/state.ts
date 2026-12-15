import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { Group, Member } from '../domain/types';
import { randomId } from '../domain/ids';
import { nowIso } from '../domain/time';
import { createAuth, DRIVE_FILE_SCOPE, makeGisTokenClient, type Auth } from '../google/auth';
import { createKakeiboSpreadsheet, fileRole, findOwnFiles, myEmail, revokeAccess, shareWith, type FileKind } from '../google/drive';
import { googleFetch } from '../google/http';
import { pickHouseholdFile } from '../google/picker';
import { SheetsTableStore } from '../google/sheetsStore';
import { applyAssetShare } from '../store/assetShare';
import { ensureSchema } from '../store/ensureSchema';
import { HouseholdRepo, PersonalRepo, type HouseholdData, type PersonalData } from '../store/repo';
import { HOUSEHOLD_SHEETS, PERSONAL_SHEETS } from '../store/schema';
import { syncOnOpen } from '../store/sync';
import type { TableStore } from '../store/tableStore';

export interface AppServices {
  auth: Auth;
  myEmail(): Promise<string>;
  findOwnFiles(): Promise<{ id: string; kind: FileKind; name: string }[]>;
  createSpreadsheet(kind: FileKind, title: string): Promise<string>;
  pickHouseholdFile(fileIdHint?: string): Promise<string | null>;
  /** The kakeiboRole stamped on a file, or null if it is not one of this app's files. */
  fileRole(fileId: string): Promise<FileKind | null>;
  openStore(spreadsheetId: string): TableStore;
  shareWith(fileId: string, email: string, message?: string): Promise<void>;
  /** Resolves true if a permission was removed. */
  revokeAccess(fileId: string, email: string): Promise<boolean>;
  now(): string;
  /** Signs out and reloads the page. */
  logout(): void;
}

export interface AppEnv {
  [key: string]: unknown;
  VITE_GOOGLE_CLIENT_ID?: string;
  VITE_GOOGLE_API_KEY?: string;
  VITE_GOOGLE_APP_ID?: string;
}

/** Merely reading window.sessionStorage can throw (blocked storage), so guard it. */
function sessionStorageOrUndefined(): Storage | undefined {
  // Only the short-lived access token goes here (see docs/specs/2026-12-15-keep-login-design.md).
  // eslint-disable-next-line no-restricted-properties
  try { return window.sessionStorage; } catch { return undefined; }
}

/** Returns null when the operator has not configured the Google keys. Starts the GSI preload. */
export function createAppServices(env: AppEnv): AppServices | null {
  const clientId = env.VITE_GOOGLE_CLIENT_ID as string | undefined;
  const apiKey = env.VITE_GOOGLE_API_KEY as string | undefined;
  const appId = env.VITE_GOOGLE_APP_ID as string | undefined;
  if (!clientId || !apiKey || !appId) return null;
  const auth = createAuth({
    clientId,
    scope: DRIVE_FILE_SCOPE,
    makeTokenClient: (cb) => makeGisTokenClient(clientId, DRIVE_FILE_SCOPE, cb),
    now: () => Date.now(),
    storage: sessionStorageOrUndefined(),
  });
  const f = (url: string, init?: RequestInit) => googleFetch(auth, url, init);
  return {
    auth,
    myEmail: () => myEmail(f),
    findOwnFiles: () => findOwnFiles(f),
    createSpreadsheet: (kind, title) => createKakeiboSpreadsheet(f, kind, title),
    pickHouseholdFile: (hint) => {
      const token = auth.token();
      if (token === null) return Promise.reject(new Error('ログインが必要です'));
      return pickHouseholdFile(apiKey, appId, token, hint);
    },
    fileRole: (id) => fileRole(f, id),
    openStore: (id) => new SheetsTableStore(id, f),
    shareWith: (id, email, message) => shareWith(f, id, email, message),
    revokeAccess: (id, email) => revokeAccess(f, id, email),
    now: nowIso,
    // The reload wipes all in-memory data and any in-flight loads of the old account.
    logout: () => { auth.signOut(); location.reload(); },
  };
}

export type Phase = 'signedOut' | 'loading' | 'onboarding' | 'ready';

export const NOT_HOUSEHOLD_MESSAGE = '家計のファイルではありません。家計の代表から共有されたファイルを選んでください';
export const unknownEmailMessage = (email: string) =>
  `${email} は、この家計のメンバーに登録されていません。登録したアカウントでログインし直すか、家計の代表に設定 → メンバーでこのアドレスを登録してもらってください`;

export interface AppState {
  phase: Phase;
  me: Member | null;
  personal: PersonalData | null;
  household: HouseholdData | null;
  repos: { personal: PersonalRepo; household: HouseholdRepo } | null;
  error: string | null;
  /** Message to show in onboarding (e.g. unknown email). */
  notice: string | null;
  busy: boolean;
  /** Sharing balances with the household could not be updated; old shared rows may still be visible. */
  shareFailed: boolean;
  /** Resolves false when the reload failed (the data on screen may be stale). */
  reload(): Promise<boolean>;
  createHousehold(householdName: string, displayName: string): Promise<boolean>;
  joinHousehold(fileIdHint?: string): Promise<boolean>;
}

interface Loaded {
  me: Member; personal: PersonalData; household: HouseholdData;
  repos: { personal: PersonalRepo; household: HouseholdRepo };
  shareFailed: boolean;
}

type Repos = { personal: PersonalRepo; household: HouseholdRepo };

async function openPersonal(s: AppServices, personalId: string) {
  const store = s.openStore(personalId);
  await ensureSchema(store, PERSONAL_SHEETS);
  const repo = new PersonalRepo(store);
  return { repo, data: await repo.load() };
}

async function openHousehold(s: AppServices, householdId: string) {
  const store = s.openStore(householdId);
  await ensureSchema(store, HOUSEHOLD_SHEETS);
  const repo = new HouseholdRepo(store);
  return { repo, data: await repo.load() };
}

/** Runs syncOnOpen on already-loaded data, writes its results and applies them in memory (no reload). */
async function completeLoad(s: AppServices, repos: Repos, personal: PersonalData, household: HouseholdData): Promise<Loaded> {
  const memberId = personal.settings.memberId;
  let me = household.members.find((m) => m.id === memberId);
  if (!me) throw new Error('家計ファイルにあなたのメンバー情報が見つかりません');
  if (me.joinedAt === '') {
    // Backfill my first-open time, writing only my own row. It is bookkeeping: on failure keep going, retry next load.
    const mine = { ...me, joinedAt: s.now() };
    try {
      await repos.household.setJoinedAt(mine.id, mine.joinedAt);
      household = { ...household, members: household.members.map((m) => (m.id === memberId ? mine : m)) };
      me = mine;
    } catch { /* joinedAt stays '' for this session */ }
  }
  const result = syncOnOpen(memberId, personal.transactions, household.transactions);
  await repos.personal.updateTransactions(result.personalUpdates);
  await repos.personal.addTransactions(result.personalAdds);
  await repos.household.addTransactions(result.householdAdds);
  await repos.household.deleteTransactions(result.householdDeletes);
  const deleted = new Set(result.householdDeletes);
  const updated = new Map(result.personalUpdates.map((t) => [t.id, t]));
  const synced = {
    ...household,
    transactions: [
      ...household.transactions.filter((h) => !deleted.has(h.id)),
      ...result.householdAdds,
    ],
  };
  const nextPersonal = {
    ...personal,
    transactions: [...personal.transactions.map((t) => updated.get(t.id) ?? t), ...result.personalAdds],
  };
  // Balance sharing must never stop the app from opening: on failure keep going and tell the person.
  let shareFailed = false;
  let shared = synced;
  try {
    shared = await applyAssetShare(repos, memberId, nextPersonal, synced);
  } catch {
    shareFailed = true;
  }
  return { me, repos, shareFailed, personal: nextPersonal, household: shared };
}

async function loadExisting(s: AppServices, householdId: string, personalId: string): Promise<Loaded> {
  const p = await openPersonal(s, personalId);
  const h = await openHousehold(s, householdId);
  return completeLoad(s, { personal: p.repo, household: h.repo }, p.data, h.data);
}

export function useAppState(s: AppServices): AppState {
  const [phase, setPhase] = useState<Phase>('signedOut');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = useRef<{ householdId: string; personalId: string } | null>(null);
  const started = useRef(false);

  /** Runs fn; resolves true on success, false when it threw (the error is shown). */
  const guard = useCallback(async (fn: () => Promise<void>): Promise<boolean> => {
    setBusy(true);
    try { await fn(); return true; } catch (e) { setError(e instanceof Error ? e.message : String(e)); return false; } finally { setBusy(false); }
  }, []);

  const finish = useCallback(async (householdId: string, personalId: string) => {
    const next = await loadExisting(s, householdId, personalId);
    ids.current = { householdId, personalId };
    setLoaded(next);
    setPhase('ready');
  }, [s]);

  const start = useCallback(() => guard(async () => {
    setPhase('loading');
    setNotice(null);
    let skippedBroken = false;
    // findOwnFiles lists in Drive's order; the first personal file is used.
    const files = await s.findOwnFiles();
    // Skip incomplete personal files (left behind by an interrupted onboarding).
    for (const f of files.filter((x) => x.kind === 'personal')) {
      const p = await openPersonal(s, f.id);
      const { householdId, memberId } = p.data.settings;
      if (householdId && memberId) {
        // Complete only if the household lists this member (else onboarding was interrupted).
        let h: Awaited<ReturnType<typeof openHousehold>>;
        try {
          h = await openHousehold(s, householdId);
        } catch (e) {
          // Gone or no longer shared with me (e.g. removed as a member): skip this personal file.
          // Other errors (network, quota) still surface, so a transient failure never leads to a duplicate household.
          if (!/\b(403|404)\b/.test(e instanceof Error ? e.message : '')) throw e;
          skippedBroken = true;
          continue;
        }
        if (!h.data.members.some((m) => m.id === memberId)) continue;
        const next = await completeLoad(s, { personal: p.repo, household: h.repo }, p.data, h.data);
        ids.current = { householdId, personalId: f.id };
        setLoaded(next);
        setPhase('ready');
        return;
      }
    }
    if (skippedBroken) setNotice('以前の家計ファイルを開けませんでした。メンバーから外された可能性があります。新しく家計を作るか、招待されたファイルで参加してください');
    setPhase('onboarding');
  }), [s, guard, finish]);

  useEffect(() => {
    const check = () => {
      if (s.auth.state() === 'active' && !started.current) { started.current = true; void start(); }
      if (s.auth.state() === 'signedOut') { started.current = false; setPhase('signedOut'); setLoaded(null); }
    };
    check();
    return s.auth.subscribe(check);
  }, [s, start]);

  const reload = useCallback(() => guard(async () => {
    setError(null);
    if (ids.current) await finish(ids.current.householdId, ids.current.personalId);
    else { started.current = true; await start(); }
  }), [guard, finish, start]);

  const createHousehold = useCallback((householdName: string, displayName: string) => guard(async () => {
    setNotice(null);
    const email = await s.myEmail();
    const hid = await s.createSpreadsheet('household', `家計簿（家計）- ${householdName}`);
    const pid = await s.createSpreadsheet('personal', `家計簿（個人）- ${displayName}`);
    const hStore = s.openStore(hid);
    const pStore = s.openStore(pid);
    await ensureSchema(hStore, HOUSEHOLD_SHEETS);
    await ensureSchema(pStore, PERSONAL_SHEETS);
    const repos = { household: new HouseholdRepo(hStore), personal: new PersonalRepo(pStore) };
    const group: Group = { id: randomId('g_'), name: displayName };
    const member: Member = { id: randomId('m_'), name: displayName, email, groupId: group.id, joinedAt: s.now() };
    // Personal settings first: a file without them is skipped on the next start.
    await repos.personal.saveSettings({ householdId: hid, memberId: member.id });
    // Household settings before members: a member row never exists without the settings.
    await repos.household.saveSettings({ householdName, defaultGroupId: group.id, ownerMemberId: member.id });
    await repos.household.saveGroups([group]);
    await repos.household.saveMembers([member]);
    await finish(hid, pid);
  }), [s, guard, finish]);

  const joinHousehold = useCallback((fileIdHint?: string) => guard(async () => {
    setNotice(null);
    const hid = await s.pickHouseholdFile(fileIdHint);
    if (!hid) return;
    // Never write into a file that is not a household file (the user may have picked any spreadsheet).
    if ((await s.fileRole(hid)) !== 'household') { setNotice(NOT_HOUSEHOLD_MESSAGE); return; }
    const hStore = s.openStore(hid);
    await ensureSchema(hStore, HOUSEHOLD_SHEETS);
    const rawEmail = await s.myEmail();
    const email = rawEmail.toLowerCase();
    const members = (await new HouseholdRepo(hStore).load()).members;
    const me = members.find((m) => m.email.toLowerCase() === email);
    if (!me) { setNotice(unknownEmailMessage(rawEmail)); return; }
    const pid = await s.createSpreadsheet('personal', `家計簿（個人）- ${me.name}`);
    const pStore = s.openStore(pid);
    await ensureSchema(pStore, PERSONAL_SHEETS);
    await new PersonalRepo(pStore).saveSettings({ householdId: hid, memberId: me.id });
    await finish(hid, pid);
  }), [s, guard, finish]);

  return {
    phase, me: loaded?.me ?? null, personal: loaded?.personal ?? null, household: loaded?.household ?? null,
    repos: loaded?.repos ?? null, error, notice, busy, shareFailed: loaded?.shareFailed ?? false, reload, createHousehold, joinHousehold,
  };
}
