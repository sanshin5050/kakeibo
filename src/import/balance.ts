import type { ParsedRow } from '../domain/types';

export interface LatestBalance { accountId: string; date: string; balance: number }

/**
 * One balance per account from the rows that carry one: the row with the max date, and on a tie
 * the last such row in file order. `accountIdOf` maps a row to its account.
 */
export function latestBalances(rows: ParsedRow[], accountIdOf: (row: ParsedRow) => string): LatestBalance[] {
  const best = new Map<string, LatestBalance>();
  for (const r of rows) {
    if (r.balance === undefined) continue;
    const accountId = accountIdOf(r);
    const cur = best.get(accountId);
    if (!cur || r.date >= cur.date) best.set(accountId, { accountId, date: r.date, balance: r.balance });
  }
  return [...best.values()];
}
