import { describe, it, expect } from 'vitest';
import { summarizeHouseholdMonth, summarizePersonalMonth, monthlyTrend } from '../../src/domain/summary';
import type { Budget, CategoryMajor, Group, HouseholdTransaction, Member, Transaction } from '../../src/domain/types';

const M = '2026-12';
const groups: Group[] = [{ id: 'self', name: '自分' }, { id: 'parents', name: '父母' }];
const members: Member[] = [
  { id: 'me', name: '本人', email: '', groupId: 'self', joinedAt: '' },
  { id: 'dad', name: '父', email: '', groupId: 'parents', joinedAt: '' },
  { id: 'mom', name: '母', email: '', groupId: 'parents', joinedAt: '' },
];
const cats: CategoryMajor[] = [
  { major: '食費', minors: [], groupId: 'parents' },
  { major: '日用品', minors: [], groupId: '' },
];
const htx = (over: Partial<HouseholdTransaction> = {}): HouseholdTransaction => ({
  id: '1', date: '2026-12-01', month: M, amount: -3000, accountId: 'a1', payerId: 'me',
  merchantRaw: 'x', merchant: 'x', major: '食費', minor: '', status: 'confirmed', classifiedBy: 'manual',
  source: 's', sourceRef: 'r', dedupKey: 'k', memo: '', updatedAt: '', ownerId: 'me', registeredBy: 'me', excluded: false, ...over,
});
const sum = (txs: HouseholdTransaction[], budgets: Budget[] = []) =>
  summarizeHouseholdMonth(M, txs, members, groups, cats, budgets, 'self');
const g = (s: ReturnType<typeof sum>, id: string) => s.groups.find((x) => x.groupId === id)!;

describe('summarizeHouseholdMonth', () => {
  it('assigns spend to category owner group not payer', () => {
    const s = sum([htx()]);
    expect(g(s, 'parents').spent).toBe(3000);
    expect(g(s, 'self').spent).toBe(0);
    expect(s.crossPayments).toEqual([{ payerGroupId: 'self', ownerGroupId: 'parents', amount: 3000 }]);
    expect(s.total).toBe(3000);
  });
  it('no cross payment within the same group', () => {
    expect(sum([htx({ payerId: 'dad' })]).crossPayments).toEqual([]);
  });
  it('refund reduces spent', () => {
    const s = sum([htx({ amount: -5000 }), htx({ id: '2', amount: 2000 })]);
    expect(g(s, 'parents').spent).toBe(3000);
  });
  it('excluded rows ignored', () => {
    const s = sum([htx({ excluded: true }), htx({ id: '2', month: '2026-11' })]);
    expect(s.total).toBe(0);
  });
  it('budget remaining and rate', () => {
    const budgets: Budget[] = [
      { month: M, groupId: 'parents', amount: 250000, major: '' },
      { month: M, groupId: 'parents', amount: 50000, major: '食費' },
    ];
    const s = sum([htx({ amount: -182000 })], budgets);
    expect(g(s, 'parents').remaining).toBe(68000);
    expect(g(s, 'parents').rate).toBeCloseTo(0.728);
    expect(g(s, 'self').rate).toBeNull();
  });
  it('group budgets carry forward from earlier months', () => {
    const s = sum([htx({ amount: -1000 })], [{ month: '2026-10', groupId: 'parents', amount: 4000, major: '' }]);
    expect(g(s, 'parents').budget).toBe(4000);
    expect(g(s, 'parents').remaining).toBe(3000);
  });
  it('byMajor carries category budget, spent, remaining and rate', () => {
    const s = sum([htx({ amount: -6000 }), htx({ id: '2', major: '日用品', amount: -500 })], [
      { month: '2026-10', groupId: 'parents', amount: 5000, major: '食費' },
    ]);
    const food = s.byMajor.find((m) => m.major === '食費')!;
    expect(food).toMatchObject({ spent: 6000, budget: 5000, remaining: -1000 });
    expect(food.rate).toBeCloseTo(1.2);
    expect(s.byMajor.find((m) => m.major === '日用品')).toMatchObject({ budget: null, remaining: null, rate: null });
  });
  it('budgeted majors with no spending still appear, after spenders', () => {
    const s = sum([htx({ major: '日用品', amount: -500 })], [{ month: M, groupId: 'parents', amount: 9000, major: '食費' }]);
    expect(s.byMajor.map((m) => [m.major, m.spent])).toEqual([['日用品', 500], ['食費', 0]]);
    expect(s.byMajor[1]).toMatchObject({ budget: 9000, remaining: 9000, rate: 0 });
  });
  it('uses default group for unlisted majors, counts unclassified, sorts byMajor', () => {
    const s = sum([htx({ major: '未分類', amount: -100 }), htx({ id: '2', major: '日用品', amount: -500 }), htx({ id: '3' })]);
    expect(g(s, 'self').spent).toBe(600);
    expect(s.unclassified).toBe(1);
    expect(s.byMajor.map((b) => b.major)).toEqual(['食費', '日用品', '未分類']);
  });
  it('ignores cross payment for unknown payer', () => {
    expect(sum([htx({ payerId: 'ghost' })]).crossPayments).toEqual([]);
  });
});

describe('summarizePersonalMonth', () => {
  it('splits income, household and personal spend', () => {
    const t = (o: Partial<Transaction>): Transaction => ({
      id: '1', date: '2026-12-01', month: M, amount: -100, accountId: 'a', payerId: 'me', merchantRaw: '', merchant: '',
      major: '', minor: '', kind: 'expense', household: true, status: 'confirmed', classifiedBy: 'manual',
      source: '', sourceRef: '', dedupKey: '', memo: '', updatedAt: '', ...o,
    });
    const r = summarizePersonalMonth(M, [
      t({ amount: -1000 }), t({ amount: -400, household: false }), t({ amount: 300000, kind: 'income' }),
      t({ amount: -9999, kind: 'transfer' }), t({ amount: -777, month: '2026-11' }),
    ]);
    expect(r).toEqual({ income: 300000, spent: 1400, householdSpent: 1000, personalSpent: 400 });
  });
});

describe('monthlyTrend', () => {
  const r = (month: string, amount: number, k: string) => ({ month, amount, k });
  it('walks back across the year boundary', () => {
    const out = monthlyTrend([r('2026-12', 5, 'a')], '2027-01', 3, (t) => t.k);
    expect(out.map((o) => o.month)).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(out.map((o) => o.values)).toEqual([{ a: 0 }, { a: 5 }, { a: 0 }]);
  });
  it('fills every key in every month and sums', () => {
    const out = monthlyTrend([r('2026-12', 5, 'a'), r('2026-12', 2, 'a'), r('2026-11', 1, 'b'), r('2025-01', 9, 'c')], '2026-12', 2, (t) => t.k);
    expect(out).toEqual([{ month: '2026-11', values: { a: 0, b: 1 } }, { month: '2026-12', values: { a: 7, b: 0 } }]);
  });
  it('empty window yields empty values', () => {
    expect(monthlyTrend([], '2026-02', 2, () => 'x')).toEqual([
      { month: '2026-01', values: {} }, { month: '2026-02', values: {} },
    ]);
  });
});
