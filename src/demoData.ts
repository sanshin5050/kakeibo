import { DEFAULT_MAJORS } from './domain/categories';
import { localDate } from './domain/time';
import type { Member, Transaction } from './domain/types';
import { ensureSchema } from './store/ensureSchema';
import { MemoryTableStore } from './store/memoryStore';
import { HouseholdRepo, PersonalRepo } from './store/repo';
import { HOUSEHOLD_SHEETS, PERSONAL_SHEETS } from './store/schema';
import { toHousehold } from './store/sync';

// Everything here is fictional; it only feeds the demo page (demo.html).
const ME: Member = { id: 'm_me', name: '太郎', email: 'taro@example.com', groupId: 'g_me', joinedAt: '2026-01-01T00:00:00.000Z' };
const FATHER: Member = { id: 'm_father', name: '一郎', email: 'ichiro@example.com', groupId: 'g_parents', joinedAt: '' };
const MOTHER: Member = { id: 'm_mother', name: '花子', email: 'hanako@example.com', groupId: 'g_parents', joinedAt: '2026-01-01T00:00:00.000Z' };

interface Spec {
  day: number; merchant: string; major: string; minor?: string; amount: number;
  owner?: Member; payer?: Member; excluded?: boolean;
}

// Per-month household expenses (dates are clamped to today so nothing lies in the future).
const MONTHLY: Spec[] = [
  { day: 3, merchant: 'スーパーA', major: '食費', amount: 5280, owner: FATHER },
  { day: 10, merchant: 'スーパーA', major: '食費', amount: 6840, owner: FATHER },
  { day: 17, merchant: 'スーパーA', major: '食費', amount: 4520, owner: FATHER },
  { day: 24, merchant: 'スーパーA', major: '食費', amount: 7110, owner: FATHER },
  { day: 6, merchant: 'ドラッグストアB', major: '日用品', amount: 2380, owner: MOTHER },
  { day: 20, merchant: 'ドラッグストアB', major: '日用品', amount: 3150, owner: MOTHER },
  { day: 8, merchant: 'コンビニC', major: '食費', minor: 'コンビニ', amount: 640 },
  { day: 15, merchant: 'コンビニC', major: '食費', minor: 'コンビニ', amount: 520 },
  { day: 12, merchant: '電力会社', major: '水道・光熱費', amount: 9120, owner: FATHER, payer: ME },
  { day: 15, merchant: '通信会社', major: '通信費', amount: 7480 },
  { day: 5, merchant: '鉄道IC', major: '交通費', amount: 3000 },
  { day: 19, merchant: '鉄道IC', major: '交通費', amount: 3000 },
  { day: 9, merchant: '書店D', major: '教養・教育', amount: 1980 },
  { day: 13, merchant: 'カフェE', major: '食費', minor: '外食', amount: 1180 },
  { day: 21, merchant: '映画館F', major: '趣味・娯楽', amount: 2000 },
  { day: 11, merchant: 'ショップZ', major: '未分類', amount: 3300 },
  { day: 18, merchant: 'ガス会社', major: '水道・光熱費', amount: 4560, owner: MOTHER },
  { day: 14, merchant: '立替精算', major: '交際費', amount: 12000, excluded: true },
];

function fmt(d: Date): string {
  return localDate(d.toISOString());
}

export interface DemoData {
  me: Member;
  repos: { personal: PersonalRepo; household: HouseholdRepo };
}

export async function buildDemo(nowIso: string): Promise<DemoData> {
  const pStore = new MemoryTableStore();
  const hStore = new MemoryTableStore();
  await ensureSchema(pStore, PERSONAL_SHEETS);
  await ensureSchema(hStore, HOUSEHOLD_SHEETS);
  const personal = new PersonalRepo(pStore);
  const household = new HouseholdRepo(hStore);

  await personal.saveSettings({ householdId: 'demo', memberId: ME.id });
  await household.saveSettings({ householdName: 'デモ家', defaultGroupId: 'g_me', ownerMemberId: ME.id });
  await household.saveMembers([ME, FATHER, MOTHER]);
  await household.saveGroups([{ id: 'g_parents', name: '父母担当' }, { id: 'g_me', name: '本人担当' }]);
  await household.saveCategories(DEFAULT_MAJORS.map((major) => ({
    major,
    minors: major === '食費' ? ['外食', 'コンビニ'] : [],
    groupId: major === '食費' || major === '日用品' ? 'g_parents' : '',
  })));

  const now = new Date(nowIso);
  const today = now.getDate();
  const personalTx: Transaction[] = [];
  const householdTx = [];
  const budgets = [];
  let n = 0;
  const mk = (date: string, merchant: string, major: string, minor: string, amount: number, over: Partial<Transaction>): Transaction => {
    n += 1;
    const id = `demo-${date.replace(/-/g, '')}-${String(n).padStart(3, '0')}`;
    return {
      id, date, month: date.slice(0, 7), amount, accountId: 'a_card', payerId: ME.id,
      merchantRaw: merchant, merchant, major, minor, kind: 'expense', household: true, status: 'confirmed',
      classifiedBy: major === '未分類' ? 'unclassified' : 'rule', source: 'demo', sourceRef: '', dedupKey: id, memo: '',
      updatedAt: nowIso, ...over,
    };
  };

  for (let back = 2; back >= 0; back--) {
    const first = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const month = fmt(first).slice(0, 7);
    const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const clamp = (d: number) => Math.min(d, back === 0 ? today : lastDay);
    const dateOf = (d: number) => `${month}-${String(clamp(d)).padStart(2, '0')}`;
    if (back === 2) {
      // Set once two months ago: later months inherit these through carry-forward.
      budgets.push({ month, groupId: 'g_parents', amount: 250000, major: '' });
      budgets.push({ month, groupId: 'g_me', amount: 120000, major: '' });
      budgets.push({ month, groupId: 'g_parents', amount: 60000, major: '食費' });
      budgets.push({ month, groupId: 'g_parents', amount: 15000, major: '日用品' });
      budgets.push({ month, groupId: 'g_me', amount: 20000, major: '水道・光熱費' });
      budgets.push({ month, groupId: 'g_me', amount: 5000, major: '交通費' });
    }

    for (const s of MONTHLY) {
      if (s.merchant === 'ショップZ' && back === 1) continue;
      const owner = s.owner ?? ME;
      const payer = s.payer ?? owner;
      const wiggle = back === 0 ? 0 : (back * 137 + s.day * 31) % 900;
      const t = mk(dateOf(s.day), s.merchant, s.major, s.minor ?? '', -(s.amount + wiggle), {
        payerId: payer.id, household: !s.excluded,
      });
      if (owner.id === ME.id) personalTx.push(t);
      householdTx.push({ ...toHousehold(t, owner.id, owner.id), excluded: s.excluded === true });
    }
    // Personal-only rows: salary, a card payment (transfer) and a personal expense kept out of the household.
    personalTx.push(mk(dateOf(25), '給与', '収入', '', 285000, { kind: 'income', household: false, accountId: 'a_bank' }));
    personalTx.push(mk(dateOf(27), 'カード引落', '現金・カード', '', -64800, { kind: 'transfer', household: false, accountId: 'a_bank' }));
    personalTx.push(mk(dateOf(16), 'ゲームG', '趣味・娯楽', '', -1500, { household: false }));
  }

  await household.saveBudgets(budgets);
  await household.addTransactions(householdTx);
  await personal.saveAccounts([
    { id: 'a_card', name: 'デモカード', type: 'card', ownerId: ME.id, definitionId: '', primaryHolderId: ME.id, cutoverDate: '', mfAliases: [] },
    { id: 'a_bank2', name: 'デモ貯蓄銀行', type: 'bank', ownerId: ME.id, definitionId: '', primaryHolderId: ME.id, cutoverDate: '', mfAliases: [] },
    { id: 'a_bank', name: 'デモ銀行', type: 'bank', ownerId: ME.id, definitionId: '', primaryHolderId: ME.id, cutoverDate: '', mfAliases: [] },
  ]);
  await personal.addTransactions(personalTx);
  // Month-end balances for the last 5 months plus today's, varying up and down; the second account starts later.
  const bank = [610000, 688000, 655000, 771000, 742000];
  const saving = [null, null, 300000, 300000, 420000];
  const history = [];
  for (let i = 0; i < 5; i++) {
    const end = fmt(new Date(now.getFullYear(), now.getMonth() - (5 - i) + 1, 0));
    history.push({ accountId: 'a_bank', date: end, balance: bank[i] });
    const sv = saving[i];
    if (sv !== null) history.push({ accountId: 'a_bank2', date: end, balance: sv });
  }
  history.push({ accountId: 'a_bank', date: localDate(nowIso), balance: 842350 });
  history.push({ accountId: 'a_bank2', date: localDate(nowIso), balance: 450000 });
  await personal.addBalances(history);
  // Sharing demo: I opt in one account (copied on load); 花子 already shares two (fictional rows written directly).
  await personal.saveSettings({ sharedAccountIds: JSON.stringify(['a_bank2']) });
  await household.addSharedAccounts([
    { id: 'a_m1', name: 'デモ信用金庫', type: 'bank', ownerId: MOTHER.id },
    { id: 'a_m2', name: 'デモ証券', type: 'securities', ownerId: MOTHER.id },
  ]);
  const motherBalances = [];
  for (let i = 0; i < 5; i++) {
    const end = fmt(new Date(now.getFullYear(), now.getMonth() - (5 - i) + 1, 0));
    motherBalances.push({ accountId: 'a_m1', date: end, balance: 520000 + i * 12000 });
    motherBalances.push({ accountId: 'a_m2', date: end, balance: 900000 + (i % 2 === 0 ? 30000 : -20000) * (i + 1) });
  }
  motherBalances.push({ accountId: 'a_m1', date: localDate(nowIso), balance: 590000 });
  await household.addSharedBalances(motherBalances.map((b) => ({ ...b, id: `${b.accountId}|${b.date}`, ownerId: MOTHER.id })));
  return { me: ME, repos: { personal, household } };
}
