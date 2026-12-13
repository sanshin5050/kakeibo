import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { Group, Member } from '../domain/types';
import { nowIso } from '../domain/time';
import { createAuth, DRIVE_FILE_SCOPE, makeGisTokenClient, type Auth } from '../google/auth';
import { createKakeiboSpreadsheet, findOwnFiles, myEmail, shareWith, type FileKind } from '../google/drive';
import { googleFetch } from '../google/http';
import { pickHouseholdFile } from '../google/picker';
import { SheetsTableStore } from '../google/sheetsStore';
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
  pickHouseholdFile(): Promise<string | null>;
  openStore(spreadsheetId: string): TableStore;
  shareWith(fileId: string, email: string): Promise<void>;
  now(): string;
}

export interface AppEnv {
  [key: string]: unknown;
  VITE_GOOGLE_CLIENT_ID?: string;
  VITE_GOOGLE_API_KEY?: string;
  VITE_GOOGLE_APP_ID?: string;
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
  });
  const f = (url: string, init?: RequestInit) => googleFetch(auth, url, init);
  return {
    auth,
    myEmail: () => myEmail(f),
    findOwnFiles: () => findOwnFiles(f),
    createSpreadsheet: (kind, title) => createKakeiboSpreadsheet(f, kind, title),
    pickHouseholdFile: () => {
      const token = auth.token();
      if (token === null) return Promise.reject(new Error('ログインが必要です'));
      return pickHouseholdFile(apiKey, appId, token);
    },
    openStore: (id) => new SheetsTableStore(id, f),
    shareWith: (id, email) => shareWith(f, id, email),
    now: nowIso,
  };
}

export type Phase = 'signedOut' | 'loading' | 'onboarding' | 'ready';

export const UNKNOWN_EMAIL_MESSAGE = '家計の代表に、設定画面であなたのメールアドレスを登録してもらってください';

function randomId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return prefix + Array.from(bytes, (b) => (b % 36).toString(36)).join('');
}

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
  reload(): Promise<void>;
  createHousehold(householdName: string, displayName: string): Promise<void>;
  joinHousehold(): Promise<void>;
}

interface Loaded {
  me: Member; personal: PersonalData; household: HouseholdData;
  repos: { personal: PersonalRepo; household: HouseholdRepo };
}

async function openBoth(s: AppServices, householdId: string, personalId: string) {
  const hStore = s.openStore(householdId);
  const pStore = s.openStore(personalId);
  await ensureSchema(hStore, HOUSEHOLD_SHEETS);
  await ensureSchema(pStore, PERSONAL_SHEETS);
  return { household: new HouseholdRepo(hStore), personal: new PersonalRepo(pStore) };
}

async function loadExisting(s: AppServices, householdId: string, personalId: string): Promise<Loaded> {
  const repos = await openBoth(s, householdId, personalId);
  let [personal, household] = [await repos.personal.load(), await repos.household.load()];
  const memberId = personal.settings.memberId;
  const me = household.members.find((m) => m.id === memberId);
  if (!me) throw new Error('家計ファイルにあなたのメンバー情報が見つかりません');
  const result = syncOnOpen(memberId, personal.transactions, household.transactions);
  await repos.personal.updateTransactions(result.personalUpdates);
  await repos.personal.addTransactions(result.personalAdds);
  await repos.household.addTransactions(result.householdAdds);
  if (result.personalUpdates.length + result.personalAdds.length + result.householdAdds.length > 0) {
    [personal, household] = [await repos.personal.load(), await repos.household.load()];
  }
  return { me, personal, household, repos };
}

export function useAppState(s: AppServices): AppState {
  const [phase, setPhase] = useState<Phase>('signedOut');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = useRef<{ householdId: string; personalId: string } | null>(null);
  const started = useRef(false);

  const guard = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }, []);

  const finish = useCallback(async (householdId: string, personalId: string) => {
    ids.current = { householdId, personalId };
    setLoaded(await loadExisting(s, householdId, personalId));
    setPhase('ready');
  }, [s]);

  const start = useCallback(() => guard(async () => {
    setPhase('loading');
    // findOwnFiles lists in Drive's order; the first personal file is used.
    const files = await s.findOwnFiles();
    // Skip incomplete personal files (left behind by an interrupted onboarding).
    for (const f of files.filter((x) => x.kind === 'personal')) {
      const store = s.openStore(f.id);
      await ensureSchema(store, PERSONAL_SHEETS);
      const settings = (await new PersonalRepo(store).load()).settings;
      if (settings.householdId && settings.memberId) {
        // Complete only if the household lists this member (else onboarding was interrupted).
        const hStore = s.openStore(settings.householdId);
        await ensureSchema(hStore, HOUSEHOLD_SHEETS);
        const members = (await new HouseholdRepo(hStore).load()).members;
        if (!members.some((m) => m.id === settings.memberId)) continue;
        await finish(settings.householdId, f.id);
        return;
      }
    }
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
    const repos = await openBoth(s, hid, pid);
    const group: Group = { id: randomId('g_'), name: displayName };
    const member: Member = { id: randomId('m_'), name: displayName, email, groupId: group.id };
    // Personal settings first: a file without them is skipped on the next start.
    await repos.personal.saveSettings({ householdId: hid, memberId: member.id });
    // Household settings before members: a member row never exists without the settings.
    await repos.household.saveSettings({ householdName, defaultGroupId: group.id });
    await repos.household.saveGroups([group]);
    await repos.household.saveMembers([member]);
    await finish(hid, pid);
  }), [s, guard, finish]);

  const joinHousehold = useCallback(() => guard(async () => {
    setNotice(null);
    const hid = await s.pickHouseholdFile();
    if (!hid) return;
    const hStore = s.openStore(hid);
    await ensureSchema(hStore, HOUSEHOLD_SHEETS);
    const email = (await s.myEmail()).toLowerCase();
    const members = (await new HouseholdRepo(hStore).load()).members;
    const me = members.find((m) => m.email.toLowerCase() === email);
    if (!me) { setNotice(UNKNOWN_EMAIL_MESSAGE); return; }
    const pid = await s.createSpreadsheet('personal', `家計簿（個人）- ${me.name}`);
    const pStore = s.openStore(pid);
    await ensureSchema(pStore, PERSONAL_SHEETS);
    await new PersonalRepo(pStore).saveSettings({ householdId: hid, memberId: me.id });
    await finish(hid, pid);
  }), [s, guard, finish]);

  return {
    phase, me: loaded?.me ?? null, personal: loaded?.personal ?? null, household: loaded?.household ?? null,
    repos: loaded?.repos ?? null, error, notice, busy, reload, createHousehold, joinHousehold,
  };
}
