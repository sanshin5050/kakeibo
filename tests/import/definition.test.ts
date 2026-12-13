import { describe, it, expect } from 'vitest';
import { applyDefinition, parseDate } from '../../src/import/definition';
import type { ImportDefinition } from '../../src/domain/types';

const base: ImportDefinition = {
  id: 't', name: 't', accountType: 'card', builtin: false,
  detect: { headerIncludes: ['日付', '利用先'] },
  columns: { date: '日付', merchant: '利用先', amount: '金額' },
  amountSign: 'expense-positive',
  kindRules: [],
};

describe('parseDate', () => {
  it('reads common formats', () => {
    for (const s of ['2026/12/3', '2026/12/03', '2026-12-03', '20261203', '2026年12月3日']) {
      expect(parseDate(s)).toBe('2026-12-03');
    }
  });
  it('returns null otherwise', () => {
    for (const s of ['', '合計', '2026/13/01', '2026/12/32', '12/3']) expect(parseDate(s)).toBeNull();
  });
});

describe('applyDefinition', () => {
  const header = ['日付', '利用先', '金額'];
  it('amount column expense-positive', () => {
    const r = applyDefinition([header, ['2026/12/1', 'A', '1,280'], ['2026/12/2', 'B', '-500']], base);
    expect(r.rows.map((x) => x.amount)).toEqual([-1280, 500]);
    expect(r.rows[0].rowNumber).toBe(2);
  });
  it('strips yen and spaces', () => {
    const r = applyDefinition([header, ['2026/12/1', 'A', '¥ 1,000円']], base);
    expect(r.rows[0].amount).toBe(-1000);
  });
  it('outflow and inflow columns', () => {
    const def = { ...base, columns: { date: '日付', merchant: '利用先', outflow: '出金', inflow: '入金' } };
    const r = applyDefinition(
      [['日付', '利用先', '出金', '入金'], ['2026/12/1', 'A', '3,000', ''], ['2026/12/2', 'B', '', '250,000']],
      def,
    );
    expect(r.rows.map((x) => x.amount)).toEqual([-3000, 250000]);
  });
  it('skips total row and blank rows', () => {
    const r = applyDefinition([header, ['2026/12/1', 'A', '100'], [''], ['合計', '', '12,345']], base);
    expect(r.rows).toHaveLength(1);
    expect(r.skipped).toEqual([3, 4]);
  });
  it('finds header after preamble rows', () => {
    const r = applyDefinition([['title'], header, ['2026/12/1', 'A', '100']], base);
    expect(r.rows[0].rowNumber).toBe(3);
  });
  it('kindRules', () => {
    const def = { ...base, kindRules: [{ contains: 'ラクテンカード', kind: 'transfer' as const }] };
    const r = applyDefinition([header, ['2026/12/1', 'ラクテンカードサービス', '5000']], def);
    expect(r.rows[0].kind).toBe('transfer');
  });
  it('user column', () => {
    const def = { ...base, columns: { ...base.columns, user: '利用者' } };
    const r = applyDefinition([['日付', '利用先', '金額', '利用者'], ['2026/12/1', 'A', '1', '花子']], def);
    expect(r.rows[0].user).toBe('花子');
  });
  it('returns nothing when header is missing', () => {
    expect(applyDefinition([['x'], ['y']], base)).toEqual({ rows: [], skipped: [] });
  });
});
