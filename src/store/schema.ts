import type { KeyedRow } from './tableStore';

export const SCHEMA_VERSION = 1;

interface Codec { enc(v: unknown): string; dec(s: string): unknown }
interface Col { header: string; key: string; codec: Codec }
export interface SheetDef {
  name: string;
  columns: Col[];
  /** Header name of the id column, if the sheet has one (used for error messages and updateById). */
  idHeader?: string;
  /** When set, this column holds the JSON of the whole object (ImportDefinition). */
  wholeObjectHeader?: string;
}

const str: Codec = { enc: (v) => String(v ?? ''), dec: (s) => s };
const int: Codec = {
  enc: (v) => {
    if (typeof v !== 'number' || !Number.isInteger(v)) throw new Error(`not an integer: ${String(v)}`);
    return String(v);
  },
  dec: (s) => {
    if (!/^-?\d+$/.test(s)) throw new Error(`not an integer: "${s}"`);
    return Number(s);
  },
};
const bool: Codec = {
  enc: (v) => {
    if (typeof v !== 'boolean') throw new Error(`not a boolean: ${String(v)}`);
    return v ? 'TRUE' : 'FALSE';
  },
  dec: (s) => {
    if (s === 'TRUE') return true;
    if (s === 'FALSE') return false;
    throw new Error(`not TRUE/FALSE: "${s}"`);
  },
};
const strArray: Codec = {
  enc: (v) => JSON.stringify(v),
  dec: (s) => {
    if (s === '') return [];
    let v: unknown;
    try { v = JSON.parse(s); } catch { throw new Error(`invalid JSON: "${s}"`); }
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new Error(`not a string array: "${s}"`);
    return v;
  },
};
const json: Codec = {
  enc: (v) => JSON.stringify(v),
  dec: (s) => {
    try { return JSON.parse(s); } catch { throw new Error(`invalid JSON: "${s}"`); }
  },
};
function enumOf(labels: Record<string, string>): Codec {
  const rev = Object.fromEntries(Object.entries(labels).map(([k, v]) => [v, k]));
  return {
    enc: (v) => {
      const l = labels[String(v)];
      if (l === undefined) throw new Error(`unknown value: "${String(v)}"`);
      return l;
    },
    dec: (s) => {
      if (!(s in rev)) throw new Error(`unknown label: "${s}"`);
      return rev[s];
    },
  };
}

const kind = enumOf({ expense: '支出', income: '収入', transfer: '振替' });
const kindOrEmpty = enumOf({ expense: '支出', income: '収入', transfer: '振替', '': '' });
const status = enumOf({ confirmed: '確定', provisional: '速報' });
const classifiedBy = enumOf({ rule: 'ルール', manual: '手動', unclassified: '未分類' });
const accountType = enumOf({ card: 'カード', bank: '銀行', emoney: '電子マネー', securities: '証券', cash: '現金' });
const match = enumOf({ contains: '含む', equals: '一致' });

const c = (header: string, key: string, codec: Codec = str): Col => ({ header, key, codec });

const commonTxHead: Col[] = [
  c('明細ID', 'id'), c('利用日', 'date'), c('計上月', 'month'), c('金額', 'amount', int),
  c('口座', 'accountId'), c('支払者', 'payerId'), c('利用先（原文）', 'merchantRaw'), c('利用先（整形）', 'merchant'),
  c('大項目', 'major'), c('中項目', 'minor'),
];
const commonTxTail: Col[] = [
  c('状態', 'status', status), c('分類方法', 'classifiedBy', classifiedBy),
  c('取込元', 'source'), c('原本参照', 'sourceRef'), c('重複判定キー', 'dedupKey'), c('メモ', 'memo'), c('更新日時', 'updatedAt'),
];

const def = (name: string, columns: Col[], idHeader?: string, wholeObjectHeader?: string): SheetDef =>
  ({ name, columns, idHeader, wholeObjectHeader });

export const PERSONAL_TRANSACTIONS = def('明細', [
  ...commonTxHead, c('種別', 'kind', kind), c('家計対象', 'household', bool), ...commonTxTail,
], '明細ID');
export const ACCOUNTS = def('口座', [
  c('口座ID', 'id'), c('名前', 'name'), c('種類', 'type', accountType), c('持ち主', 'ownerId'),
  c('取込定義', 'definitionId'), c('本会員', 'primaryHolderId'), c('切替日', 'cutoverDate'), c('MF金融機関名', 'mfAliases', strArray),
], '口座ID');
export const BALANCES = def('残高', [c('口座', 'accountId'), c('日付', 'date'), c('残高', 'balance', int)]);
export const IMPORT_LOG = def('取込履歴', [
  c('ファイル名', 'fileName'), c('日時', 'at'), c('追加件数', 'added', int), c('重複件数', 'duplicates', int),
]);
export const DEFINITIONS = def('取込定義', [c('ID', 'id'), c('定義', '*', json)], 'ID', '定義');
export const SETTINGS = def('設定', [c('キー', 'key'), c('値', 'value')]);

export const HOUSEHOLD_TRANSACTIONS = def('明細', [
  ...commonTxHead, ...commonTxTail, c('持ち主', 'ownerId'), c('登録者', 'registeredBy'), c('除外', 'excluded', bool),
], '明細ID');
export const SHARED_ACCOUNTS = def('共有口座', [
  c('口座ID', 'id'), c('名前', 'name'), c('種類', 'type', accountType), c('持ち主', 'ownerId'),
], '口座ID');
export const SHARED_BALANCES = def('共有残高', [
  c('残高ID', 'id'), c('口座', 'accountId'), c('日付', 'date'), c('残高', 'balance', int), c('持ち主', 'ownerId'),
], '残高ID');
export const MEMBERS = def('メンバー', [
  c('メンバーID', 'id'), c('表示名', 'name'), c('メール', 'email'), c('担当グループ', 'groupId'), c('参加日時', 'joinedAt'),
], 'メンバーID');
export const GROUPS = def('担当グループ', [c('グループID', 'id'), c('表示名', 'name')], 'グループID');
export const CATEGORIES = def('費目', [c('大項目', 'major'), c('中項目', 'minors', strArray), c('担当グループ', 'groupId')]);
export const BUDGETS = def('予算', [
  c('月', 'month'), c('担当グループ', 'groupId'), c('大項目', 'major'), c('金額', 'amount', int),
]);
export const RULES = def('分類ルール', [
  c('優先順位', 'priority', int), c('条件', 'match', match), c('キーワード', 'keyword'), c('口座', 'accountId'),
  c('大項目', 'major'), c('中項目', 'minor'), c('種別', 'kind', kindOrEmpty), c('家計から外す', 'excludeFromHousehold', bool),
]);

const headers = (defs: SheetDef[]): Record<string, string[]> =>
  Object.fromEntries(defs.map((d) => [d.name, d.columns.map((x) => x.header)]));

export const PERSONAL_SHEETS: Record<string, string[]> = headers([
  PERSONAL_TRANSACTIONS, ACCOUNTS, BALANCES, IMPORT_LOG, DEFINITIONS, SETTINGS,
]);
export const HOUSEHOLD_SHEETS: Record<string, string[]> = headers([
  HOUSEHOLD_TRANSACTIONS, MEMBERS, GROUPS, CATEGORIES, BUDGETS, RULES, SETTINGS, SHARED_ACCOUNTS, SHARED_BALANCES,
]);

/** Object -> keyed row (header name -> cell string). Throws on values that cannot be encoded. */
export function toRow<T>(sheet: SheetDef, obj: T): KeyedRow {
  const o = obj as Record<string, unknown>;
  const out: KeyedRow = {};
  for (const col of sheet.columns) {
    try {
      out[col.header] = col.key === '*' ? col.codec.enc(obj) : col.codec.enc(o[col.key]);
    } catch (e) {
      const id = sheet.idHeader ? String(o[sheet.columns.find((x) => x.header === sheet.idHeader)?.key ?? ''] ?? '') : '';
      throw new Error(`${sheet.name}: column "${col.header}"${id ? ` (id ${id})` : ''}: ${(e as Error).message}`, { cause: e });
    }
  }
  return out;
}

/** Keyed row -> cells in the given header order (unknown columns ''), for replaceAll. */
export function toCells(row: KeyedRow, header: string[]): string[] {
  return header.map((h) => row[h] ?? '');
}

/** Row -> object, matching columns by header name (not position). Throws with sheet/column/id on bad values. */
export function fromRow<T>(sheet: SheetDef, header: string[], row: string[]): T {
  const cell = (h: string): string => {
    const i = header.indexOf(h);
    return i < 0 ? '' : (row[i] ?? '');
  };
  const id = sheet.idHeader ? cell(sheet.idHeader) : '';
  const out: Record<string, unknown> = {};
  for (const col of sheet.columns) {
    let v: unknown;
    try {
      v = col.codec.dec(cell(col.header));
    } catch (e) {
      throw new Error(`${sheet.name}: column "${col.header}"${id ? ` (id ${id})` : ''}: ${(e as Error).message}`, { cause: e });
    }
    if (col.key === '*') {
      if (typeof v !== 'object' || v === null || Array.isArray(v) || (v as { id?: unknown }).id !== id) {
        throw new Error(`${sheet.name}: column "${col.header}"${id ? ` (id ${id})` : ''}: JSON must be an object whose id matches`);
      }
      Object.assign(out, v);
    }
    else out[col.key] = v;
  }
  return out as T;
}
