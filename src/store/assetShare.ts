// Opt-in sharing of account balances inside a household. Consent lives ONLY in the personal file
// (settings.sharedAccountIds); the household file is writable by everyone, so it never decides what is shared.
import type { SharedAccount, SharedBalance } from '../domain/types';
import type { HouseholdData, HouseholdRepo, PersonalData, PersonalRepo } from './repo';

/** The account ids a person chose to share. Anything unreadable counts as none. */
export function parseSharedIds(settings: Record<string, string>): string[] {
  try {
    const v: unknown = JSON.parse(settings.sharedAccountIds ?? '');
    return Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : [];
  } catch {
    return [];
  }
}

interface Delta<T> { add: T[]; update: T[]; remove: string[] }
export interface SharePlan { accounts: Delta<SharedAccount>; balances: Delta<SharedBalance> }

function plan<T extends { id: string; ownerId: string }>(
  memberId: string, want: T[], have: T[], same: (a: T, b: T) => boolean,
): Delta<T> {
  const mine = have.filter((r) => r.ownerId === memberId);
  const othersIds = new Set(have.filter((r) => r.ownerId !== memberId).map((r) => r.id));
  const mineById = new Map(mine.map((r) => [r.id, r]));
  const wantIds = new Set(want.map((r) => r.id));
  const out: Delta<T> = { add: [], update: [], remove: [] };
  for (const w of want) {
    if (othersIds.has(w.id)) continue; // someone else's row already uses this id: never touch it
    const cur = mineById.get(w.id);
    if (!cur) out.add.push(w);
    else if (!same(cur, w)) out.update.push(w);
  }
  // Deleting by id would also take another member's row with the same id, so those stay.
  out.remove = [...new Set(mine.filter((r) => !wantIds.has(r.id) && !othersIds.has(r.id)).map((r) => r.id))];
  return out;
}

/** What to write so this member's rows in the household file match their personal file. Touches only own rows. */
export function planAssetShare(memberId: string, personal: PersonalData, household: HouseholdData): SharePlan {
  const ids = new Set(parseSharedIds(personal.settings));
  const own = personal.accounts.filter((a) => a.ownerId === memberId && ids.has(a.id));
  const wantAccounts: SharedAccount[] = own.map((a) => ({ id: a.id, name: a.name, type: a.type, ownerId: memberId }));
  const byId = new Map<string, SharedBalance>(); // same account+date: the later row wins
  for (const b of personal.balances) {
    if (!own.some((a) => a.id === b.accountId)) continue;
    const id = `${b.accountId}|${b.date}`;
    byId.set(id, { id, accountId: b.accountId, date: b.date, balance: b.balance, ownerId: memberId });
  }
  return {
    accounts: plan(memberId, wantAccounts, household.sharedAccounts, (a, b) => a.name === b.name && a.type === b.type),
    balances: plan(memberId, [...byId.values()], household.sharedBalances,
      (a, b) => a.balance === b.balance && a.accountId === b.accountId && a.date === b.date),
  };
}

/**
 * Writes the plan (removals first, so un-sharing never waits on additions) and returns the household data as it
 * now stands. Throws on a write failure; the caller decides how to tell the person.
 */
export async function applyAssetShare(
  repos: { personal: PersonalRepo; household: HouseholdRepo }, memberId: string, personal: PersonalData, household: HouseholdData,
): Promise<HouseholdData> {
  const p = planAssetShare(memberId, personal, household);
  const h = repos.household;
  await h.deleteSharedBalances(p.balances.remove);
  await h.deleteSharedAccounts(p.accounts.remove);
  await h.addSharedAccounts(p.accounts.add);
  await h.addSharedBalances(p.balances.add);
  await h.updateSharedAccounts(p.accounts.update);
  await h.updateSharedBalances(p.balances.update);
  const merge = <T extends { id: string; ownerId: string }>(rows: T[], d: Delta<T>): T[] => {
    const gone = new Set(d.remove);
    const upd = new Map(d.update.map((r) => [r.id, r]));
    return [...rows.filter((r) => !(r.ownerId === memberId && gone.has(r.id))).map((r) => (r.ownerId === memberId ? upd.get(r.id) ?? r : r)), ...d.add];
  };
  return {
    ...household,
    sharedAccounts: merge(household.sharedAccounts, p.accounts),
    sharedBalances: merge(household.sharedBalances, p.balances),
  };
}
