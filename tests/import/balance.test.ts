import { describe, expect, it } from 'vitest';
import { latestBalances } from '../../src/import/balance';
import type { ParsedRow } from '../../src/domain/types';

const row = (date: string, balance: number | undefined, institution = ''): ParsedRow => ({
  rowNumber: 1, date, amount: -100, merchantRaw: 'x', ...(balance === undefined ? {} : { balance }), institution,
});

describe('latestBalances', () => {
  it('takes the row with the max date, and the last one in file order on a tie', () => {
    const rows = [row('2026-12-03', 700), row('2026-12-05', 500), row('2026-12-05', 400), row('2026-12-04', 450)];
    expect(latestBalances(rows, () => 'a1')).toEqual([{ accountId: 'a1', date: '2026-12-05', balance: 400 }]);
  });
  it('ignores rows without a balance and keeps accounts apart', () => {
    const rows = [row('2026-12-01', 10, 'x'), row('2026-12-02', undefined, 'x'), row('2026-12-01', 20, 'y')];
    expect(latestBalances(rows, (r) => `acct-${r.institution}`)).toEqual([
      { accountId: 'acct-x', date: '2026-12-01', balance: 10 },
      { accountId: 'acct-y', date: '2026-12-01', balance: 20 },
    ]);
  });
  it('returns nothing when no row carries a balance', () => {
    expect(latestBalances([row('2026-12-01', undefined)], () => 'a1')).toEqual([]);
  });
});
