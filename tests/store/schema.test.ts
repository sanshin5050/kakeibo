import { describe, expect, it } from 'vitest';
import type { HouseholdTransaction, ImportDefinition, Transaction } from '../../src/domain/types';
import {
  ACCOUNTS, DEFINITIONS, HOUSEHOLD_SHEETS, HOUSEHOLD_TRANSACTIONS, PERSONAL_SHEETS, PERSONAL_TRANSACTIONS,
  RULES, fromRow, toRow,
} from '../../src/store/schema';

const tx: Transaction = {
  id: '20260105-0001', date: '2026-01-05', month: '2026-01', amount: -1280, accountId: 'a1', payerId: 'm1',
  merchantRaw: 'ｾﾌﾞﾝ', merchant: 'セブン', major: '食費', minor: 'コンビニ', kind: 'expense', household: true,
  status: 'provisional', classifiedBy: 'rule', source: 'mf', sourceRef: 'x.csv:3', dedupKey: 'k', memo: '', updatedAt: '2026-01-05T00:00:00Z',
};

describe('schema', () => {
  it('round trips transaction', () => {
    const row = toRow(PERSONAL_TRANSACTIONS, tx);
    expect(row).toContain('支出');
    expect(row).toContain('-1280');
    expect(row).toContain('TRUE');
    expect(fromRow<Transaction>(PERSONAL_TRANSACTIONS, PERSONAL_SHEETS['明細'], row)).toEqual(tx);
  });

  it('round trips household transaction, account and definition', () => {
    const h: HouseholdTransaction = { ...tx, ownerId: 'm1', registeredBy: 'm2', excluded: true };
    delete (h as unknown as Record<string, unknown>).kind;
    delete (h as unknown as Record<string, unknown>).household;
    const row = toRow(HOUSEHOLD_TRANSACTIONS, h);
    expect(fromRow(HOUSEHOLD_TRANSACTIONS, HOUSEHOLD_SHEETS['明細'], row)).toEqual(h);
    const acc = { id: 'a1', name: 'カード', type: 'card', ownerId: 'm1', definitionId: 'mf', primaryHolderId: 'm1', cutoverDate: '', mfAliases: ['楽天', 'x'] };
    const arow = toRow(ACCOUNTS, acc);
    expect(arow).toContain('["楽天","x"]');
    expect(fromRow(ACCOUNTS, PERSONAL_SHEETS['口座'], arow)).toEqual(acc);
    const d: ImportDefinition = {
      id: 'd1', name: 'D', accountType: 'bank', builtin: false, detect: { headerIncludes: ['a'] },
      columns: { date: 'd', merchant: 'm', amount: 'a' }, amountSign: 'expense-negative', kindRules: [],
    };
    expect(fromRow(DEFINITIONS, PERSONAL_SHEETS['取込定義'], toRow(DEFINITIONS, d))).toEqual(d);
  });

  it('reads columns by header name', () => {
    const header = [...PERSONAL_SHEETS['明細']].reverse();
    const row = [...toRow(PERSONAL_TRANSACTIONS, tx)].reverse();
    expect(fromRow(PERSONAL_TRANSACTIONS, header, row)).toEqual(tx);
    expect(toRow(PERSONAL_TRANSACTIONS, tx, header)).toEqual(row);
  });

  it('allows empty rule kind', () => {
    const r = { priority: 1, match: 'contains', keyword: 'k', accountId: '', major: '食費', minor: '', kind: '', excludeFromHousehold: false };
    expect(fromRow(RULES, HOUSEHOLD_SHEETS['分類ルール'], toRow(RULES, r))).toEqual(r);
  });

  it('throws naming sheet, column and id on malformed values', () => {
    const header = PERSONAL_SHEETS['明細'];
    const bad = toRow(PERSONAL_TRANSACTIONS, tx);
    bad[header.indexOf('金額')] = 'abc';
    expect(() => fromRow(PERSONAL_TRANSACTIONS, header, bad)).toThrow(/明細.*金額.*20260105-0001/);
    const bad2 = toRow(PERSONAL_TRANSACTIONS, tx);
    bad2[header.indexOf('種別')] = '謎';
    expect(() => fromRow(PERSONAL_TRANSACTIONS, header, bad2)).toThrow(/明細.*種別.*20260105-0001/);
  });
});
