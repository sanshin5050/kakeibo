import { describe, it, expect } from 'vitest';
import { planMfImport } from '../../src/import/mfPlan';
import { MF_DEFINITION } from '../../src/import/builtin/mf';
import type { Account, ParsedRow, Transaction } from '../../src/domain/types';

const acc = (id: string): Account => ({
  id, name: id, type: 'bank', ownerId: 'me', definitionId: 'mf_me', primaryHolderId: 'me', cutoverDate: '', mfAliases: [],
});
const row = (n: number, inst: string, m: string): ParsedRow =>
  ({ rowNumber: n, date: '2026-12-01', amount: -100, merchantRaw: m, institution: inst });
const base = { definition: MF_DEFINITION, memberId: 'me', existing: [], classifyFn: (t: Transaction) => t, now: 'n', fileName: 'mf.csv' };

describe('planMfImport', () => {
  it('gives unique ids across institutions on the same date', () => {
    const rows = [row(2, 'A', 'x'), row(3, 'B', 'y'), row(4, 'A', 'z')];
    const r = planMfImport(rows, [], (i) => acc('acc_' + i), new Set(), base);
    const ids = r.plan.toAdd.map((t) => t.id);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    expect(ids.every((i) => i.startsWith('me-'))).toBe(true);
  });
  it('keeps both aliases when two institutions map to one account', () => {
    const r = planMfImport([row(2, 'A', 'x'), row(3, 'B', 'y')], [], () => acc('one'), new Set(['one']), base);
    expect(r.accounts).toHaveLength(1);
    expect(r.accounts[0].mfAliases).toEqual(['A', 'B']);
    expect(r.accountsChanged).toBe(true);
  });
  it('never saves an empty institution as an alias; unchanged accounts are not flagged', () => {
    const r = planMfImport([row(2, '', 'x')], [], () => acc('one'), new Set(['one']), base);
    expect(r.accounts[0].mfAliases).toEqual([]);
    expect(r.accountsChanged).toBe(false);
  });
  it('sums counts and period', () => {
    const r = planMfImport([row(2, 'A', 'x'), row(3, 'B', 'y')], [4], (i) => acc(i), new Set(), base);
    expect(r.plan.skippedRows).toEqual([4]);
    expect(r.plan.period).toEqual({ from: '2026-12-01', to: '2026-12-01' });
  });
});
