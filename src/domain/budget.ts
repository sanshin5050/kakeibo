import type { Budget } from './types';

/**
 * The budget that applies to `month`: for every key (group id when `major === ''`, otherwise the 大項目)
 * the amount from the latest month <= `month`. An amount of 0 means "no budget from that month on".
 * Category budgets are keyed by 大項目 only, so moving a category to another group keeps its budget.
 */
export function effectiveBudgets(budgets: Budget[], month: string): { groups: Map<string, number>; majors: Map<string, number> } {
  const latest = new Map<string, { month: string; amount: number }>();
  for (const x of budgets) {
    if (x.month > month) continue;
    const key = x.major === '' ? `g\u0000${x.groupId}` : `m\u0000${x.major}`;
    const cur = latest.get(key);
    if (!cur || x.month > cur.month) latest.set(key, { month: x.month, amount: x.amount });
    else if (x.month === cur.month) cur.amount += x.amount;
  }
  const groups = new Map<string, number>();
  const majors = new Map<string, number>();
  for (const [key, v] of latest) {
    if (v.amount <= 0) continue;
    const name = key.slice(2);
    (key[0] === 'g' ? groups : majors).set(name, v.amount);
  }
  return { groups, majors };
}
