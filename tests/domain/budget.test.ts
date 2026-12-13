import { describe, expect, it } from 'vitest';
import { effectiveBudgets } from '../../src/domain/budget';
import type { Budget } from '../../src/domain/types';

const b = (month: string, groupId: string, amount: number, major = ''): Budget => ({ month, groupId, amount, major });

describe('effectiveBudgets', () => {
  it('carries the latest earlier row forward', () => {
    const e = effectiveBudgets([b('2026-10', 'g1', 1000), b('2026-10', 'g1', 500, '食費')], '2026-12');
    expect(e.groups.get('g1')).toBe(1000);
    expect(e.majors.get('食費')).toBe(500);
  });
  it('a later month overrides', () => {
    const e = effectiveBudgets([b('2026-10', 'g1', 1000), b('2026-11', 'g1', 2000)], '2026-12');
    expect(e.groups.get('g1')).toBe(2000);
  });
  it('amount 0 stops the carry-forward', () => {
    const e = effectiveBudgets([b('2026-10', 'g1', 1000), b('2026-11', 'g1', 0)], '2026-12');
    expect(e.groups.has('g1')).toBe(false);
  });
  it('ignores future months and months before the first row', () => {
    const rows = [b('2027-01', 'g1', 1000)];
    expect(effectiveBudgets(rows, '2026-12').groups.size).toBe(0);
    expect(effectiveBudgets(rows, '2027-01').groups.get('g1')).toBe(1000);
  });
  it('sums duplicate rows of the same month and key', () => {
    const e = effectiveBudgets([b('2026-11', 'g1', 8000), b('2026-11', 'g1', 2000), b('2026-11', 'g1', 300, '食費'), b('2026-11', 'g1', 200, '食費')], '2026-12');
    expect(e.groups.get('g1')).toBe(10000);
    expect(e.majors.get('食費')).toBe(500);
  });
  it('group and major keys are independent, and majors ignore groupId', () => {
    const e = effectiveBudgets([b('2026-10', 'g1', 700, '食費'), b('2026-11', 'g2', 900, '食費'), b('2026-11', 'g1', 5000)], '2026-12');
    expect(e.majors.get('食費')).toBe(900);
    expect(e.groups.get('g1')).toBe(5000);
    expect(e.groups.has('g2')).toBe(false);
  });
});
