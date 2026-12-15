import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/ui/App';
import type { AppServices } from '../../src/ui/state';
import type { Auth, AuthState } from '../../src/google/auth';
import type { FileKind } from '../../src/google/drive';
import { MemoryTableStore } from '../../src/store/memoryStore';
import { HOUSEHOLD_SHEETS, PERSONAL_SHEETS } from '../../src/store/schema';
import { ensureSchema } from '../../src/store/ensureSchema';
import { HouseholdRepo, PersonalRepo } from '../../src/store/repo';
import type { Transaction } from '../../src/domain/types';
import { toHousehold } from '../../src/store/sync';

function fakeAuth(): Auth {
  let state: AuthState = 'signedOut';
  const subs = new Set<(s: AuthState) => void>();
  const set = (s: AuthState) => { state = s; subs.forEach((f) => f(s)); };
  return {
    state: () => state,
    subscribe: (f) => { subs.add(f); return () => { subs.delete(f); }; },
    signIn: () => set('active'),
    reconnect: () => set('active'),
    token: () => 't',
    markExpired: () => set('expired'), signOut: () => set('signedOut'),
  };
}

function fakeServices(email = 'me@example.com') {
  const stores = new Map<string, MemoryTableStore>();
  const files: { id: string; kind: FileKind; name: string }[] = [];
  const shared: string[] = [];
  let picked: string | null = null;
  const hints: (string | undefined)[] = [];
  let n = 0;
  const services: AppServices = {
    auth: fakeAuth(),
    myEmail: async () => email,
    findOwnFiles: async () => files,
    createSpreadsheet: async (kind, title) => {
      const id = `F${++n}`;
      stores.set(id, new MemoryTableStore());
      files.push({ id, kind, name: title });
      return id;
    },
    pickHouseholdFile: async (hint) => { hints.push(hint); return picked; },
    fileRole: async (id) => files.find((x) => x.id === id)?.kind ?? null,
    openStore: (id) => stores.get(id) as MemoryTableStore,
    shareWith: async (id) => { shared.push(id); },
    revokeAccess: async () => true,
    now: () => '2026-12-13T00:00:00.000Z',
    logout: vi.fn(),
  };
  return { services, stores, files, setPicked: (id: string | null) => { picked = id; }, shared, hints };
}

const signIn = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
  await screen.findByRole('button', { name: '家計を作る' });
};

afterEach(cleanup);

describe('onboarding', () => {
  it('create household creates both files and member', async () => {
    const f = fakeServices();
    render(<App services={f.services} />);
    await signIn();
    fireEvent.click(screen.getByRole('button', { name: '家計を作る' }));
    fireEvent.input(screen.getByLabelText('世帯名'), { target: { value: '田中家' } });
    fireEvent.input(screen.getByLabelText('あなたの表示名'), { target: { value: 'はな' } });
    fireEvent.click(screen.getByRole('button', { name: '作成する' }));
    await screen.findByText(/田中家/);
    expect(f.files.map((x) => [x.kind, x.name])).toEqual([
      ['household', '家計簿（家計）- 田中家'],
      ['personal', '家計簿（個人）- はな'],
    ]);
    const hh = await new HouseholdRepo(f.stores.get('F1')!).load();
    expect(hh.members).toHaveLength(1);
    expect(hh.members[0]).toMatchObject({ name: 'はな', email: 'me@example.com' });
    expect(hh.members[0].id).toMatch(/^m_[0-9a-z]{8}$/);
    expect(hh.groups).toEqual([{ id: hh.members[0].groupId, name: 'はな' }]);
    expect(hh.groups[0].id).toMatch(/^g_[0-9a-z]{8}$/);
    expect(hh.settings).toMatchObject({ householdName: '田中家', defaultGroupId: hh.groups[0].id, ownerMemberId: hh.members[0].id });
    const p = await new PersonalRepo(f.stores.get('F2')!).load();
    expect(p.settings).toMatchObject({ householdId: 'F1', memberId: hh.members[0].id });
    expect(screen.getByText(/田中家 \/ はな/)).toBeTruthy();
  });

  it('join household rejects unknown email', async () => {
    const f = fakeServices('stranger@example.com');
    const hid = await f.services.createSpreadsheet('household', 'H');
    const store = f.stores.get(hid)!;
    await ensureSchema(store, HOUSEHOLD_SHEETS);
    await new HouseholdRepo(store).saveMembers([{ id: 'm_1', name: 'はな', email: 'me@example.com', groupId: 'g_1', joinedAt: '' }]);
    f.setPicked(hid);
    render(<App services={f.services} />);
    await signIn();
    fireEvent.click(screen.getByRole('button', { name: '家計に参加する' }));
    await screen.findByText(/stranger@example\.com は、この家計のメンバーに登録されていません/);
    expect(f.files.filter((x) => x.kind === 'personal')).toHaveLength(0);
  });

  it('join refuses a picked file that is not a household file and writes nothing to it', async () => {
    const f = fakeServices();
    const other = 'UNRELATED';
    f.stores.set(other, new MemoryTableStore()); // a spreadsheet this app never created
    f.setPicked(other);
    render(<App services={f.services} />);
    await signIn();
    fireEvent.click(screen.getByRole('button', { name: '家計に参加する' }));
    await screen.findByText('家計のファイルではありません。家計の代表から共有されたファイルを選んでください');
    expect(await f.stores.get(other)!.listSheets()).toEqual([]);
    expect(f.files).toEqual([]);
  });

  it('join household creates personal file for a matching email (case-insensitive)', async () => {
    const f = fakeServices('Me@Example.com');
    const hid = await f.services.createSpreadsheet('household', 'H');
    const store = f.stores.get(hid)!;
    await ensureSchema(store, HOUSEHOLD_SHEETS);
    await new HouseholdRepo(store).saveMembers([{ id: 'm_1', name: 'はな', email: 'me@example.com', groupId: 'g_1', joinedAt: '' }]);
    await new HouseholdRepo(store).saveSettings({ householdName: '田中家' });
    f.setPicked(hid);
    render(<App services={f.services} />);
    await signIn();
    fireEvent.click(screen.getByRole('button', { name: '家計に参加する' }));
    await screen.findByText(/田中家/);
    const personal = f.files.find((x) => x.kind === 'personal')!;
    const p = await new PersonalRepo(f.stores.get(personal.id)!).load();
    expect(p.settings).toMatchObject({ householdId: hid, memberId: 'm_1' });
  });

  it('existing user goes straight to ready and runs sync', async () => {
    const f = fakeServices();
    const hid = await f.services.createSpreadsheet('household', 'H');
    const pid = await f.services.createSpreadsheet('personal', 'P');
    const hs = f.stores.get(hid)!; const ps = f.stores.get(pid)!;
    await ensureSchema(hs, HOUSEHOLD_SHEETS); await ensureSchema(ps, PERSONAL_SHEETS);
    const hr = new HouseholdRepo(hs); const pr = new PersonalRepo(ps);
    await hr.saveMembers([{ id: 'm_1', name: 'はな', email: 'me@example.com', groupId: 'g_1', joinedAt: '' }]);
    await hr.saveSettings({ householdName: '田中家' });
    await pr.saveSettings({ householdId: hid, memberId: 'm_1' });
    const tx: Transaction = {
      id: '20261201-0001', date: '2026-12-01', month: '2026-12', amount: -500, accountId: 'a', payerId: 'm_1',
      merchantRaw: 'x', merchant: 'x', major: '食費', minor: '', kind: 'expense', household: true,
      status: 'confirmed', classifiedBy: 'manual', source: 's', sourceRef: '1', dedupKey: 'k', memo: '',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    await pr.addTransactions([tx]);
    render(<App services={f.services} />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText(/田中家/);
    expect(screen.queryByRole('button', { name: '家計を作る' })).toBeNull();
    await waitFor(async () => {
      expect((await hr.load()).transactions.map((t) => t.id)).toEqual(['20261201-0001']);
    });
  });

  it('startup deletes own household rows whose personal row is no longer an expense', async () => {
    const f = fakeServices();
    const hid = await f.services.createSpreadsheet('household', 'H');
    const pid = await f.services.createSpreadsheet('personal', 'P');
    const hs = f.stores.get(hid)!; const ps = f.stores.get(pid)!;
    await ensureSchema(hs, HOUSEHOLD_SHEETS); await ensureSchema(ps, PERSONAL_SHEETS);
    const hr = new HouseholdRepo(hs); const pr = new PersonalRepo(ps);
    await hr.saveMembers([{ id: 'm_1', name: 'はな', email: 'me@example.com', groupId: 'g_1', joinedAt: '' }]);
    await hr.saveSettings({ householdName: '田中家' });
    await pr.saveSettings({ householdId: hid, memberId: 'm_1' });
    const tx: Transaction = {
      id: 'm_1-20261201-0001', date: '2026-12-01', month: '2026-12', amount: -500, accountId: 'a', payerId: 'm_1',
      merchantRaw: 'x', merchant: 'x', major: '食費', minor: '', kind: 'transfer', household: false,
      status: 'confirmed', classifiedBy: 'manual', source: 's', sourceRef: '1', dedupKey: 'k', memo: '',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    await pr.addTransactions([tx]);
    await hr.addTransactions([{ ...toHousehold(tx, 'm_1', 'm_1') }]);
    render(<App services={f.services} />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText(/田中家/);
    await waitFor(async () => expect((await hr.load()).transactions).toEqual([]));
  });

  it('shows the error and a reload button when startup throws', async () => {
    const f = fakeServices();
    f.services.findOwnFiles = async () => { throw new Error('boom'); };
    render(<App services={f.services} />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText(/boom/);
    expect(screen.getByRole('button', { name: '再読み込み' })).toBeTruthy();
  });

  it('shows a configuration message without services', () => {
    render(<App services={null} />);
    expect(screen.getByText(/VITE_GOOGLE_CLIENT_ID/)).toBeTruthy();
  });

  it('recovers: an incomplete personal file is skipped and onboarding is offered again', async () => {
    const f = fakeServices();
    const pid = await f.services.createSpreadsheet('personal', 'P');
    await ensureSchema(f.stores.get(pid)!, PERSONAL_SHEETS);
    render(<App services={f.services} />);
    await signIn();
    expect(screen.getByRole('button', { name: '家計に参加する' })).toBeTruthy();
  });

  it('a failed create leaves no stuck state on restart', async () => {
    const f = fakeServices();
    const open = f.services.openStore;
    f.services.openStore = (id) => {
      const st = open(id);
      if (id === 'F2') st.append = async () => { throw new Error('write failed'); };
      return st;
    };
    render(<App services={f.services} />);
    await signIn();
    fireEvent.click(screen.getByRole('button', { name: '家計を作る' }));
    fireEvent.input(screen.getByLabelText('世帯名'), { target: { value: '田中家' } });
    fireEvent.input(screen.getByLabelText('あなたの表示名'), { target: { value: 'はな' } });
    fireEvent.click(screen.getByRole('button', { name: '作成する' }));
    await screen.findByText(/write failed/);
    cleanup();
    f.services.openStore = open;
    delete (f.stores.get('F2') as Partial<MemoryTableStore>).append; // heal the injected fault
    render(<App services={f.services} />); // auth is still active: startup runs again
    await screen.findByRole('button', { name: '家計を作る' });
  });

  it('picks the complete personal file even when an incomplete one is listed first', async () => {
    const f = fakeServices();
    const hid = await f.services.createSpreadsheet('household', 'H');
    const bad = await f.services.createSpreadsheet('personal', 'bad');
    const good = await f.services.createSpreadsheet('personal', 'good');
    await ensureSchema(f.stores.get(hid)!, HOUSEHOLD_SHEETS);
    await ensureSchema(f.stores.get(bad)!, PERSONAL_SHEETS);
    await ensureSchema(f.stores.get(good)!, PERSONAL_SHEETS);
    const hr = new HouseholdRepo(f.stores.get(hid)!);
    await hr.saveMembers([{ id: 'm_1', name: 'はな', email: 'me@example.com', groupId: 'g_1', joinedAt: '' }]);
    await hr.saveSettings({ householdName: '田中家' });
    await new PersonalRepo(f.stores.get(good)!).saveSettings({ householdId: hid, memberId: 'm_1' });
    render(<App services={f.services} />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText(/田中家/);
  });

  it('household writes failing after personal settings were saved: restart shows onboarding', async () => {
    const f = fakeServices();
    const open = f.services.openStore;
    f.services.openStore = (id) => {
      const st = open(id);
      if (id === 'F1') st.append = async () => { throw new Error('household write failed'); };
      return st;
    };
    render(<App services={f.services} />);
    await signIn();
    fireEvent.click(screen.getByRole('button', { name: '家計を作る' }));
    fireEvent.input(screen.getByLabelText('世帯名'), { target: { value: '田中家' } });
    fireEvent.input(screen.getByLabelText('あなたの表示名'), { target: { value: 'はな' } });
    fireEvent.click(screen.getByRole('button', { name: '作成する' }));
    await screen.findByText(/household write failed/);
    cleanup();
    f.services.openStore = open;
    delete (f.stores.get('F1') as Partial<MemoryTableStore>).append;
    render(<App services={f.services} />);
    await screen.findByRole('button', { name: '家計を作る' });
  });

  it('a network error while opening the household shows the error screen', async () => {
    const f = fakeServices();
    const hid = await f.services.createSpreadsheet('household', 'H');
    const pid = await f.services.createSpreadsheet('personal', 'P');
    await ensureSchema(f.stores.get(pid)!, PERSONAL_SHEETS);
    await new PersonalRepo(f.stores.get(pid)!).saveSettings({ householdId: hid, memberId: 'm_1' });
    const open = f.services.openStore;
    f.services.openStore = (id) => { if (id === hid) throw new Error('network down'); return open(id); };
    render(<App services={f.services} />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText(/network down/);
    expect(screen.getByRole('button', { name: '再読み込み' })).toBeTruthy();
  });

  it('missing member in the household file counts as incomplete (onboarding)', async () => {
    const f = fakeServices();
    const hid = await f.services.createSpreadsheet('household', 'H');
    const pid = await f.services.createSpreadsheet('personal', 'P');
    await ensureSchema(f.stores.get(hid)!, HOUSEHOLD_SHEETS);
    await ensureSchema(f.stores.get(pid)!, PERSONAL_SHEETS);
    await new PersonalRepo(f.stores.get(pid)!).saveSettings({ householdId: hid, memberId: 'm_x' });
    render(<App services={f.services} />);
    await signIn();
  });

  it('a cancelled picker changes nothing', async () => {
    const f = fakeServices();
    f.setPicked(null);
    render(<App services={f.services} />);
    await signIn();
    fireEvent.click(screen.getByRole('button', { name: '家計に参加する' }));
    await waitFor(() => expect((screen.getByRole('button', { name: '家計に参加する' }) as HTMLButtonElement).disabled).toBe(false));
    expect(f.files).toHaveLength(0);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('choose screen explains both options', async () => {
    const f = fakeServices();
    render(<App services={f.services} />);
    await signIn();
    expect(screen.getByText('家計の代表が最初に 1 回だけ使います。家計のファイルがあなたの Google ドライブに作られます。')).toBeTruthy();
    expect(screen.getByText('家族から招待された人はこちら。招待されたファイルを選んで参加します。')).toBeTruthy();
  });

  it('with a join hint, join passes the hint to the picker and create stays available', async () => {
    const f = fakeServices();
    f.setPicked(null);
    render(<App services={f.services} joinHint="HINT1234567890" />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText('招待された家計に参加します。');
    fireEvent.click(screen.getByRole('button', { name: '家計に参加する' }));
    await waitFor(() => expect(f.hints).toEqual(['HINT1234567890']));
    expect(f.files).toHaveLength(0);
    expect(screen.getByText('招待された家計に参加します。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '自分で新しく家計を作る' }));
    expect(screen.getByLabelText('世帯名')).toBeTruthy();
  });

  async function seedExisting(joinedAt: string, other = 'keep') {
    const f = fakeServices();
    const hid = await f.services.createSpreadsheet('household', 'H');
    const pid = await f.services.createSpreadsheet('personal', 'P');
    await ensureSchema(f.stores.get(hid)!, HOUSEHOLD_SHEETS);
    await ensureSchema(f.stores.get(pid)!, PERSONAL_SHEETS);
    const hr = new HouseholdRepo(f.stores.get(hid)!);
    await hr.saveMembers([
      { id: 'm_1', name: 'はな', email: 'me@example.com', groupId: 'g_1', joinedAt },
      { id: 'm_2', name: 'たろう', email: 'taro@example.com', groupId: 'g_1', joinedAt: other },
    ]);
    await hr.saveSettings({ householdName: '田中家' });
    await new PersonalRepo(f.stores.get(pid)!).saveSettings({ householdId: hid, memberId: 'm_1' });
    return { f, hr };
  }

  it('start backfills an empty joinedAt for my own member only', async () => {
    const { f, hr } = await seedExisting('');
    render(<App services={f.services} />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText(/田中家/);
    await waitFor(async () => {
      const ms = (await hr.load()).members;
      expect(ms.find((m) => m.id === 'm_1')!.joinedAt).toBe('2026-12-13T00:00:00.000Z');
      expect(ms.find((m) => m.id === 'm_2')!.joinedAt).toBe('keep');
    });
  });

  it('start does not rewrite a joinedAt that is already set', async () => {
    const { f, hr } = await seedExisting('2026-01-01T00:00:00.000Z');
    render(<App services={f.services} />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText(/田中家/);
    expect((await hr.load()).members.find((m) => m.id === 'm_1')!.joinedAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('createHousehold writes the representative with a joinedAt', async () => {
    const f = fakeServices();
    render(<App services={f.services} />);
    await signIn();
    fireEvent.click(screen.getByRole('button', { name: '家計を作る' }));
    fireEvent.input(screen.getByLabelText('世帯名'), { target: { value: '田中家' } });
    fireEvent.input(screen.getByLabelText('あなたの表示名'), { target: { value: 'はな' } });
    fireEvent.click(screen.getByRole('button', { name: '作成する' }));
    await screen.findByText(/田中家/);
    const hh = await new HouseholdRepo(f.stores.get('F1')!).load();
    expect(hh.members[0].joinedAt).not.toBe('');
  });

  it('backfill writes only my own row (a concurrent edit to another member is not reverted)', async () => {
    const { f, hr } = await seedExisting('');
    const hid = 'F1';
    const store = f.stores.get(hid)!;
    const updates: string[][] = [];
    const orig = store.updateById.bind(store);
    store.updateById = async (sheet, idCol, rows) => {
      if (sheet === 'メンバー') updates.push(rows.map((r) => r[idCol]));
      await orig(sheet, idCol, rows);
    };
    render(<App services={f.services} />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText(/田中家/);
    expect(updates).toEqual([['m_1']]);
    expect((await hr.load()).members.find((m) => m.id === 'm_1')!.joinedAt).toBe('2026-12-13T00:00:00.000Z');
  });

  it('backfill writes only the 参加日時 cell', async () => {
    const { f } = await seedExisting('');
    const store = f.stores.get('F1')!;
    const keys: string[][] = [];
    const orig = store.updateById.bind(store);
    store.updateById = async (sheet, idCol, rows) => {
      if (sheet === 'メンバー') keys.push(Object.keys(rows[0]).sort());
      await orig(sheet, idCol, rows);
    };
    render(<App services={f.services} />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText(/田中家/);
    expect(keys).toEqual([['メンバーID', '参加日時'].sort()]);
  });

  it('a household file that cannot be opened is skipped: onboarding with a notice, and a new household wins next start', async () => {
    const { f } = await seedExisting('2026-01-01T00:00:00.000Z');
    const realOpen = f.services.openStore;
    f.services.openStore = (id) => {
      if (id === 'F1') throw new Error('Sheets API error 404: not found');
      return realOpen(id);
    };
    render(<App services={f.services} />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText('以前の家計ファイルを開けませんでした。メンバーから外された可能性があります。新しく家計を作るか、招待されたファイルで参加してください');
    expect(screen.queryByText(/Sheets API error/)).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: '家計を作る' }));
    fireEvent.input(screen.getByLabelText('世帯名'), { target: { value: '佐藤家' } });
    fireEvent.input(screen.getByLabelText('あなたの表示名'), { target: { value: 'さと' } });
    fireEvent.click(screen.getByRole('button', { name: '作成する' }));
    await screen.findByText(/佐藤家/);
    cleanup();
    render(<App services={f.services} />);
    await screen.findByText(/佐藤家/);
  });

  it('a failing joinedAt write still reaches ready', async () => {
    const { f } = await seedExisting('');
    const store = f.stores.get('F1')!;
    store.updateById = async () => { throw new Error('members write failed'); };
    render(<App services={f.services} />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText(/田中家/);
    expect(screen.queryByText(/members write failed/)).toBeNull();
  });

  it('warns when the invite link is for a different household than the loaded one', async () => {
    const { f } = await seedExisting('2026-01-01T00:00:00.000Z');
    render(<App services={f.services} joinHint="OTHERHOUSEHOLD123" />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText(/この招待リンクは、いま開いている家計とは別の家計のものです/);
  });

  it('the mismatch warning can be dismissed', async () => {
    const { f } = await seedExisting('2026-01-01T00:00:00.000Z');
    render(<App services={f.services} joinHint="OTHERHOUSEHOLD123" />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText(/別の家計のものです/);
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }));
    expect(screen.queryByText(/別の家計のものです/)).toBeNull();
  });

  it('no mismatch warning right after creating a household with a join hint present', async () => {
    const f = fakeServices();
    render(<App services={f.services} joinHint="OTHERHOUSEHOLD123" />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    fireEvent.click(await screen.findByRole('button', { name: '自分で新しく家計を作る' }));
    await screen.findByLabelText('世帯名');
    fireEvent.input(screen.getByLabelText('世帯名'), { target: { value: '田中家' } });
    fireEvent.input(screen.getByLabelText('あなたの表示名'), { target: { value: 'はな' } });
    fireEvent.click(screen.getByRole('button', { name: '作成する' }));
    await screen.findByText(/田中家/);
    expect(screen.queryByText(/別の家計のものです/)).toBeNull();
  });

  it('no mismatch warning when the hint is the loaded household', async () => {
    const { f } = await seedExisting('2026-01-01T00:00:00.000Z');
    render(<App services={f.services} joinHint="F1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText(/田中家/);
    expect(screen.queryByText(/別の家計のものです/)).toBeNull();
  });

  it('strips join and openExternalBrowser from the URL once ready, keeping other params and hash', async () => {
    const { f } = await seedExisting('2026-01-01T00:00:00.000Z');
    window.history.replaceState(null, '', '/kakeibo/?x=1&join=HINT1234567890&openExternalBrowser=1#h');
    const spy = vi.spyOn(window.history, 'replaceState');
    render(<App services={f.services} />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText(/田中家/);
    await waitFor(() => expect(spy).toHaveBeenCalledWith(null, '', '/kakeibo/?x=1#h'));
    spy.mockRestore();
    window.history.replaceState(null, '', '/');
  });

  it('keeps history.state when stripping the join param', async () => {
    const { f } = await seedExisting('2026-01-01T00:00:00.000Z');
    window.history.replaceState({ tab: '設定' }, '', '/?join=HINT1234567890');
    const spy = vi.spyOn(window.history, 'replaceState');
    render(<App services={f.services} />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText(/田中家/);
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ tab: '設定' }, '', '/'));
    spy.mockRestore();
    window.history.replaceState(null, '', '/');
  });

  describe('tabs in history and logout', () => {
    const open = async (state: unknown = null) => {
      window.history.replaceState(state, '', '/');
      const { f } = await seedExisting('2026-01-01T00:00:00.000Z');
      render(<App services={f.services} />);
      fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
      await screen.findByText(/田中家/);
      return f;
    };
    const current = (name: string) => expect(screen.getByRole('button', { name }).getAttribute('aria-current')).toBe('page');

    it('back and forward move between tabs', async () => {
      await open();
      current('家計');
      fireEvent.click(screen.getByRole('button', { name: '設定' }));
      fireEvent.click(screen.getByRole('button', { name: '入力' }));
      current('入力');
      window.history.back();
      await waitFor(() => current('設定'));
      window.history.back();
      await waitFor(() => current('家計'));
      window.history.forward();
      await waitFor(() => current('設定'));
    });

    it('does not push history when the tab does not change', async () => {
      await open();
      const spy = vi.spyOn(window.history, 'pushState');
      fireEvent.click(screen.getByRole('button', { name: '家計' }));
      expect(spy).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: '設定' }));
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenCalledWith({ tab: '設定' }, '');
      spy.mockRestore();
    });

    it('a reload keeps the tab from history.state', async () => {
      await open({ tab: '設定' });
      current('設定');
      cleanup();
      await open({ tab: 'bogus' });
      current('家計');
    });

    it('logout button at the bottom of settings calls logout', async () => {
      const f = await open();
      fireEvent.click(screen.getByRole('button', { name: '設定' }));
      expect(screen.getByText('別のアカウントを使うときもここから')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'ログアウト' }));
      expect(f.services.logout).toHaveBeenCalledTimes(1);
    });

    it('offers another-account login in the other-household alert', async () => {
      const { f } = await seedExisting('2026-01-01T00:00:00.000Z');
      render(<App services={f.services} joinHint="OTHER_HOUSEHOLD" />);
      fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
      await screen.findByText(/別の家計のものです/);
      fireEvent.click(screen.getByRole('button', { name: '別のアカウントでログイン' }));
      expect(f.services.logout).toHaveBeenCalledTimes(1);
    });

    it('offers another-account login during onboarding', async () => {
      const f = fakeServices();
      render(<App services={f.services} />);
      await signIn();
      fireEvent.click(screen.getByRole('button', { name: '別のアカウントでログイン' }));
      expect(f.services.logout).toHaveBeenCalledTimes(1);
    });

    it('offers another-account login when the start fails while loading', async () => {
      const f = fakeServices();
      f.services.findOwnFiles = async () => { throw new Error('boom'); };
      render(<App services={f.services} />);
      fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
      await screen.findByText('boom');
      fireEvent.click(screen.getByRole('button', { name: '別のアカウントでログイン' }));
      expect(f.services.logout).toHaveBeenCalledTimes(1);
    });
  });

  it('also strips a malformed join param', async () => {
    const { f } = await seedExisting('2026-01-01T00:00:00.000Z');
    window.history.replaceState(null, '', '/?join=<bad>');
    const spy = vi.spyOn(window.history, 'replaceState');
    render(<App services={f.services} />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByText(/田中家/);
    await waitFor(() => expect(spy).toHaveBeenCalledWith(null, '', '/'));
    spy.mockRestore();
  });

  it('shows the in-app browser alert only while signed out', async () => {
    const f = fakeServices();
    const ua = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone) Safari Line/14.3.0');
    render(<App services={f.services} />);
    expect(screen.getByText(/LINE などのアプリの中のブラウザでは Google にログインできません/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    await screen.findByRole('button', { name: '家計を作る' });
    expect(screen.queryByText(/LINE などのアプリの中のブラウザ/)).toBeNull();
    ua.mockRestore();
  });
});
