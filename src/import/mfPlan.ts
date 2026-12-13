import type { Account, ParsedRow } from '../domain/types';
import { planImport, type ImportContext, type ImportPlan } from './plan';

export interface MfPlan {
  /** One entry per institution, in first-seen order. */
  institutions: string[];
  /** Distinct accounts used, with every mapped institution added to mfAliases ('' is never added). */
  accounts: Account[];
  /** True when an account is new or gained an alias. */
  accountsChanged: boolean;
  plan: ImportPlan;
}

/**
 * Plans an MF file that may span several institutions. `accountFor` returns the account an
 * institution maps to (several institutions may map to the same account). Ids are reserved
 * across parts so they never collide.
 */
export function planMfImport(
  rows: ParsedRow[],
  skipped: number[],
  accountFor: (institution: string) => Account,
  existingAccountIds: Set<string>,
  base: Omit<ImportContext, 'account'>,
): MfPlan {
  const groups = new Map<string, ParsedRow[]>();
  for (const r of rows) groups.set(r.institution ?? '', [...(groups.get(r.institution ?? '') ?? []), r]);

  const accounts = new Map<string, Account>();
  const originalAliases = new Map<string, number>();
  for (const inst of groups.keys()) {
    const a = accountFor(inst);
    const cur = accounts.get(a.id) ?? a;
    if (!accounts.has(a.id)) originalAliases.set(a.id, a.mfAliases.length);
    accounts.set(a.id, inst !== '' && !cur.mfAliases.includes(inst) ? { ...cur, mfAliases: [...cur.mfAliases, inst] } : cur);
  }

  const reserved = new Set(base.reservedIds ?? []);
  const parts: ImportPlan[] = [];
  for (const [inst, group] of groups) {
    const account = accounts.get(accountFor(inst).id) as Account;
    const plan = planImport(group, [], { ...base, account, reservedIds: reserved });
    for (const t of plan.toAdd) reserved.add(t.id);
    parts.push(plan);
  }
  const dates = parts.flatMap((p) => (p.period ? [p.period.from, p.period.to] : [])).sort();
  const sum = (f: (p: ImportPlan) => number) => parts.reduce((n, p) => n + f(p), 0);
  return {
    institutions: [...groups.keys()],
    accounts: [...accounts.values()],
    accountsChanged: [...accounts.values()].some(
      (a) => !existingAccountIds.has(a.id) || a.mfAliases.length !== originalAliases.get(a.id),
    ),
    plan: {
      toAdd: parts.flatMap((p) => p.toAdd), duplicates: sum((p) => p.duplicates), outOfRange: sum((p) => p.outOfRange),
      skippedRows: skipped, unclassified: sum((p) => p.unclassified), removeIds: parts.flatMap((p) => p.removeIds),
      newCutoverDate: null, period: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null,
    },
  };
}
