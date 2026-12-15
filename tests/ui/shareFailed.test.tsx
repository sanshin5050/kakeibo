import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../../src/ui/App';
import type { AppServices } from '../../src/ui/state';
import type { Auth, AuthState } from '../../src/google/auth';
import { MemoryTableStore } from '../../src/store/memoryStore';
import { ensureSchema } from '../../src/store/ensureSchema';
import { HOUSEHOLD_SHEETS, PERSONAL_SHEETS } from '../../src/store/schema';
import { HouseholdRepo, PersonalRepo } from '../../src/store/repo';

afterEach(cleanup);

function fakeAuth(): Auth {
  let state: AuthState = 'signedOut';
  const subs = new Set<(s: AuthState) => void>();
  const set = (s: AuthState) => { state = s; subs.forEach((f) => f(s)); };
  return {
    state: () => state, subscribe: (f) => { subs.add(f); return () => { subs.delete(f); }; },
    signIn: () => set('active'), reconnect: () => set('active'), token: () => 't', markExpired: () => set('expired'), signOut: () => set('signedOut'),
  };
}

/** Household store whose shared-sheet writes fail while `broken.on` is set. */
class FlakyStore extends MemoryTableStore {
  constructor(private broken: { on: boolean }) { super(); }
  override async append(sheet: string, rows: Parameters<MemoryTableStore['append']>[1]): Promise<void> {
    if (this.broken.on && sheet.startsWith('共有')) throw new Error('boom');
    return super.append(sheet, rows);
  }
}

async function world(share: boolean) {
  const broken = { on: true };
  const pStore = new MemoryTableStore();
  const hStore = new FlakyStore(broken);
  await ensureSchema(pStore, PERSONAL_SHEETS);
  await ensureSchema(hStore, HOUSEHOLD_SHEETS);
  const personal = new PersonalRepo(pStore);
  const household = new HouseholdRepo(hStore);
  await household.saveMembers([{ id: 'm_1', name: '太郎', email: 'me@example.com', groupId: 'g_1', joinedAt: '2026-01-01T00:00:00.000Z' }]);
  await household.saveGroups([{ id: 'g_1', name: '夫' }]);
  await household.saveSettings({ householdName: 'H', defaultGroupId: 'g_1', ownerMemberId: 'm_1' });
  await personal.saveSettings({ householdId: 'H1', memberId: 'm_1', ...(share ? { sharedAccountIds: '["a"]' } : {}) });
  await personal.saveAccounts([{ id: 'a', name: '銀行', type: 'bank', ownerId: 'm_1', definitionId: '', primaryHolderId: 'm_1', cutoverDate: '', mfAliases: [] }]);
  await personal.addBalances([{ accountId: 'a', date: '2026-12-10', balance: 100 }]);
  const stores: Record<string, MemoryTableStore> = { P1: pStore, H1: hStore };
  const services: AppServices = {
    auth: fakeAuth(),
    myEmail: async () => 'me@example.com',
    findOwnFiles: async () => [{ id: 'P1', kind: 'personal', name: 'p' }],
    createSpreadsheet: async () => 'x', pickHouseholdFile: async () => null, fileRole: async () => null,
    openStore: (id) => stores[id], shareWith: async () => {}, revokeAccess: async () => true,
    now: () => '2026-12-13T00:00:00.000Z', logout: () => {},
  };
  return { services, household, broken };
}

const open = async (services: AppServices) => {
  render(<App services={services} />);
  fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
};

describe('household asset sharing on load', () => {
  it('a failing share update still opens the app and warns, and reload recovers', async () => {
    const w = await world(true);
    await open(w.services);
    await screen.findByRole('button', { name: '設定' });
    expect(screen.getByText('資産の共有を更新できませんでした。前の内容が、この家計の全員に見えたままの可能性があります')).toBeTruthy();
    expect((await w.household.load()).sharedBalances).toEqual([]);
    w.broken.on = false;
    fireEvent.click(screen.getAllByRole('button', { name: '再読み込み' })[0]);
    await waitFor(() => expect(screen.queryByText(/資産の共有を更新できませんでした/)).toBeNull());
    expect((await w.household.load()).sharedBalances).toHaveLength(1);
  });

  it('writes nothing to the household file when nothing is shared', async () => {
    const w = await world(false);
    w.broken.on = false;
    await open(w.services);
    await screen.findByRole('button', { name: '設定' });
    const h = await w.household.load();
    expect(h.sharedAccounts).toEqual([]);
    expect(h.sharedBalances).toEqual([]);
    expect(screen.queryByText(/資産の共有を更新できませんでした/)).toBeNull();
  });
});
