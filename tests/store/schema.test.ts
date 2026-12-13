import { describe, expect, it } from 'vitest';
import type { HouseholdTransaction, ImportDefinition, Transaction } from '../../src/domain/types';
import {
  ACCOUNTS, DEFINITIONS, HOUSEHOLD_SHEETS, HOUSEHOLD_TRANSACTIONS, PERSONAL_SHEETS, PERSONAL_TRANSACTIONS,
  RULES, fromRow, toCells, toRow, type SheetDef,
} from '../../src/store/schema';

const cells = (d: SheetDef, o: unknown, h: string[] = d.columns.map((c) => c.header)): string[] => toCells(toRow(d, o), h);

const tx: Transaction = {
  id: '20260105-0001', date: '2026-01-05', month: '2026-01', amount: -1280, accountId: 'a1', payerId: 'm1',
  merchantRaw: 'ｾﾌﾞﾝ', merchant: 'セブン', major: '食費', minor: 'コンビニ', kind: 'expense', household: true,
  status: 'provisional', classifiedBy: 'rule', source: 'mf', sourceRef: 'x.csv:3', dedupKey: 'k', memo: '', updatedAt: '2026-01-05T00:00:00Z',
};

describe('schema', () => {
  it('round trips transaction', () => {
    const row = cells(PERSONAL_TRANSACTIONS, tx);
    expect(row).toContain('支出');
    expect(row).toContain('-1280');
    expect(row).toContain('TRUE');
    expect(fromRow<Transaction>(PERSONAL_TRANSACTIONS, PERSONAL_SHEETS['明細'], row)).toEqual(tx);
  });

  it('round trips household transaction, account and definition', () => {
    const h: HouseholdTransaction = { ...tx, ownerId: 'm1', registeredBy: 'm2', excluded: true };
    delete (h as unknown as Record<string, unknown>).kind;
    delete (h as unknown as Record<string, unknown>).household;
    const row = cells(HOUSEHOLD_TRANSACTIONS, h);
    expect(fromRow(HOUSEHOLD_TRANSACTIONS, HOUSEHOLD_SHEETS['明細'], row)).toEqual(h);
    const acc = { id: 'a1', name: 'カード', type: 'card', ownerId: 'm1', definitionId: 'mf', primaryHolderId: 'm1', cutoverDate: '', mfAliases: ['楽天', 'x'] };
    const arow = cells(ACCOUNTS, acc);
    expect(arow).toContain('["楽天","x"]');
    expect(fromRow(ACCOUNTS, PERSONAL_SHEETS['口座'], arow)).toEqual(acc);
    const d: ImportDefinition = {
      id: 'd1', name: 'D', accountType: 'bank', builtin: false, detect: { headerIncludes: ['a'] },
      columns: { date: 'd', merchant: 'm', amount: 'a' }, amountSign: 'expense-negative', kindRules: [],
    };
    expect(fromRow(DEFINITIONS, PERSONAL_SHEETS['取込定義'], cells(DEFINITIONS, d))).toEqual(d);
  });

  it('reads columns by header name', () => {
    const header = [...PERSONAL_SHEETS['明細']].reverse();
    const row = [...cells(PERSONAL_TRANSACTIONS, tx)].reverse();
    expect(fromRow(PERSONAL_TRANSACTIONS, header, row)).toEqual(tx);
    expect(cells(PERSONAL_TRANSACTIONS, tx, header)).toEqual(row);
  });

  it('allows empty rule kind', () => {
    const r = { priority: 1, match: 'contains', keyword: 'k', accountId: '', major: '食費', minor: '', kind: '', excludeFromHousehold: false };
    expect(fromRow(RULES, HOUSEHOLD_SHEETS['分類ルール'], cells(RULES, r))).toEqual(r);
  });

  it('throws naming sheet, column and id on malformed values', () => {
    const header = PERSONAL_SHEETS['明細'];
    const bad = cells(PERSONAL_TRANSACTIONS, tx);
    bad[header.indexOf('金額')] = 'abc';
    expect(() => fromRow(PERSONAL_TRANSACTIONS, header, bad)).toThrow(/明細.*金額.*20260105-0001/);
    const bad2 = cells(PERSONAL_TRANSACTIONS, tx);
    bad2[header.indexOf('種別')] = '謎';
    expect(() => fromRow(PERSONAL_TRANSACTIONS, header, bad2)).toThrow(/明細.*種別.*20260105-0001/);
  });

  it('throws at write time on non-integer amounts and non-boolean flags', () => {
    expect(() => toRow(PERSONAL_TRANSACTIONS, { ...tx, amount: NaN })).toThrow(/金額/);
    expect(() => toRow(PERSONAL_TRANSACTIONS, { ...tx, amount: 1.5 })).toThrow(/金額/);
    expect(() => toRow(PERSONAL_TRANSACTIONS, { ...tx, household: 'yes' })).toThrow(/家計対象/);
  });

  it('rejects definition JSON that is not an object or has a different id', () => {
    const h = PERSONAL_SHEETS['取込定義'];
    expect(() => fromRow(DEFINITIONS, h, ['d1', '[1]'])).toThrow(/取込定義.*定義/);
    expect(() => fromRow(DEFINITIONS, h, ['d1', '{"id":"d2"}'])).toThrow(/取込定義.*定義/);
  });
});
