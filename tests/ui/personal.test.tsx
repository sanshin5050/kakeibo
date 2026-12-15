import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Personal } from '../../src/ui/screens/Personal';
import { MemoryTableStore } from '../../src/store/memoryStore';
import { ensureSchema } from '../../src/store/ensureSchema';
import { HOUSEHOLD_SHEETS, PERSONAL_SHEETS } from '../../src/store/schema';
import { HouseholdRepo, PersonalRepo, type HouseholdData, type PersonalData } from '../../src/store/repo';
import type { Account, HouseholdTransaction, Member, Transaction } from '../../src/domain/types';
import { toHousehold } from '../../src/store/sync';

afterEach(cleanup);

const me: Member = { id: 'm_1', name: '太郎', email: 'a@example.com', groupId: 'g_1', joinedAt: '' };

function ptx(id: string, over: Partial<Transaction> = {}): Transaction {
  return {
    id, date: '2026-12-03', month: '2026-12', amount: -1280, accountId: 'a_1', payerId: 'm_1',
    merchantRaw: 'ローソン', merchant: 'ローソン', major: '未分類', minor: '', kind: 'expense',
    household: true, status: 'confirmed', classifiedBy: 'unclassified', source: 's', sourceRef: '',
    dedupKey: id, memo: '', updatedAt: '2026-12-01T00:00:00.000Z', ...over,
  };
}
const acct = (id: string, name: string): Account => ({
  id, name, type: 'bank', ownerId: 'm_1', definitionId: '', primaryHolderId: 'm_1', cutoverDate: '', mfAliases: [],
});

async function setup(opts: {
  ptxs: Transaction[]; htxs?: HouseholdTransaction[]; balances?: { accountId: string; date: string; balance: number }[];
  onImport?: () => void;
}) {
  const pStore = new MemoryTableStore();
  const hStore = new MemoryTableStore();
  await ensureSchema(pStore, PERSONAL_SHEETS);
  await ensureSchema(hStore, HOUSEHOLD_SHEETS);
  const personal = new PersonalRepo(pStore);
  const household = new HouseholdRepo(hStore);
  await household.saveMembers([me]);
  await household.saveGroups([{ id: 'g_1', name: '夫' }]);
  await household.saveCategories([
    { major: '食費', minors: ['コンビニ'], groupId: 'g_1' },
    { major: '未分類', minors: [], groupId: '' },
  ]);
  await personal.saveAccounts([acct('a_1', '銀行A'), acct('a_2', '銀行B')]);
  await personal.addBalances(opts.balances ?? [
    { accountId: 'a_1', date: '2026-11-30', balance: 100 },
    { accountId: 'a_1', date: '2026-12-10', balance: 5000 },
  ]);
  await household.addTransactions(opts.htxs ?? []);
  await personal.addTransactions(opts.ptxs);
  const init = { p: await personal.load(), h: await household.load() };
  function Harness() {
    const [d, setD] = useState<{ p: PersonalData; h: HouseholdData }>(init);
    return (
      <Personal
        me={me} personal={d.p} household={d.h} repos={{ personal, household }}
        now={() => '2026-12-13T00:00:00.000Z'}
        onDone={async () => { setD({ p: await personal.load(), h: await household.load() }); }}
        onImport={opts.onImport}
      />
    );
  }
  render(<Harness />);
  return { personal, household };
}

describe('Personal screen', () => {
  const openAssets = () => fireEvent.click(screen.getByRole('button', { name: '資産管理' }));
  const titles = () => [...document.querySelectorAll('title')].map((e) => e.textContent);

  it('assets empty state points to import', async () => {
    const onImport = vi.fn();
    await setup({ ptxs: [], balances: [], onImport });
    openAssets();
    expect(screen.getByText('銀行のCSVか楽天証券の資産残高CSVを取り込むと、残高と資産の推移がここに出ます')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '取り込みへ' }));
    expect(onImport).toHaveBeenCalledTimes(1);
  });

  it('assets chart: gap months say データなし, past months end-of-month, current month as-of', async () => {
    await setup({ ptxs: [] });
    openAssets();
    expect(titles()).toContain('2026年1月 データなし');
    expect(titles()).toContain('2026年11月末 ¥100');
    expect(titles()).toContain('2026年12月10日時点 ¥5,000');
  });

  it('assets diff compares only accounts that had a balance last month-end, and notes new accounts', async () => {
    await setup({ ptxs: [], balances: [
      { accountId: 'a_1', date: '2026-11-30', balance: 100 },
      { accountId: 'a_1', date: '2026-12-10', balance: 600 },
      { accountId: 'a_2', date: '2026-12-05', balance: 3000 },
    ] });
    openAssets();
    expect(screen.getByText('¥3,600')).toBeTruthy();
    expect(screen.getByText('先月末から +¥500')).toBeTruthy();
    expect(screen.getByText('新しい口座 ¥3,000 を含まない')).toBeTruthy();
  });

  it('switches between spending and assets views', async () => {
    await setup({ ptxs: [ptx('t1', { amount: -700 })] });
    expect(screen.queryByText('総資産')).toBeNull();
    expect(screen.getByText('口座')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '資産管理' }));
    expect(screen.getByText('総資産')).toBeTruthy();
    expect(screen.getByText('これから追加')).toBeTruthy();
    expect(screen.getByLabelText('過去12か月の総資産の推移')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '支出管理' }));
    expect(screen.queryByText('総資産')).toBeNull();
    expect(screen.getByText('費目別')).toBeTruthy();
  });

  it('return to household clears excluded', async () => {
    const p = ptx('t1', { household: false });
    const { personal, household } = await setup({
      ptxs: [p], htxs: [{ ...toHousehold(p, 'm_1', 'm_1'), excluded: true }],
    });
    fireEvent.click(screen.getByText('家計に戻す'));
    await waitFor(async () => expect((await household.load()).transactions[0].excluded).toBe(false));
    const pp = (await personal.load()).transactions[0];
    expect(pp.household).toBe(true);
    expect((await household.load()).transactions[0].updatedAt).toBe(pp.updatedAt);
  });

  it('return to household adds a household row when missing', async () => {
    const { personal, household } = await setup({ ptxs: [ptx('t1', { household: false })] });
    fireEvent.click(screen.getByText('家計に戻す'));
    await waitFor(async () => expect((await household.load()).transactions.length).toBe(1));
    expect((await personal.load()).transactions[0].household).toBe(true);
    expect((await household.load()).transactions[0]).toMatchObject({ id: 't1', ownerId: 'm_1', excluded: false });
  });

  it('kind change to income deletes the household row', async () => {
    const p = ptx('t1');
    const { personal, household } = await setup({ ptxs: [p], htxs: [toHousehold(p, 'm_1', 'm_1')] });
    fireEvent.change(screen.getByLabelText('種別'), { target: { value: 'income' } });
    await waitFor(async () => expect((await personal.load()).transactions[0].kind).toBe('income'));
    expect((await personal.load()).transactions[0].household).toBe(false);
    await waitFor(async () => expect((await household.load()).transactions).toEqual([]));
  });

  it('category change updates both rows as manual', async () => {
    const p = ptx('t1');
    const { personal, household } = await setup({ ptxs: [p], htxs: [toHousehold(p, 'm_1', 'm_1')] });
    fireEvent.change(screen.getByLabelText('大項目'), { target: { value: '食費' } });
    fireEvent.click(screen.getByText('この費目にする'));
    await waitFor(async () => expect((await personal.load()).transactions[0].major).toBe('食費'));
    expect((await personal.load()).transactions[0].classifiedBy).toBe('manual');
    expect((await household.load()).transactions[0]).toMatchObject({ major: '食費', classifiedBy: 'manual' });
  });

  it('shows summary, latest balance and no-balance account', async () => {
    await setup({ ptxs: [
      ptx('t1', { household: false, amount: -300 }),
      ptx('t2', { amount: -700 }),
      ptx('t3', { kind: 'income', household: false, amount: 9000 }),
    ] });
    const stat = (label: string) => [...document.querySelectorAll('.stat')].find((e) => e.textContent!.startsWith(label)) as HTMLElement;
    expect(within(stat('収入')).getByText('+¥9,000')).toBeTruthy();
    expect(within(stat('支出')).getByText('¥1,000')).toBeTruthy();
    expect(within(stat('収支')).getByText('+¥8,000')).toBeTruthy();
    expect(document.body.textContent).toContain('家計分 ¥700 ・ 個人分 ¥300');
    expect(screen.getByText('銀行A').parentElement!.textContent).toContain('¥5,000');
    expect(screen.getByText('12月10日時点')).toBeTruthy();
    expect(screen.getByText('銀行B').parentElement!.textContent).toContain('残高なし');
    expect(within(screen.getByRole('img', { name: '過去12か月の収入・支出' }).parentElement!).getByText('収入')).toBeTruthy();
  });
});
