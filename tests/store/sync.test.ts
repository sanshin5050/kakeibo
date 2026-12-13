import { describe, expect, it } from 'vitest';
import { pushToHousehold, syncOnOpen, toHousehold } from '../../src/store/sync';
import type { HouseholdTransaction, Transaction } from '../../src/domain/types';

const tx = (o: Partial<Transaction> = {}): Transaction => ({
  id: 't1', date: '2026-12-01', month: '2026-12', amount: -1000,
  accountId: 'a1', payerId: 'm1', merchantRaw: 'ストア', merchant: 'ストア',
  major: '食費', minor: '食料品', kind: 'expense', household: true,
  status: 'confirmed', classifiedBy: 'rule', source: 'csv', sourceRef: 'r1',
  dedupKey: 'k1', memo: '', updatedAt: '2026-12-01T00:00:00Z', ...o,
});
const htx = (o: Partial<HouseholdTransaction> = {}): HouseholdTransaction => {
  const rest: Partial<Transaction> = tx();
  delete rest.kind;
  delete rest.household;
  return { ...(rest as Omit<Transaction, 'kind' | 'household'>), ownerId: 'm1', registeredBy: 'm1', excluded: false, ...o };
};

describe('toHousehold', () => {
  it('copies fields, drops kind/household, sets owner fields', () => {
    const h = toHousehold(tx({ id: 'x' }), 'm1', 'm2');
    expect(h).not.toHaveProperty('kind');
    expect(h).not.toHaveProperty('household');
    expect(h).toEqual({
      id: 'x', date: '2026-12-01', month: '2026-12', amount: -1000,
      accountId: 'a1', payerId: 'm1', merchantRaw: 'ストア', merchant: 'ストア',
      major: '食費', minor: '食料品',
      status: 'confirmed', classifiedBy: 'rule', source: 'csv', sourceRef: 'r1',
      dedupKey: 'k1', memo: '', updatedAt: '2026-12-01T00:00:00Z',
      ownerId: 'm1', registeredBy: 'm2', excluded: false,
    });
  });
});

describe('rule 1: push to household', () => {
  it('adds household expenses missing from household', () => {
    const adds = pushToHousehold([tx()], [], 'm1');
    expect(adds).toEqual([toHousehold(tx(), 'm1', 'm1')]);
  });
  it('skips ids already in household', () => {
    expect(pushToHousehold([tx()], [htx()], 'm1')).toEqual([]);
  });
  it('does not push transfers or income, or household=false', () => {
    const p = [tx({ id: 'a', kind: 'transfer' }), tx({ id: 'b', kind: 'income' }), tx({ id: 'c', household: false })];
    expect(pushToHousehold(p, [], 'm1')).toEqual([]);
  });
});

describe('rule 2: household edits to personal', () => {
  it('household edit newer than personal wins', () => {
    const p = tx();
    const h = htx({ major: '外食', minor: '昼食', payerId: 'm2', memo: 'm', classifiedBy: 'manual', updatedAt: '2026-12-02T00:00:00Z' });
    const r = syncOnOpen('m1', [p], [h]);
    expect(r.personalUpdates).toEqual([{ ...p, major: '外食', minor: '昼食', payerId: 'm2', memo: 'm', classifiedBy: 'manual', updatedAt: '2026-12-02T00:00:00Z' }]);
    expect(p.major).toBe('食費');
  });
  it('personal edit newer than household is kept', () => {
    const r = syncOnOpen('m1', [tx({ updatedAt: '2026-12-03T00:00:00Z' })], [htx({ major: '外食', updatedAt: '2026-12-02T00:00:00Z' })]);
    expect(r.personalUpdates).toEqual([]);
  });
  it('equal updatedAt changes nothing', () => {
    expect(syncOnOpen('m1', [tx()], [htx({ major: '外食' })]).personalUpdates).toEqual([]);
  });
  it('excluded household row sets personal household=false, keeping updatedAt', () => {
    const r = syncOnOpen('m1', [tx()], [htx({ excluded: true })]);
    expect(r.personalUpdates).toEqual([tx({ household: false })]);
  });
  it('both sub-cases yield a single update', () => {
    const r = syncOnOpen('m1', [tx()], [htx({ excluded: true, major: '外食', updatedAt: '2026-12-02T00:00:00Z' })]);
    expect(r.personalUpdates).toHaveLength(1);
    expect(r.personalUpdates[0]).toMatchObject({ household: false, major: '外食', updatedAt: '2026-12-02T00:00:00Z' });
  });
  it('newer restored household row sets personal household=true', () => {
    const r = syncOnOpen('m1', [tx({ household: false })], [htx({ excluded: false, updatedAt: '2026-12-02T00:00:00Z' })]);
    expect(r.personalUpdates).toHaveLength(1);
    expect(r.personalUpdates[0]).toMatchObject({ household: true, updatedAt: '2026-12-02T00:00:00Z' });
  });
  it('ignores rows owned by others', () => {
    const r = syncOnOpen('m1', [tx()], [htx({ ownerId: 'm2', excluded: true, updatedAt: '2026-12-09T00:00:00Z' })]);
    expect(r.personalUpdates).toEqual([]);
  });
});

describe('rule 3: proxy entries pulled in', () => {
  it('adds personal expense with household = !excluded', () => {
    const h = htx({ id: 'p1', registeredBy: 'm2' });
    const r = syncOnOpen('m1', [], [h, htx({ id: 'p2', excluded: true })]);
    expect(r.personalAdds).toHaveLength(2);
    expect(r.personalAdds[0]).toEqual(tx({ id: 'p1', household: true }));
    expect(r.personalAdds[1]).toEqual(tx({ id: 'p2', household: false }));
    expect(r.householdAdds).toEqual([]);
  });
  it('ignores rows owned by others', () => {
    expect(syncOnOpen('m1', [], [htx({ ownerId: 'm2' })]).personalAdds).toEqual([]);
  });
  it('returns householdAdds from rule 1', () => {
    expect(syncOnOpen('m1', [tx()], []).householdAdds).toHaveLength(1);
  });
});

describe('non-expense personal rows leave the household', () => {
  it('deletes the own household row whose personal counterpart is not an expense', () => {
    const p = tx({ kind: 'transfer', household: false, updatedAt: '2026-12-01T00:00:00Z' });
    const h = htx({ updatedAt: '2026-12-02T00:00:00Z', excluded: false });
    const r = syncOnOpen('m1', [p], [h]);
    expect(r.householdDeletes).toEqual(['t1']);
    expect(r.personalUpdates).toEqual([]);
    expect(r.householdAdds).toEqual([]);
  });
  it('never deletes rows owned by someone else, and keeps expense rows', () => {
    const p = tx({ kind: 'income', household: false });
    expect(syncOnOpen('m1', [p], [htx({ ownerId: 'm2' })]).householdDeletes).toEqual([]);
    expect(syncOnOpen('m1', [tx()], [htx()]).householdDeletes).toEqual([]);
  });
});
