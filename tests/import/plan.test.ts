import { describe, it, expect } from 'vitest';
import { planImport, type ImportContext } from '../../src/import/plan';
import { MF_DEFINITION } from '../../src/import/builtin/mf';
import type { Account, ImportDefinition, ParsedRow, Transaction } from '../../src/domain/types';

const csvDef: ImportDefinition = {
  id: 'card_x', name: 'X', accountType: 'card', builtin: false,
  detect: { headerIncludes: ['日付'] },
  columns: { date: '日付', merchant: '利用先', amount: '金額' },
  amountSign: 'expense-positive', kindRules: [],
};
const account: Account = {
  id: 'acc1', name: 'カード', type: 'card', ownerId: 'me', definitionId: 'card_x',
  primaryHolderId: 'me', cutoverDate: '', mfAliases: [],
};
const row = (n: number, date: string, amount: number, merchantRaw = 'SHOP', extra: Partial<ParsedRow> = {}): ParsedRow =>
  ({ rowNumber: n, date, amount, merchantRaw, ...extra });
const ctx = (over: Partial<ImportContext> = {}): ImportContext => ({
  account, definition: csvDef, memberId: 'me', existing: [],
  classifyFn: (t) => t, now: '2026-12-13T00:00:00Z', fileName: 'f.csv', ...over,
});
const days = (a: number, b: number) =>
  Array.from({ length: b - a + 1 }, (_, i) => row(i + 2, `2026-12-${String(a + i).padStart(2, '0')}`, -100, 'S' + (a + i)));

describe('planImport dedup', () => {
  it('keeps two identical purchases on reimport', () => {
    const rows = [row(2, '2026-12-01', -500), row(3, '2026-12-01', -500), row(4, '2026-12-02', -300)];
    const p1 = planImport(rows, [], ctx());
    expect(p1.toAdd.length).toBe(3);
    const p2 = planImport(rows, [], ctx({ existing: p1.toAdd }));
    expect(p2.toAdd.length).toBe(0);
    expect(p2.duplicates).toBe(3);
  });
  it('overlapping files', () => {
    const p1 = planImport(days(1, 10), [], ctx());
    const p2 = planImport(days(5, 15), [], ctx({ existing: p1.toAdd }));
    expect(p2.toAdd.map((t) => t.date)).toEqual(['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15']);
    expect(p2.duplicates).toBe(6);
  });
});

describe('planImport cutover', () => {
  const mf = (id: string, date: string): Transaction => ({
    ...planImport([row(2, date, -100)], [], ctx({ definition: MF_DEFINITION })).toAdd[0], id, source: 'mf_me',
  });
  it('cutover removes mf rows on or after first csv date', () => {
    const existing = [mf('m1', '2026-11-28'), mf('m2', '2026-12-02')];
    const p = planImport([row(2, '2026-12-01', -100), row(3, '2026-12-05', -100)], [], ctx({ existing }));
    expect(p.newCutoverDate).toBe('2026-12-01');
    expect(p.removeIds).toEqual(['m2']);
  });
  it('mf rows of a different account are not removed', () => {
    const other = { ...mf('m9', '2026-12-02'), accountId: 'acc2' };
    const p = planImport([row(2, '2026-12-01', -100)], [], ctx({ existing: [other, mf('m1', '2026-12-02')] }));
    expect(p.removeIds).toEqual(['m1']);
  });
  it('removed mf rows do not count as duplicates of the new csv rows', () => {
    const m = mf('m2', '2026-12-02');
    const csv = row(2, '2026-12-02', -100, m.merchantRaw);
    const p = planImport([row(1, '2026-12-01', -1), csv], [], ctx({ existing: [m] }));
    expect(p.toAdd.length).toBe(2);
    expect(p.duplicates).toBe(0);
  });
  it('no new cutover when importing mf or when already set', () => {
    expect(planImport([row(2, '2026-12-01', -1)], [], ctx({ definition: MF_DEFINITION })).newCutoverDate).toBeNull();
    const a = { ...account, cutoverDate: '2026-12-01' };
    expect(planImport([row(2, '2026-12-03', -1)], [], ctx({ account: a })).newCutoverDate).toBeNull();
    expect(planImport([], [], ctx()).newCutoverDate).toBeNull();
  });
  it('cutover drops mf rows when cutover already set', () => {
    const a = { ...account, cutoverDate: '2026-12-01' };
    const p = planImport([row(2, '2026-11-30', -1), row(3, '2026-12-01', -1), row(4, '2026-12-09', -1)], [],
      ctx({ account: a, definition: MF_DEFINITION }));
    expect(p.outOfRange).toBe(2);
    expect(p.toAdd.map((t) => t.date)).toEqual(['2026-11-30']);
  });
  it('csv rows before cutover are dropped', () => {
    const a = { ...account, cutoverDate: '2026-12-01' };
    const p = planImport([row(2, '2026-11-20', -1), row(3, '2026-12-01', -1)], [], ctx({ account: a }));
    expect(p.outOfRange).toBe(1);
    expect(p.toAdd.map((t) => t.date)).toEqual(['2026-12-01']);
  });
});

describe('planImport fields', () => {
  it('family card payer defaults to primary holder', () => {
    const p = planImport([row(2, '2026-12-01', -1, 'S', { user: '家族' })], [], ctx({ memberId: 'other' }));
    expect(p.toAdd[0].payerId).toBe('me');
  });
  it('household default', () => {
    const p = planImport([
      row(2, '2026-12-01', -1, 'A', { kind: 'expense' }),
      row(3, '2026-12-01', -1, 'B', { kind: 'income' }),
      row(4, '2026-12-01', -1, 'C', { kind: 'transfer' }),
      row(5, '2026-12-01', -1, 'D', { kind: 'expense', household: false }),
    ], [], ctx());
    expect(p.toAdd.map((t) => t.household)).toEqual([true, false, false, false]);
  });
  it('kind falls back by account type and sign', () => {
    const bank = { ...account, type: 'bank' as const };
    const pb = planImport([row(2, '2026-12-01', 1000, 'A'), row(3, '2026-12-01', -1000, 'B')], [], ctx({ account: bank }));
    expect(pb.toAdd.map((t) => t.kind)).toEqual(['income', 'expense']);
    const pc = planImport([row(2, '2026-12-01', 1000, 'A')], [], ctx());
    expect(pc.toAdd[0].kind).toBe('expense');
    expect(pc.toAdd[0].household).toBe(true);
  });
  it('householdFromMonth', () => {
    const p = planImport([row(2, '2026-09-30', -1, 'A'), row(3, '2026-10-01', -1, 'B')], [], ctx({ householdFromMonth: '2026-10' }));
    expect(p.toAdd.map((t) => t.household)).toEqual([false, true]);
  });
  it('sets month, source, sourceRef, ids, normalized merchant', () => {
    const p = planImport([row(7, '2026-12-01', -1, 'ｓｈｏｐ'), row(8, '2026-12-01', -2, 'b')], [], ctx());
    const t = p.toAdd[0];
    expect(t).toMatchObject({
      month: '2026-12', source: 'card_x', sourceRef: 'f.csv:7', merchant: 'SHOP', merchantRaw: 'ｓｈｏｐ',
      classifiedBy: 'unclassified', status: 'confirmed', memo: '', major: '', updatedAt: '2026-12-13T00:00:00Z',
      accountId: 'acc1',
    });
    expect(p.toAdd.map((x) => x.id)).toEqual(['me-20261201-0001', 'me-20261201-0002']);
    expect(p.period).toEqual({ from: '2026-12-01', to: '2026-12-01' });
  });
  it('counts unclassified after classifyFn, and reports skipped and null period', () => {
    const p = planImport([row(2, '2026-12-01', -1, 'A'), row(3, '2026-12-03', -1, 'B')], [9],
      ctx({ classifyFn: (t) => (t.merchant === 'A' ? { ...t, major: '食費' } : { ...t, major: '未分類' }) }));
    expect(p.unclassified).toBe(1);
    expect(p.skippedRows).toEqual([9]);
    expect(p.period).toEqual({ from: '2026-12-01', to: '2026-12-03' });
    expect(planImport([], [], ctx()).period).toBeNull();
  });
});
