import { DEFAULT_MAJORS } from '../domain/categories';
import type {
  Account, Budget, CategoryMajor, Group, HouseholdTransaction, ImportDefinition, Member, Rule, Transaction,
} from '../domain/types';
import type { TableStore } from './tableStore';
import {
  ACCOUNTS, BALANCES, BUDGETS, CATEGORIES, DEFINITIONS, GROUPS, HOUSEHOLD_TRANSACTIONS, IMPORT_LOG, MEMBERS,
  PERSONAL_TRANSACTIONS, RULES, SETTINGS, fromRow, toRow, type SheetDef,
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
    const header = await this.store.readHeader(def.name);
    await this.store.append(def.name, items.map((o) => toRow(def, o, header)));
  }

  /** Updates rows by id, carrying over cells of columns this app does not know. */
  protected async update<T extends { id: string }>(def: SheetDef, items: T[]): Promise<void> {
    if (items.length === 0) return;
    const idHeader = def.idHeader as string;
    const header = await this.store.readHeader(def.name);
    const idAt = header.indexOf(idHeader);
    const existing = new Map((await this.store.readAll(def.name)).map((r) => [r[idAt], r]));
    await this.store.updateById(
      def.name, idHeader,
      items.map((o) => toRow(def, o, header, existing.get(o.id))),
    );
  }

  protected async remove(def: SheetDef, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.store.deleteById(def.name, def.idHeader as string, ids);
  }

  protected async replace<T>(def: SheetDef, items: T[]): Promise<void> {
    const header = await this.store.readHeader(def.name);
    await this.store.replaceAll(def.name, items.map((o) => toRow(def, o, header)));
  }

  protected async replaceSettings(record: Record<string, string>): Promise<void> {
    const header = await this.store.readHeader(SETTINGS.name);
    const rows = Object.entries(record).map(([key, value]) => toRow(SETTINGS, { key, value }, header));
    await this.store.replaceAll(SETTINGS.name, rows);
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
  saveAccounts(a: Account[]): Promise<void> { return this.replace(ACCOUNTS, a); }
  addBalances(b: BalanceEntry[]): Promise<void> { return this.add(BALANCES, b); }
  addImportLog(entry: ImportLogEntry): Promise<void> { return this.add(IMPORT_LOG, [entry]); }
  saveDefinitions(d: ImportDefinition[]): Promise<void> { return this.replace(DEFINITIONS, d); }
  saveSettings(record: Record<string, string>): Promise<void> { return this.replaceSettings(record); }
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
    };
  }
  addTransactions(t: HouseholdTransaction[]): Promise<void> { return this.add(HOUSEHOLD_TRANSACTIONS, t); }
  updateTransactions(t: HouseholdTransaction[]): Promise<void> { return this.update(HOUSEHOLD_TRANSACTIONS, t); }
  deleteTransactions(ids: string[]): Promise<void> { return this.remove(HOUSEHOLD_TRANSACTIONS, ids); }
  saveMembers(m: Member[]): Promise<void> { return this.replace(MEMBERS, m); }
  saveGroups(g: Group[]): Promise<void> { return this.replace(GROUPS, g); }
  saveCategories(c: CategoryMajor[]): Promise<void> { return this.replace(CATEGORIES, c); }
  saveBudgets(b: Budget[]): Promise<void> { return this.replace(BUDGETS, b); }
  saveRules(r: Rule[]): Promise<void> { return this.replace(RULES, r); }
  saveSettings(record: Record<string, string>): Promise<void> { return this.replaceSettings(record); }
}
