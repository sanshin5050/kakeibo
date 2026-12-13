import { effectiveBudgets } from './budget';
import type { Budget, CategoryMajor, Group, HouseholdTransaction, Member, Transaction } from './types';

export interface GroupSummary { groupId: string; budget: number; spent: number; remaining: number; rate: number | null }
export interface MajorSummary {
  major: string; spent: number;
  /** Effective category budget (carried forward), or null when the category has none. */
  budget: number | null; remaining: number | null; rate: number | null;
}
export interface HouseholdMonthSummary {
  month: string; total: number; groups: GroupSummary[];
  byMajor: MajorSummary[];
  crossPayments: { payerGroupId: string; ownerGroupId: string; amount: number }[];
  unclassified: number;
}

export function summarizeHouseholdMonth(
  month: string, txs: HouseholdTransaction[], members: Member[], groups: Group[],
  categories: CategoryMajor[], budgets: Budget[], defaultGroupId: string,
): HouseholdMonthSummary {
  const ownerOf = new Map(categories.map((c) => [c.major, c.groupId]));
  const payerGroup = new Map(members.map((m) => [m.id, m.groupId]));
  const spentByGroup = new Map<string, number>();
  const byMajor = new Map<string, number>();
  const eff = effectiveBudgets(budgets, month);
  const cross = new Map<string, { payerGroupId: string; ownerGroupId: string; amount: number }>();
  let total = 0;
  let unclassified = 0;
  for (const t of txs) {
    if (t.month !== month || t.excluded) continue;
    const spent = -t.amount;
    const ownerGroupId = ownerOf.get(t.major) || defaultGroupId;
    total += spent;
    if (t.major === '未分類') unclassified++;
    spentByGroup.set(ownerGroupId, (spentByGroup.get(ownerGroupId) ?? 0) + spent);
    byMajor.set(t.major, (byMajor.get(t.major) ?? 0) + spent);
    const payerGroupId = payerGroup.get(t.payerId);
    if (payerGroupId !== undefined && payerGroupId !== ownerGroupId) {
      const key = `${payerGroupId}\u0000${ownerGroupId}`;
      const e = cross.get(key) ?? { payerGroupId, ownerGroupId, amount: 0 };
      e.amount += spent;
      cross.set(key, e);
    }
  }
  return {
    month,
    total,
    groups: groups.map((gr) => {
      const budget = eff.groups.get(gr.id) ?? 0;
      const spent = spentByGroup.get(gr.id) ?? 0;
      return { groupId: gr.id, budget, spent, remaining: budget - spent, rate: budget > 0 ? spent / budget : null };
    }),
    byMajor: [...new Set([...byMajor.keys(), ...eff.majors.keys()])]
      .map((major) => {
        const spent = byMajor.get(major) ?? 0;
        const budget = eff.majors.get(major) ?? null;
        return {
          major, spent, budget,
          remaining: budget === null ? null : budget - spent,
          rate: budget === null ? null : spent / budget,
        };
      })
      .filter((m) => m.spent !== 0 || m.budget !== null)
      .sort((a, b) => b.spent - a.spent || (a.major < b.major ? -1 : a.major > b.major ? 1 : 0)),
    crossPayments: [...cross.values()].filter((c) => c.amount !== 0),
    unclassified,
  };
}

export function summarizePersonalMonth(month: string, txs: Transaction[]) {
  let income = 0, householdSpent = 0, personalSpent = 0;
  for (const t of txs) {
    if (t.month !== month) continue;
    if (t.kind === 'income') income += t.amount;
    else if (t.kind === 'expense') {
      if (t.household) householdSpent -= t.amount;
      else personalSpent -= t.amount;
    }
  }
  return { income, spent: householdSpent + personalSpent, householdSpent, personalSpent };
}

function prevMonth(m: string): string {
  const y = Number(m.slice(0, 4));
  const mo = Number(m.slice(5, 7));
  const [ny, nm] = mo === 1 ? [y - 1, 12] : [y, mo - 1];
  return `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}`;
}

export function monthlyTrend<T extends { month: string; amount: number }>(
  txs: T[], endMonth: string, months: number, keyOf: (t: T) => string,
): { month: string; values: Record<string, number> }[] {
  const window: string[] = [];
  for (let m = endMonth, i = 0; i < months; i++, m = prevMonth(m)) window.unshift(m);
  const rows = new Map(window.map((m) => [m, {} as Record<string, number>]));
  const keys = new Set<string>();
  for (const t of txs) {
    const bucket = rows.get(t.month);
    if (!bucket) continue;
    const k = keyOf(t);
    keys.add(k);
    bucket[k] = (bucket[k] ?? 0) + t.amount;
  }
  return window.map((month) => {
    const values: Record<string, number> = {};
    for (const k of keys) values[k] = rows.get(month)![k] ?? 0;
    return { month, values };
  });
}
