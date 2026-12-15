import { describe, expect, it } from 'vitest';
import type { Account, SharedAccount, SharedBalance } from '../../src/domain/types';
import { MemoryTableStore } from '../../src/store/memoryStore';
import { ensureSchema } from '../../src/store/ensureSchema';
import { HOUSEHOLD_SHEETS, PERSONAL_SHEETS } from '../../src/store/schema';
import { HouseholdRepo, PersonalRepo } from '../../src/store/repo';
import { applyAssetShare, parseSharedIds, planAssetShare } from '../../src/store/assetShare';

const acct = (id: string, ownerId = 'm_1', name = id): Account => ({
  id, name, type: 'bank', ownerId, definitionId: '', primaryHolderId: ownerId, cutoverDate: '', mfAliases: [],
});
const sacct = (id: string, ownerId = 'm_1', name = id): SharedAccount => ({ id, name, type: 'bank', ownerId });
const sbal = (accountId: string, date: string, balance: number, ownerId = 'm_1'): SharedBalance =>
  ({ id: `${accountId}|${date}`, accountId, date, balance, ownerId });

async function setup(opts: { shared?: string[]; accounts?: Account[]; balances?: { accountId: string; date: string; balance: number }[] } = {}) {
  const pStore = new MemoryTableStore();
  const hStore = new MemoryTableStore();
  await ensureSchema(pStore, PERSONAL_SHEETS);
  await ensureSchema(hStore, HOUSEHOLD_SHEETS);
  const personal = new PersonalRepo(pStore);
  const household = new HouseholdRepo(hStore);
  await personal.saveAccounts(opts.accounts ?? [acct('a'), acct('b')]);
  await personal.addBalances(opts.balances ?? [
    { accountId: 'a', date: '2026-11-30', balance: 100 }, { accountId: 'a', date: '2026-12-10', balance: 150 },
    { accountId: 'b', date: '2026-12-10', balance: 999 },
  ]);
  if (opts.shared) await personal.saveSettings({ sharedAccountIds: JSON.stringify(opts.shared) });
  return { personal, household, run: async () => applyAssetShare({ personal, household }, 'm_1', await personal.load(), await household.load()) };
}

describe('parseSharedIds', () => {
  it('reads a JSON string array, anything else is empty', () => {
    expect(parseSharedIds({ sharedAccountIds: '["a","b"]' })).toEqual(['a', 'b']);
    for (const bad of ['', 'x', '{}', '[1]', '["a",2]', 'null']) expect(parseSharedIds({ sharedAccountIds: bad })).toEqual([]);
    expect(parseSharedIds({})).toEqual([]);
  });
});

describe('asset sharing', () => {
  it('writes nothing to the household file by default', async () => {
    const t = await setup();
    const h = await t.run();
    expect(h.sharedAccounts).toEqual([]);
    expect(h.sharedBalances).toEqual([]);
    const loaded = await t.household.load();
    expect(loaded.sharedAccounts).toEqual([]);
    expect(loaded.sharedBalances).toEqual([]);
  });

  it('shares only the chosen account with its whole history', async () => {
    const t = await setup({ shared: ['a'] });
    const h = await t.run();
    expect(h.sharedAccounts).toEqual([sacct('a')]);
    expect(h.sharedBalances).toEqual([sbal('a', '2026-11-30', 100), sbal('a', '2026-12-10', 150)]);
    const loaded = await t.household.load();
    expect(loaded.sharedAccounts).toEqual(h.sharedAccounts);
    expect(loaded.sharedBalances).toEqual(h.sharedBalances);
  });

  it('is a no-op the second time', async () => {
    const t = await setup({ shared: ['a'] });
    await t.run();
    const p = planAssetShare('m_1', await t.personal.load(), await t.household.load());
    expect(p.accounts).toEqual({ add: [], update: [], remove: [] });
    expect(p.balances).toEqual({ add: [], update: [], remove: [] });
  });

  it('a household row cannot make an account shared, and tampering is not copied or kept', async () => {
    const t = await setup();
    // Someone edits the household file: a row claiming my account, plus my balance rows.
    await t.household.addSharedAccounts([sacct('a')]);
    await t.household.addSharedBalances([sbal('a', '2026-12-10', 1)]);
    const h = await t.run();
    // Not in my personal consent list: my own rows are removed rather than trusted.
    expect(h.sharedAccounts).toEqual([]);
    expect(h.sharedBalances).toEqual([]);
  });

  it('corrects tampered values of my own shared rows and ignores other members rows', async () => {
    const t = await setup({ shared: ['a'] });
    await t.household.addSharedAccounts([sacct('a', 'm_1', 'forged'), sacct('x', 'm_2')]);
    await t.household.addSharedBalances([sbal('a', '2026-12-10', 1), sbal('x', '2026-12-01', 5, 'm_2')]);
    const h = await t.run();
    expect(h.sharedAccounts.find((a) => a.id === 'a')?.name).toBe('a');
    expect(h.sharedBalances.find((b) => b.id === 'a|2026-12-10')?.balance).toBe(150);
    expect(h.sharedAccounts.some((a) => a.id === 'x')).toBe(true);
    expect(h.sharedBalances.some((b) => b.id === 'x|2026-12-01')).toBe(true);
    const loaded = await t.household.load();
    expect(loaded.sharedBalances.find((b) => b.id === 'a|2026-12-10')?.balance).toBe(150);
  });

  it('does not share an account whose personal owner is someone else', async () => {
    const t = await setup({ shared: ['z'], accounts: [acct('a'), acct('z', 'm_2')] });
    expect((await t.run()).sharedAccounts).toEqual([]);
  });

  it('skips an id that another members row already uses', async () => {
    const t = await setup({ shared: ['a'] });
    await t.household.addSharedAccounts([sacct('a', 'm_2', 'theirs')]);
    await t.household.addSharedBalances([sbal('a', '2026-12-10', 7, 'm_2')]);
    const h = await t.run();
    expect(h.sharedAccounts).toEqual([sacct('a', 'm_2', 'theirs')]);
    // 'a|2026-11-30' is free, so it is added; the taken id is left alone.
    expect(h.sharedBalances.find((b) => b.id === 'a|2026-12-10')).toMatchObject({ ownerId: 'm_2', balance: 7 });
    expect((await t.household.load()).sharedBalances.filter((b) => b.id === 'a|2026-12-10')).toHaveLength(1);
  });

  it('uses the later row for the same account and date', async () => {
    const t = await setup({ shared: ['a'], balances: [
      { accountId: 'a', date: '2026-12-10', balance: 1 }, { accountId: 'a', date: '2026-12-10', balance: 2 },
    ] });
    expect((await t.run()).sharedBalances).toEqual([sbal('a', '2026-12-10', 2)]);
  });

  it('un-sharing removes only my rows', async () => {
    const t = await setup({ shared: ['a'] });
    await t.household.addSharedAccounts([sacct('x', 'm_2')]);
    await t.household.addSharedBalances([sbal('x', '2026-12-01', 5, 'm_2')]);
    await t.run();
    await t.personal.saveSettings({ sharedAccountIds: '[]' });
    const h = await t.run();
    expect(h.sharedAccounts).toEqual([sacct('x', 'm_2')]);
    expect(h.sharedBalances).toEqual([sbal('x', '2026-12-01', 5, 'm_2')]);
    const loaded = await t.household.load();
    expect(loaded.sharedAccounts).toEqual(h.sharedAccounts);
    expect(loaded.sharedBalances).toEqual(h.sharedBalances);
  });

  it('removes first: a failing addition still leaves un-shared rows deleted', async () => {
    const t = await setup({ shared: ['a'] });
    await t.run();
    await t.personal.saveSettings({ sharedAccountIds: '["b"]' });
    t.household.addSharedAccounts = async () => { throw new Error('boom'); };
    await expect(t.run()).rejects.toThrow('boom');
    const loaded = await t.household.load();
    expect(loaded.sharedAccounts.map((a) => a.id)).toEqual([]);
    expect(loaded.sharedBalances).toEqual([]);
  });

  it('an older household file without the sheets loads and shares', async () => {
    const hStore = new MemoryTableStore();
    const legacy = { ...HOUSEHOLD_SHEETS };
    delete legacy['共有口座'];
    delete legacy['共有残高'];
    await ensureSchema(hStore, legacy);
    const household = new HouseholdRepo(hStore);
    const loaded = await household.load();
    expect(loaded.sharedAccounts).toEqual([]);
    expect(loaded.sharedBalances).toEqual([]);
    await ensureSchema(hStore, HOUSEHOLD_SHEETS);
    expect((await household.load()).sharedAccounts).toEqual([]);
  });
});
