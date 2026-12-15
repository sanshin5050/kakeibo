export type Kind = 'expense' | 'income' | 'transfer';
export type Status = 'confirmed' | 'provisional';
export type ClassifiedBy = 'rule' | 'manual' | 'unclassified';
export type AccountType = 'card' | 'bank' | 'emoney' | 'securities' | 'cash';

export interface Transaction {            // 個人ファイルの明細
  id: string; date: string; month: string; amount: number;
  accountId: string; payerId: string;
  merchantRaw: string; merchant: string;
  major: string; minor: string;
  kind: Kind; household: boolean; status: Status; classifiedBy: ClassifiedBy;
  source: string; sourceRef: string; dedupKey: string; memo: string;
  updatedAt: string;                      // ISO日時。家計と個人の新旧判定に使う
}
export interface HouseholdTransaction extends Omit<Transaction, 'kind' | 'household'> {
  ownerId: string;        // どのメンバーの個人ファイルに属するか
  registeredBy: string;   // 書き込んだメンバー（代理入力なら ownerId と異なる）
  excluded: boolean;      // 家計から外す
}
export interface Account {
  id: string; name: string; type: AccountType; ownerId: string;
  definitionId: string; primaryHolderId: string; // 家族カードでなければ ownerId と同じ
  cutoverDate: string;    // '' は未設定
  mfAliases: string[];    // マネーフォワードMEの「保有金融機関」の値
}
/** A balance-sharing copy of an account in the household file (name and type only). */
export interface SharedAccount { id: string; name: string; type: AccountType; ownerId: string; }
/** id is `${accountId}|${date}`. */
export interface SharedBalance { id: string; accountId: string; date: string; balance: number; ownerId: string; }
export interface Member { id: string; name: string; email: string; groupId: string; /** ISO time the member first opened the app; '' until then. */ joinedAt: string; }
export interface Group { id: string; name: string; }
export interface CategoryMajor { major: string; minors: string[]; groupId: string; } // groupId '' は既定グループ
export interface Budget { month: string; groupId: string; amount: number; major: string; } // major '' はグループ全体
export interface Rule {
  priority: number; match: 'contains' | 'equals'; keyword: string; accountId: string; // '' はすべて
  major: string; minor: string; kind: Kind | ''; excludeFromHousehold: boolean;
}
export interface ParsedRow {             // 取込定義を当てた直後の1行
  rowNumber: number; date: string; amount: number; merchantRaw: string;
  user?: string; balance?: number; major?: string; minor?: string; memo?: string;
  kind?: Kind; household?: boolean; institution?: string; externalId?: string;
}
export interface ImportDefinition {
  id: string; name: string; accountType: AccountType; builtin: boolean;
  detect: { headerIncludes: string[] };
  columns: {
    date: string; merchant: string;
    amount?: string; outflow?: string; inflow?: string;   // amount か outflow/inflow のどちらか
    user?: string; balance?: string; major?: string; minor?: string; memo?: string;
    transferFlag?: string; calcTarget?: string; institution?: string; externalId?: string;
  };
  amountSign: 'expense-positive' | 'expense-negative';  // amount列の符号の向き
  kindRules: { contains: string; kind: Kind }[];         // 利用先に含まれる文字で種別を決める
}
