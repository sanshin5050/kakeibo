import type { HouseholdTransaction, Transaction } from '../domain/types';

export interface SyncResult {
  personalUpdates: Transaction[];
  personalAdds: Transaction[];
  householdAdds: HouseholdTransaction[];
  /** Own household rows whose personal counterpart is no longer an expense (owner-only deletion). */
  householdDeletes: string[];
}

export function toHousehold(t: Transaction, ownerId: string, registeredBy: string): HouseholdTransaction {
  const h: Partial<Transaction> = { ...t };
  delete h.kind;
  delete h.household;
  return { ...(h as Omit<Transaction, 'kind' | 'household'>), ownerId, registeredBy, excluded: false };
}

export function pushToHousehold(
  personal: Transaction[],
  household: HouseholdTransaction[],
  memberId: string,
): HouseholdTransaction[] {
  const existing = new Set(household.map((h) => h.id));
  return personal
    .filter((t) => t.household && t.kind === 'expense' && !existing.has(t.id))
    .map((t) => toHousehold(t, memberId, memberId));
}

function toPersonal(h: HouseholdTransaction): Transaction {
  const p: Partial<HouseholdTransaction> = { ...h };
  delete p.ownerId;
  delete p.registeredBy;
  delete p.excluded;
  return { ...(p as Omit<HouseholdTransaction, 'ownerId' | 'registeredBy' | 'excluded'>), kind: 'expense', household: !h.excluded };
}

export function syncOnOpen(
  memberId: string,
  personal: Transaction[],
  household: HouseholdTransaction[],
): SyncResult {
  const byId = new Map(personal.map((t) => [t.id, t]));
  const personalUpdates: Transaction[] = [];
  const personalAdds: Transaction[] = [];
  const householdDeletes: string[] = [];

  for (const h of household) {
    if (h.ownerId !== memberId) continue;
    const p = byId.get(h.id);
    if (!p) {
      personalAdds.push(toPersonal(h));
      continue;
    }
    if (p.kind !== 'expense') {
      householdDeletes.push(h.id);
      continue;
    }
    let next = p;
    if (h.excluded && p.household) next = { ...next, household: false };
    if (h.updatedAt > p.updatedAt) {
      next = {
        ...next,
        major: h.major,
        minor: h.minor,
        payerId: h.payerId,
        memo: h.memo,
        classifiedBy: h.classifiedBy,
        household: !h.excluded && next.kind === 'expense',
        updatedAt: h.updatedAt,
      };
    }
    if (next !== p) personalUpdates.push(next);
  }

  return { personalUpdates, personalAdds, householdAdds: pushToHousehold(personal, household, memberId), householdDeletes };
}
