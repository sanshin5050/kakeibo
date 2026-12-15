import { describe, expect, it } from 'vitest';
import { accountTypeLabel, assetSeries, dateLabel, latestBalance } from '../../src/ui/assets';
import type { Account } from '../../src/domain/types';

const acct = (id: string): Account => ({
  id, name: id, type: 'bank', ownerId: 'm', definitionId: '', primaryHolderId: 'm', cutoverDate: '', mfAliases: [],
});
const bal = (accountId: string, date: string, balance: number) => ({ accountId, date, balance });

describe('latestBalance', () => {
  const bs = [bal('a', '2026-10-31', 100), bal('a', '2026-11-30', 200), bal('b', '2026-11-05', 9)];
  it('picks the latest on or before the date', () => {
    expect(latestBalance(bs, 'a', '2026-11-29')).toEqual({ balance: 100, date: '2026-10-31' });
    expect(latestBalance(bs, 'a', '2026-11-30')).toEqual({ balance: 200, date: '2026-11-30' });
    expect(latestBalance(bs, 'a', '2026-12-31')).toEqual({ balance: 200, date: '2026-11-30' });
  });
  it('returns null when nothing qualifies', () => {
    expect(latestBalance(bs, 'a', '2026-10-30')).toBeNull();
    expect(latestBalance(bs, 'zzz', '2026-12-31')).toBeNull();
  });
});

describe('assetSeries', () => {
  const accounts = [acct('a'), acct('b')];
  const bs = [bal('a', '2026-10-31', 100), bal('a', '2026-11-30', 200), bal('b', '2026-11-05', 50)];
  it('sums the latest balance of every account per month, with gaps as null', () => {
    expect(assetSeries(accounts, bs, ['2026-09', '2026-10', '2026-11', '2026-12'])).toEqual([
      { month: '2026-09', total: null },
      { month: '2026-10', total: 100 },
      { month: '2026-11', total: 250 },
      { month: '2026-12', total: 250 },
    ]);
  });
  it('ignores balances of accounts that are not passed in', () => {
    expect(assetSeries([acct('b')], bs, ['2026-11'])).toEqual([{ month: '2026-11', total: 50 }]);
  });
});

describe('labels', () => {
  it('formats dates and account types', () => {
    expect(dateLabel('2026-12-03')).toBe('2026年12月3日');
    expect(accountTypeLabel('bank')).toBe('銀行');
    expect(accountTypeLabel('securities')).toBe('証券');
    expect(accountTypeLabel('emoney')).toBe('電子マネー');
  });
});
