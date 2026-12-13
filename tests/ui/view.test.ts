import { describe, expect, it } from 'vitest';
import { abbrevYen, categorySlot, dayLabel, diffLabel, groupByDay, monthLabel, niceMax, shiftMonth, withShare } from '../../src/ui/view';

const yen = (n: number) => '¥' + n.toLocaleString('ja-JP');

describe('view helpers', () => {
  it('formats months and days', () => {
    expect(monthLabel('2026-12')).toBe('2026年12月');
    expect(dayLabel('2026-12-13')).toBe('12月13日（日）');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });
  it('groups consecutive days with totals', () => {
    const g = groupByDay([{ date: 'a', v: 1 }, { date: 'a', v: 2 }, { date: 'b', v: 5 }], (t) => t.v);
    expect(g.map((x) => [x.date, x.items.length, x.total])).toEqual([['a', 2, 3], ['b', 1, 5]]);
  });
  it('assigns stable category slots', () => {
    const cats = Array.from({ length: 10 }, (_, i) => ({ major: `c${i}`, minors: [], groupId: '' }));
    expect(categorySlot('c0', cats)).toBe('1');
    expect(categorySlot('c7', cats)).toBe('8');
    expect(categorySlot('c8', cats)).toBe('x');
    expect(categorySlot('未分類', cats)).toBe('x');
    expect(categorySlot('nope', cats)).toBe('x');
  });
  it('computes shares', () => {
    const r = withShare([{ spent: 300 }, { spent: 100 }], 400);
    expect(r[0]).toMatchObject({ share: 0.75, rel: 1 });
    expect(r[1].rel).toBeCloseTo(1 / 3);
    expect(withShare([], 0)).toEqual([]);
  });
  it('abbreviates and rounds axis values', () => {
    expect(abbrevYen(100000)).toBe('10万');
    expect(abbrevYen(75000)).toBe('7.5万');
    expect(abbrevYen(500)).toBe('500');
    expect(niceMax(66060)).toBe(100000);
    expect(niceMax(0)).toBe(1000);
  });
  it('labels differences', () => {
    expect(diffLabel(150, 100, yen)).toBe('+¥50');
    expect(diffLabel(100, 150, yen)).toBe('−¥50');
    expect(diffLabel(100, 100, yen)).toBe('±¥0');
  });
});
