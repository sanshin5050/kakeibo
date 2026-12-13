// View-only helpers (formatting, grouping, colour slots). No data rules live here.
import type { CategoryMajor } from '../domain/types';

export function shiftMonth(m: string, d: number): string {
  const idx = Number(m.slice(0, 4)) * 12 + (Number(m.slice(5, 7)) - 1) + d;
  return `${String(Math.floor(idx / 12)).padStart(4, '0')}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

/** '2026-12' -> '2026年12月' */
export function monthLabel(m: string): string {
  return `${Number(m.slice(0, 4))}年${Number(m.slice(5, 7))}月`;
}

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];

/** '2026-12-13' -> '12月13日（土）' */
export function dayLabel(date: string): string {
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7)), d = Number(date.slice(8, 10));
  return `${m}月${d}日（${WEEK[new Date(y, m - 1, d).getDay()]}）`;
}

/** Groups items (already sorted) into consecutive days. `total` is the sum of `amountOf` for the day. */
export function groupByDay<T extends { date: string }>(
  items: T[], amountOf: (t: T) => number,
): { date: string; items: T[]; total: number }[] {
  const out: { date: string; items: T[]; total: number }[] = [];
  for (const t of items) {
    const last = out[out.length - 1];
    if (last && last.date === t.date) {
      last.items.push(t);
      last.total += amountOf(t);
    } else out.push({ date: t.date, items: [t], total: amountOf(t) });
  }
  return out;
}

/** CSS slot for a category: 1..8 by position in the category list, 'x' (gray) for 未分類 or beyond 8. */
export function categorySlot(major: string, categories: CategoryMajor[]): string {
  if (major === '未分類') return 'x';
  const i = categories.findIndex((c) => c.major === major);
  return i < 0 || i >= 8 ? 'x' : String(i + 1);
}

/** Rows with share (0..1 of total) and bar length (0..1 of the largest). */
export function withShare<T extends { spent: number }>(rows: T[], total: number): (T & { share: number; rel: number })[] {
  const max = Math.max(1, ...rows.map((r) => r.spent));
  return rows.map((r) => ({ ...r, share: total > 0 ? r.spent / total : 0, rel: r.spent / max }));
}

/** 100000 -> '10万', 75000 -> '7.5万', 3000 -> '3千' */
export function abbrevYen(n: number): string {
  if (n >= 10000) return `${Math.round(n / 1000) / 10}万`;
  if (n >= 1000) return `${Math.round(n / 100) / 10}千`;
  return String(Math.round(n));
}

/** Smallest "round" ceiling for a chart axis. */
export function niceMax(v: number): number {
  if (v <= 0) return 1000;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * p >= v) return k * p;
  return 10 * p;
}

/** '+¥1,200' / '−¥300' / '±¥0' (plain text, no judgement). */
export function diffLabel(cur: number, prev: number, fmt: (n: number) => string): string {
  const d = Math.round(cur - prev);
  if (d === 0) return `±${fmt(0)}`;
  return d > 0 ? `+${fmt(d)}` : `−${fmt(-d)}`;
}
