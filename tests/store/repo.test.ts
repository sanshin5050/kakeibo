import { describe, expect, it } from 'vitest';
import { DEFAULT_MAJORS } from '../../src/domain/categories';
import type { Account, HouseholdTransaction, Transaction } from '../../src/domain/types';
import { ensureSchema } from '../../src/store/ensureSchema';
import { MemoryTableStore } from '../../src/store/memoryStore';
import { HouseholdRepo, PersonalRepo } from '../../src/store/repo';
import { HOUSEHOLD_SHEETS, PERSONAL_SHEETS } from '../../src/store/schema';

const tx = (id: string, over: Partial<Transaction> = {}): Transaction => ({
  id, date: '2026-01-05', month: '2026-01', amount: -100, accountId: 'a1', payerId: 'm1', merchantRaw: 'r', merchant: 'm',
  major: '食費', minor: '', kind: 'expense', household: true, status: 'confirmed', classifiedBy: 'manual',
  source: 'manual', sourceRef: '', dedupKey: id, memo: '', updatedAt: '2026-01-05T00:00:00Z', ...over,
});

describe('members joinedAt ownership', () => {
  it('saveMembers does not overwrite a joinedAt written by another instance, but appended rows carry it', async () => {
    const store = new MemoryTableStore();
    await ensureSchema(store, HOUSEHOLD_SHEETS);
    const a = new HouseholdRepo(store);
    const b = new HouseholdRepo(store);
    const m1 = { id: 'm1', name: 'A', email: 'a@x', groupId: 'g1', joinedAt: '' };
    await a.saveMembers([m1]);
    await b.setJoinedAt('m1', '2026-12-01T00:00:00.000Z');
    // Stale instance A still believes joinedAt is ''.
    const m2 = { id: 'm2', name: 'B', email: 'b@x', groupId: 'g1', joinedAt: '2026-12-02T00:00:00.000Z' };
    await a.saveMembers([{ ...m1, name: 'A2' }, m2]);
    const got = (await new HouseholdRepo(store).load()).members;
    expect(got.find((m) => m.id === 'm1')).toMatchObject({ name: 'A2', joinedAt: '2026-12-01T00:00:00.000Z' });
    expect(got.find((m) => m.id === 'm2')!.joinedAt).toBe('2026-12-02T00:00:00.000Z');
  });
});

describe('repos', () => {
  it('repo load on empty store returns defaults without writing', async () => {
    const s = new MemoryTableStore();
    expect(await new PersonalRepo(s).load()).toEqual({
      transactions: [], accounts: [], balances: [], definitions: [], imports: [], settings: {},
    });
    const h = await new HouseholdRepo(s).load();
    expect(h.transactions).toEqual([]);
    expect(h.settings).toEqual({});
    expect(h.categories.map((c) => c.major)).toEqual([...DEFAULT_MAJORS]);
    expect(await s.listSheets()).toEqual([]);
  });

  it('personal add / update / delete / save round trip', async () => {
    const s = new MemoryTableStore();
    await ensureSchema(s, PERSONAL_SHEETS);
    const r = new PersonalRepo(s);
    await r.addTransactions([tx('a'), tx('b')]);
    await r.updateTransactions([tx('a', { memo: '更新' })]);
    await r.deleteTransactions(['b']);
    await r.saveAccounts([{ id: 'a1', name: 'N', type: 'bank', ownerId: 'm1', definitionId: '', primaryHolderId: 'm1', cutoverDate: '', mfAliases: [] }]);
    await r.addBalances([{ accountId: 'a1', date: '2026-01-31', balance: 5000 }]);
    await r.addImportLog({ fileName: 'f.csv', at: '2026-01-06T00:00:00Z', added: 3, duplicates: 1 });
    await r.saveSettings({ memberId: 'm1', schemaVersion: '1' });
    const d = await r.load();
    expect(d.transactions).toEqual([tx('a', { memo: '更新' })]);
    expect(d.accounts[0].name).toBe('N');
    expect(d.balances).toEqual([{ accountId: 'a1', date: '2026-01-31', balance: 5000 }]);
    expect(d.imports[0].added).toBe(3);
    expect(d.settings).toEqual({ schemaVersion: '1', memberId: 'm1' });
  });

  it('works with reordered columns and preserves person-added columns on update', async () => {
    const s = new MemoryTableStore();
    await ensureSchema(s, PERSONAL_SHEETS);
    const header = [...(await s.readHeader('明細'))].reverse().concat('私のメモ');
    await s.setHeader('明細', header);
    const r = new PersonalRepo(s);
    await r.addTransactions([tx('a')]);
    const rows = await s.readAll('明細');
    rows[0][header.indexOf('私のメモ')] = '残す';
    await s.replaceAll('明細', rows);
    await r.updateTransactions([tx('a', { amount: -999 })]);
    const after = (await s.readAll('明細'))[0];
    expect(after[header.indexOf('私のメモ')]).toBe('残す');
    expect((await r.load()).transactions[0].amount).toBe(-999);
  });

  it('saveSettings merges and keeps schemaVersion', async () => {
    const s = new MemoryTableStore();
    await ensureSchema(s, PERSONAL_SHEETS);
    const r = new PersonalRepo(s);
    await r.saveSettings({ memberId: 'm1' });
    await r.saveSettings({ memberId: 'm2', householdId: 'h' });
    expect((await r.load()).settings).toEqual({ schemaVersion: '1', memberId: 'm2', householdId: 'h' });
  });

  it('saveAccounts syncs by id and keeps person-added columns', async () => {
    const s = new MemoryTableStore();
    await ensureSchema(s, PERSONAL_SHEETS);
    const acc = (id: string, name: string): Account => ({ id, name, type: 'bank', ownerId: 'm1', definitionId: '', primaryHolderId: 'm1', cutoverDate: '', mfAliases: [] });
    const r = new PersonalRepo(s);
    await r.saveAccounts([acc('a1', 'A'), acc('a2', 'B')]);
    const header = [...(await s.readHeader('口座')), '私'];
    await s.setHeader('口座', header);
    const rows = await s.readAll('口座');
    rows[0][header.length - 1] = '残す';
    await s.replaceAll('口座', rows);
    await r.saveAccounts([acc('a1', 'A2'), acc('a3', 'C')]);
    const after = await s.readAll('口座');
    expect(after.map((x) => x[0])).toEqual(['a1', 'a3']);
    expect(after[0][header.length - 1]).toBe('残す');
    expect((await r.load()).accounts.map((x) => x.name)).toEqual(['A2', 'C']);
  });

  it('household repo saves and loads', async () => {
    const s = new MemoryTableStore();
    await ensureSchema(s, HOUSEHOLD_SHEETS);
    const r = new HouseholdRepo(s);
    const base: Partial<Transaction> = tx('h1');
    delete base.kind;
    delete base.household;
    const ht = { ...base, ownerId: 'm1', registeredBy: 'm1', excluded: false } as HouseholdTransaction;
    await r.addTransactions([ht]);
    await r.updateTransactions([{ ...ht, excluded: true }]);
    await r.saveMembers([{ id: 'm1', name: 'A', email: 'a@x', groupId: 'g1', joinedAt: '' }]);
    await r.saveGroups([{ id: 'g1', name: 'G' }]);
    await r.saveCategories([{ major: '食費', minors: ['外食'], groupId: 'g1' }]);
    await r.saveBudgets([{ month: '2026-01', groupId: 'g1', amount: 30000, major: '' }]);
    await r.saveRules([{ priority: 1, match: 'equals', keyword: 'k', accountId: '', major: '食費', minor: '', kind: '', excludeFromHousehold: true }]);
    await r.saveSettings({ householdName: '家' });
    const d = await r.load();
    expect(d.transactions).toEqual([{ ...ht, excluded: true }]);
    expect(d.members[0].groupId).toBe('g1');
    expect(d.categories).toEqual([{ major: '食費', minors: ['外食'], groupId: 'g1' }]);
    expect(d.budgets[0].amount).toBe(30000);
    expect(d.rules[0].excludeFromHousehold).toBe(true);
    expect(d.settings).toEqual({ schemaVersion: '1', householdName: '家' });
  });

  it('load throws a descriptive error on malformed cells', async () => {
    const s = new MemoryTableStore();
    await ensureSchema(s, PERSONAL_SHEETS);
    await s.append('残高', [{ 口座: 'a1', 日付: '2026-01-31', 残高: 'abc' }]);
    await expect(new PersonalRepo(s).load()).rejects.toThrow(/残高.*残高/);
  });

  it('saveCategories keeps person-added columns by major', async () => {
    const s = new MemoryTableStore();
    await ensureSchema(s, HOUSEHOLD_SHEETS);
    const r = new HouseholdRepo(s);
    await r.saveCategories([{ major: '食費', minors: [], groupId: '' }, { major: '日用品', minors: [], groupId: '' }]);
    const header = [...(await s.readHeader('費目')), '私'];
    await s.setHeader('費目', header);
    const rows = await s.readAll('費目');
    rows[1][header.length - 1] = 'メモ';
    await s.replaceAll('費目', rows);
    await r.saveCategories([{ major: '日用品', minors: ['雑貨'], groupId: 'g1' }, { major: '食費', minors: [], groupId: '' }, { major: '新', minors: [], groupId: '' }]);
    const after = await s.readAll('費目');
    expect(after.map((x) => [x[0], x[header.length - 1]])).toEqual([['日用品', 'メモ'], ['食費', ''], ['新', '']]);
  });

  it('saveRules keeps person-added columns across a reorder', async () => {
    const s = new MemoryTableStore();
    await ensureSchema(s, HOUSEHOLD_SHEETS);
    const r = new HouseholdRepo(s);
    const rule = (priority: number, keyword: string) => ({
      priority, match: 'contains' as const, keyword, accountId: '', major: '食費', minor: '', kind: '' as const, excludeFromHousehold: false,
    });
    await r.saveRules([rule(10, 'A'), rule(20, 'B')]);
    const header = [...(await s.readHeader('分類ルール')), '私'];
    await s.setHeader('分類ルール', header);
    const rows = await s.readAll('分類ルール');
    rows[0][header.length - 1] = 'メモA';
    await s.replaceAll('分類ルール', rows);
    await r.saveRules([rule(10, 'B'), rule(20, 'A')]);
    const after = await s.readAll('分類ルール');
    expect(after.map((x) => [x[2], x[0], x[header.length - 1]])).toEqual([['B', '10', ''], ['A', '20', 'メモA']]);
  });
});
