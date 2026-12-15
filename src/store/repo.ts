import { DEFAULT_MAJORS } from '../domain/categories';
import type {
  Account, Budget, CategoryMajor, Group, HouseholdTransaction, ImportDefinition, Member, Rule, SharedAccount, SharedBalance,
  Transaction,
} from '../domain/types';
import type { TableStore } from './tableStore';
import {
  ACCOUNTS, BALANCES, BUDGETS, CATEGORIES, DEFINITIONS, GROUPS, HOUSEHOLD_TRANSACTIONS, IMPORT_LOG, MEMBERS,
  PERSONAL_TRANSACTIONS, RULES, SETTINGS, SHARED_ACCOUNTS, SHARED_BALANCES, fromRow, toCells, toRow, type SheetDef,
} from './schema';

export interface BalanceEntry { accountId: string; date: string; balance: number }
export interface ImportLogEntry { fileName: string; at: string; added: number; duplicates: number }

export interface PersonalData {
  transactions: Transaction[]; accounts: Account[]; balances: BalanceEntry[];
  definitions: ImportDefinition[]; imports: ImportLogEntry[]; settings: Record<string, string>;
}
export interface HouseholdData {
  transactions: HouseholdTransaction[]; members: Member[]; groups: Group[]; categories: CategoryMajor[];
  budgets: Budget[]; rules: Rule[]; settings: Record<string, string>;
  sharedAccounts: SharedAccount[]; sharedBalances: SharedBalance[];
}

abstract class Repo {
  constructor(protected store: TableStore) {}

  /** Reads a sheet into objects. A missing sheet reads as empty; fully blank rows are skipped. */
  protected async read<T>(def: SheetDef, sheets: Set<string>): Promise<T[]> {
    if (!sheets.has(def.name)) return [];
    const header = await this.store.readHeader(def.name);
    const rows = await this.store.readAll(def.name);
    return rows.filter((r) => r.some((x) => x !== '')).map((r) => fromRow<T>(def, header, r));
  }

  protected async readSettings(sheets: Set<string>): Promise<Record<string, string>> {
    if (!sheets.has(SETTINGS.name)) return {};
    const header = await this.store.readHeader(SETTINGS.name);
    const rows = await this.store.readAll(SETTINGS.name);
    const k = header.indexOf('キー');
    const v = header.indexOf('値');
    const out: Record<string, string> = {};
    for (const r of rows) if ((r[k] ?? '') !== '') out[r[k]] = r[v] ?? '';
    return out;
  }

  protected async add<T>(def: SheetDef, items: T[]): Promise<void> {
    if (items.length === 0) return;
    await this.store.append(def.name, items.map((o) => toRow(def, o)));
  }

  /** Updates rows by id; the store keeps cells of columns this app does not know. */
  protected async update<T>(def: SheetDef, items: T[], skipHeaders: string[] = []): Promise<void> {
    if (items.length === 0) return;
    await this.store.updateById(def.name, def.idHeader as string, items.map((o) => {
      const row = toRow(def, o);
      for (const h of skipHeaders) delete row[h];
      return row;
    }));
  }

  protected async remove(def: SheetDef, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.store.deleteById(def.name, def.idHeader as string, ids);
  }

  /**
   * Makes an id-keyed sheet match `items`: updates existing ids (person-added columns kept),
   * appends new ids, deletes ids no longer present.
   */
  protected async sync<T extends { id: string }>(def: SheetDef, items: T[], skipOnUpdate: string[] = []): Promise<void> {
    const idHeader = def.idHeader as string;
    const header = await this.store.readHeader(def.name);
    const at = header.indexOf(idHeader);
    const have = new Set((await this.store.readAll(def.name)).map((r) => r[at]).filter((x) => x !== ''));
    const keep = new Set(items.map((o) => o.id));
    const gone = [...have].filter((id) => !keep.has(id));
    await this.update(def, items.filter((o) => have.has(o.id)), skipOnUpdate);
    await this.add(def, items.filter((o) => !have.has(o.id)));
    await this.remove(def, gone);
  }

  /**
   * replaceAll for sheets without an id column. `keyHeaders` name the columns forming the natural key:
   * a new row takes over the cells of columns this app does not know from the existing row with the same key
   * (each existing row is used at most once). Rows without a match get blank extra cells.
   */
  protected async replace<T>(def: SheetDef, items: T[], keyHeaders: string[]): Promise<void> {
    const header = await this.store.readHeader(def.name);
    const known = new Set(def.columns.map((c) => c.header));
    const keyOf = (get: (h: string) => string) => keyHeaders.map(get).join('\u0000');
    const existing = new Map<string, string[][]>();
    for (const r of await this.store.readAll(def.name)) {
      const k = keyOf((h) => r[header.indexOf(h)] ?? '');
      existing.set(k, [...(existing.get(k) ?? []), r]);
    }
    const rows = items.map((o) => {
      const keyed = toRow(def, o);
      const old = existing.get(keyOf((h) => keyed[h] ?? ''))?.shift();
      const cells = toCells(keyed, header);
      if (old) header.forEach((h, i) => { if (!known.has(h)) cells[i] = old[i] ?? ''; });
      return cells;
    });
    await this.store.replaceAll(def.name, rows);
  }

  /** Merges the given keys into 設定: updates existing keys, adds new ones, keeps all others. */
  protected async mergeSettings(partial: Record<string, string>): Promise<void> {
    const header = await this.store.readHeader(SETTINGS.name);
    const k = header.indexOf('キー');
    const have = new Set((await this.store.readAll(SETTINGS.name)).map((r) => r[k]));
    const rows = Object.entries(partial).map(([key, value]) => toRow(SETTINGS, { key, value }));
    await this.store.updateById(SETTINGS.name, 'キー', rows.filter((r) => have.has(r['キー'])));
    await this.store.append(SETTINGS.name, rows.filter((r) => !have.has(r['キー'])));
  }
}

export class PersonalRepo extends Repo {
  async load(): Promise<PersonalData> {
    const s = new Set(await this.store.listSheets());
    return {
      transactions: await this.read<Transaction>(PERSONAL_TRANSACTIONS, s),
      accounts: await this.read<Account>(ACCOUNTS, s),
      balances: await this.read<BalanceEntry>(BALANCES, s),
      definitions: await this.read<ImportDefinition>(DEFINITIONS, s),
      imports: await this.read<ImportLogEntry>(IMPORT_LOG, s),
      settings: await this.readSettings(s),
    };
  }
  addTransactions(t: Transaction[]): Promise<void> { return this.add(PERSONAL_TRANSACTIONS, t); }
  updateTransactions(t: Transaction[]): Promise<void> { return this.update(PERSONAL_TRANSACTIONS, t); }
  deleteTransactions(ids: string[]): Promise<void> { return this.remove(PERSONAL_TRANSACTIONS, ids); }
  saveAccounts(a: Account[]): Promise<void> { return this.sync(ACCOUNTS, a); }
  addBalances(b: BalanceEntry[]): Promise<void> { return this.add(BALANCES, b); }
  addImportLog(entry: ImportLogEntry): Promise<void> { return this.add(IMPORT_LOG, [entry]); }
  saveDefinitions(d: ImportDefinition[]): Promise<void> { return this.sync(DEFINITIONS, d); }
  saveSettings(partial: Record<string, string>): Promise<void> { return this.mergeSettings(partial); }
}

export class HouseholdRepo extends Repo {
  async load(): Promise<HouseholdData> {
    const s = new Set(await this.store.listSheets());
    const categories = await this.read<CategoryMajor>(CATEGORIES, s);
    return {
      transactions: await this.read<HouseholdTransaction>(HOUSEHOLD_TRANSACTIONS, s),
      members: await this.read<Member>(MEMBERS, s),
      groups: await this.read<Group>(GROUPS, s),
      categories: categories.length > 0
        ? categories
        : DEFAULT_MAJORS.map((major) => ({ major, minors: [], groupId: '' })),
      budgets: await this.read<Budget>(BUDGETS, s),
      rules: await this.read<Rule>(RULES, s),
      settings: await this.readSettings(s),
      sharedAccounts: await this.read<SharedAccount>(SHARED_ACCOUNTS, s),
      sharedBalances: await this.read<SharedBalance>(SHARED_BALANCES, s),
    };
  }
  addTransactions(t: HouseholdTransaction[]): Promise<void> { return this.add(HOUSEHOLD_TRANSACTIONS, t); }
  updateTransactions(t: HouseholdTransaction[]): Promise<void> { return this.update(HOUSEHOLD_TRANSACTIONS, t); }
  deleteTransactions(ids: string[]): Promise<void> { return this.remove(HOUSEHOLD_TRANSACTIONS, ids); }
  /** 参加日時 is owned by each member's own client: only appended rows carry it, updated rows keep the sheet's value. */
  saveMembers(m: Member[]): Promise<void> { return this.sync(MEMBERS, m, ['参加日時']); }
  /** Rewrites only the given members' rows (matched by id); other rows are untouched. */
  /** Writes only the 参加日時 cell of one member. */
  setJoinedAt(id: string, joinedAt: string): Promise<void> {
    return this.store.updateById(MEMBERS.name, 'メンバーID', [{ 'メンバーID': id, '参加日時': joinedAt }]);
  }
  saveGroups(g: Group[]): Promise<void> { return this.sync(GROUPS, g); }
  saveCategories(c: CategoryMajor[]): Promise<void> { return this.replace(CATEGORIES, c, ['大項目']); }
  saveBudgets(b: Budget[]): Promise<void> { return this.replace(BUDGETS, b, ['月', '担当グループ', '大項目']); }
  saveRules(r: Rule[]): Promise<void> { return this.replace(RULES, r, ['条件', 'キーワード', '口座']); }
  saveSettings(partial: Record<string, string>): Promise<void> { return this.mergeSettings(partial); }
  // Shared rows belong to individual members: never sync()/replace() them, only touch the given ids.
  addSharedAccounts(a: SharedAccount[]): Promise<void> { return this.add(SHARED_ACCOUNTS, a); }
  updateSharedAccounts(a: SharedAccount[]): Promise<void> { return this.update(SHARED_ACCOUNTS, a); }
  deleteSharedAccounts(ids: string[]): Promise<void> { return this.remove(SHARED_ACCOUNTS, ids); }
  addSharedBalances(b: SharedBalance[]): Promise<void> { return this.add(SHARED_BALANCES, b); }
  updateSharedBalances(b: SharedBalance[]): Promise<void> { return this.update(SHARED_BALANCES, b); }
  deleteSharedBalances(ids: string[]): Promise<void> { return this.remove(SHARED_BALANCES, ids); }
}
