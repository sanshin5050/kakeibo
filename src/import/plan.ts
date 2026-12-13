import type { Account, ImportDefinition, Kind, ParsedRow, Transaction } from '../domain/types';
import { assignDedupKeys } from '../domain/dedup';
import { normalizeMerchant } from '../domain/normalize';
import { newId } from '../domain/ids';
import { MF_DEFINITION } from './builtin/mf';

export interface ImportContext {
  account: Account;
  definition: ImportDefinition;
  memberId: string;
  existing: Transaction[];
  classifyFn: (t: Transaction) => Transaction;
  householdFromMonth?: string;
  /** Ids that must not be generated (e.g. household rows, ids from earlier parts of the same import). */
  reservedIds?: Set<string>;
  now: string;
  fileName: string;
}

export interface ImportPlan {
  toAdd: Transaction[];
  duplicates: number;
  outOfRange: number;
  skippedRows: number[];
  unclassified: number;
  removeIds: string[];
  newCutoverDate: string | null;
  period: { from: string; to: string } | null;
}

export function planImport(rows: ParsedRow[], skipped: number[], ctx: ImportContext): ImportPlan {
  const { account, definition, existing } = ctx;
  const isMf = definition.id === MF_DEFINITION.id;

  let newCutoverDate: string | null = null;
  if (!isMf && account.cutoverDate === '' && rows.length > 0) {
    newCutoverDate = rows.reduce((min, r) => (r.date < min ? r.date : min), rows[0].date);
  }
  const cutover = account.cutoverDate || newCutoverDate || '';

  // MF rows on or after the cutover are replaced by the account's own CSV. This also holds when the
  // cutover was saved by an earlier attempt that failed before removing them.
  const removeIds = !isMf && cutover
    ? existing
        .filter((t) => t.source === MF_DEFINITION.id && t.accountId === account.id && t.date >= cutover)
        .map((t) => t.id)
    : [];
  const removed = new Set(removeIds);

  const merchants = rows.map((r) => normalizeMerchant(r.merchantRaw));
  const keys = assignDedupKeys(account.id, rows.map((r, i) => ({ date: r.date, amount: r.amount, merchant: merchants[i] })));
  const existingKeys = new Set(
    existing.filter((t) => t.accountId === account.id && !removed.has(t.id)).map((t) => t.dedupKey),
  );
  const usedIds = new Set([...existing.map((t) => t.id), ...(ctx.reservedIds ?? [])]);

  const toAdd: Transaction[] = [];
  let duplicates = 0;
  let outOfRange = 0;
  rows.forEach((r, i) => {
    if (cutover && (isMf ? r.date >= cutover : r.date < cutover)) {
      outOfRange++;
      return;
    }
    if (existingKeys.has(keys[i])) {
      duplicates++;
      return;
    }
    const kind: Kind = r.kind ?? (account.type === 'bank' && r.amount > 0 ? 'income' : 'expense');
    const month = r.date.slice(0, 7);
    let household = kind === 'expense' && r.household !== false;
    if (ctx.householdFromMonth && month < ctx.householdFromMonth) household = false;
    const id = newId(r.date, usedIds, `${ctx.memberId}-`);
    usedIds.add(id);
    toAdd.push(ctx.classifyFn({
      id, date: r.date, month, amount: r.amount,
      accountId: account.id, payerId: account.primaryHolderId || ctx.memberId,
      merchantRaw: r.merchantRaw, merchant: merchants[i],
      major: r.major ?? '', minor: r.minor ?? '',
      kind, household, status: 'confirmed', classifiedBy: 'unclassified',
      source: definition.id, sourceRef: `${ctx.fileName}:${r.rowNumber}`, dedupKey: keys[i],
      memo: r.memo ?? '', updatedAt: ctx.now,
    }));
  });

  const dates = toAdd.map((t) => t.date).sort();
  return {
    toAdd, duplicates, outOfRange, skippedRows: skipped,
    unclassified: toAdd.filter((t) => t.major === '未分類').length,
    removeIds, newCutoverDate,
    period: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null,
  };
}
