import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Household } from '../../src/ui/screens/Household';
import { MemoryTableStore } from '../../src/store/memoryStore';
import { ensureSchema } from '../../src/store/ensureSchema';
import { HOUSEHOLD_SHEETS, PERSONAL_SHEETS } from '../../src/store/schema';
import { HouseholdRepo, PersonalRepo, type HouseholdData, type PersonalData } from '../../src/store/repo';
import type { Budget, HouseholdTransaction, Member, Rule, SharedAccount, SharedBalance, Transaction } from '../../src/domain/types';

afterEach(cleanup);

const me: Member = { id: 'm_1', name: '太郎', email: 'a@example.com', groupId: 'g_1', joinedAt: '' };
const other: Member = { id: 'm_2', name: '花子', email: 'b@example.com', groupId: 'g_2', joinedAt: '' };

function ptx(id: string, over: Partial<Transaction> = {}): Transaction {
  return {
    id, date: '2026-12-03', month: '2026-12', amount: -1280, accountId: 'a_1', payerId: 'm_1',
    merchantRaw: 'ローソン', merchant: 'ローソン', major: '未分類', minor: '', kind: 'expense',
    household: true, status: 'confirmed', classifiedBy: 'unclassified', source: 's', sourceRef: '',
    dedupKey: id, memo: '', updatedAt: '2026-12-01T00:00:00.000Z', ...over,
  };
}
function htx(id: string, over: Partial<HouseholdTransaction> = {}): HouseholdTransaction {
  const rest: Partial<Transaction> = ptx(id);
  delete rest.kind;
  delete rest.household;
  return { ...(rest as Omit<Transaction, 'kind' | 'household'>), ownerId: 'm_1', registeredBy: 'm_1', excluded: false, ...over };
}

async function setup(opts: { htxs: HouseholdTransaction[]; ptxs?: Transaction[]; rules?: Rule[]; extraBudgets?: Budget[];
  shared?: { accounts: SharedAccount[]; balances: SharedBalance[] } }) {
  const pStore = new MemoryTableStore();
  const hStore = new MemoryTableStore();
  await ensureSchema(pStore, PERSONAL_SHEETS);
  await ensureSchema(hStore, HOUSEHOLD_SHEETS);
  const personal = new PersonalRepo(pStore);
  const household = new HouseholdRepo(hStore);
  await household.saveMembers([me, other]);
  await household.saveGroups([{ id: 'g_1', name: '夫' }, { id: 'g_2', name: '妻' }]);
  await household.saveCategories([
    { major: '食費', minors: ['コンビニ', '外食'], groupId: 'g_1' },
    { major: '日用品', minors: ['雑貨'], groupId: 'g_2' },
    { major: '未分類', minors: [], groupId: '' },
  ]);
  await household.saveBudgets([{ month: '2026-12', groupId: 'g_1', amount: 10000, major: '' }, ...(opts.extraBudgets ?? [])]);
  await household.saveSettings({ defaultGroupId: 'g_1' });
  if (opts.rules) await household.saveRules(opts.rules);
  if (opts.shared) {
    await household.addSharedAccounts(opts.shared.accounts);
    await household.addSharedBalances(opts.shared.balances);
  }
  await household.addTransactions(opts.htxs);
  await personal.addTransactions(opts.ptxs ?? []);
  const init = { p: await personal.load(), h: await household.load() };
  function Harness() {
    const [d, setD] = useState<{ p: PersonalData; h: HouseholdData }>(init);
    return (
      <Household
        me={me} personal={d.p} household={d.h} repos={{ personal, household }}
        now={() => '2026-12-13T00:00:00.000Z'}
        onDone={async () => { setD({ p: await personal.load(), h: await household.load() }); }}
      />
    );
  }
  const view = render(<Harness />);
  return { personal, household, view };
}

async function clickYes() {
  await waitFor(() => expect((screen.getByText('はい') as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByText('はい'));
}

describe('Household screen', () => {
  it('shows group budget bars', async () => {
    await setup({ htxs: [htx('t1', { major: '食費', amount: -2500 }), htx('t2', { major: '日用品', amount: -800, payerId: 'm_1' })] });
    expect(screen.getByText('2026年12月')).toBeTruthy();
    expect(screen.getByText('¥2,500 / ¥10,000')).toBeTruthy();
    expect(screen.getByText('残り ¥7,500・消化率 25%')).toBeTruthy();
    expect(screen.getByText('予算なし')).toBeTruthy();
    expect(screen.getByText('夫が妻の分を立て替え ¥800')).toBeTruthy();
    expect(screen.getByLabelText('過去12か月の推移')).toBeTruthy();
  });

  it('shows category budget vs actual with an over-budget marker', async () => {
    await setup({
      htxs: [htx('t1', { major: '食費', amount: -12000 }), htx('t2', { major: '日用品', amount: -800 })],
      extraBudgets: [{ month: '2026-10', groupId: 'g_1', amount: 10000, major: '食費' }],
    });
    const meter = within(screen.getByLabelText('費目別'));
    expect(meter.getByText('¥12,000 / ¥10,000')).toBeTruthy();
    expect(meter.getByText('¥2,000 超過')).toBeTruthy();
    expect(document.body.textContent).toContain('予算対比：予算のある費目 1件中 1件が超過');
    // no budget: plain amount and share
    expect(screen.getByLabelText('日用品で絞り込み').textContent).toContain('¥800');
  });

  it('a refund in a budgeted category never shows a negative bar or percentage', async () => {
    await setup({
      htxs: [htx('t1', { major: '食費', amount: 500 })],
      extraBudgets: [{ month: '2026-12', groupId: 'g_1', amount: 60000, major: '食費' }],
    });
    const row = screen.getByLabelText('食費で絞り込み');
    expect(row.textContent).toContain('残り ¥60,500・0%');
    expect(row.textContent).not.toContain('-');
    expect(row.querySelector('.thin > span')!.getAttribute('style')).toContain('width: 0%');
  });

  it('switches month', async () => {
    await setup({ htxs: [htx('t1', { month: '2026-11', date: '2026-11-02', merchantRaw: '先月の店' })] });
    expect(screen.queryByText('先月の店')).toBeNull();
    fireEvent.click(screen.getByLabelText('前の月'));
    expect(screen.getByText('2026年11月')).toBeTruthy();
    expect(screen.getByText('先月の店')).toBeTruthy();
  });

  it('exclude hides row and updates personal for own tx', async () => {
    const { household, personal } = await setup({ htxs: [htx('t1')], ptxs: [ptx('t1')] });
    fireEvent.click(screen.getByText('家計から外す'));
    await waitFor(() => expect(screen.queryByText('ローソン')).toBeNull());
    expect((await household.load()).transactions[0].excluded).toBe(true);
    expect((await personal.load()).transactions[0].household).toBe(false);
    expect(screen.getByText('この店は次回から家計に載せない')).toBeTruthy();
  });

  it('exclude other member tx only updates household', async () => {
    const { household, personal } = await setup({
      htxs: [htx('t1', { ownerId: 'm_2', payerId: 'm_2' })], ptxs: [ptx('t1')],
    });
    fireEvent.click(screen.getByText('家計から外す'));
    await waitFor(() => expect(screen.queryByText('ローソン')).toBeNull());
    expect((await household.load()).transactions[0].excluded).toBe(true);
    expect((await personal.load()).transactions[0].household).toBe(true);
  });

  it('category change offers rule creation', async () => {
    const { household, personal } = await setup({ htxs: [htx('t1')], ptxs: [ptx('t1')] });
    fireEvent.change(screen.getByLabelText('大項目'), { target: { value: '食費' } });
    fireEvent.click(screen.getByText('この費目にする'));
    await waitFor(() => expect(screen.getByText('この店は次回からこの費目にする')).toBeTruthy());
    const h = (await household.load()).transactions[0];
    expect(h.major).toBe('食費');
    expect(h.classifiedBy).toBe('manual');
    expect(h.updatedAt).toBe('2026-12-13T00:00:00.000Z');
    const p = (await personal.load()).transactions[0];
    expect(p.major).toBe('食費');
    expect(p.classifiedBy).toBe('manual');
    await clickYes();
    await waitFor(async () => expect((await household.load()).rules.length).toBe(1));
    const r = (await household.load()).rules[0];
    expect(r).toMatchObject({ priority: 100, match: 'equals', keyword: 'ローソン', accountId: '', major: '食費', excludeFromHousehold: false });
  });

  it('new rule priority goes below the lowest existing; same key replaces in place', async () => {
    const base: Rule = { priority: 50, match: 'equals', keyword: 'ローソン', accountId: '', major: '日用品', minor: '', kind: '', excludeFromHousehold: false };
    const rule2: Rule = { ...base, priority: 70, keyword: 'セブン' };
    const { household } = await setup({ htxs: [htx('t1'), htx('t2', { date: '2026-12-02', merchant: 'ファミマ', merchantRaw: 'ファミマ' })], rules: [base, rule2] });
    // replace: ローソン keeps priority 50
    fireEvent.change(screen.getAllByLabelText('大項目')[0], { target: { value: '食費' } });
    fireEvent.click(screen.getAllByText('この費目にする')[0]);
    await clickYes();
    await waitFor(async () => expect((await household.load()).rules.find((r) => r.keyword === 'ローソン')?.major).toBe('食費'));
    let rules = (await household.load()).rules;
    expect(rules.length).toBe(2);
    expect(rules.find((r) => r.keyword === 'ローソン')?.priority).toBe(50);
    // new: ファミマ gets 40
    fireEvent.change(screen.getAllByLabelText('大項目')[1], { target: { value: '食費' } });
    fireEvent.click(screen.getAllByText('この費目にする')[1]);
    await clickYes();
    await waitFor(async () => expect((await household.load()).rules.length).toBe(3));
    rules = (await household.load()).rules;
    expect(rules.find((r) => r.keyword === 'ファミマ')?.priority).toBe(40);
  });

  it('exclude rule keeps tx major and sets excludeFromHousehold', async () => {
    const { household } = await setup({ htxs: [htx('t1', { major: '食費', minor: 'コンビニ' })] });
    fireEvent.click(screen.getByText('家計から外す'));
    await clickYes();
    await waitFor(async () => expect((await household.load()).rules.length).toBe(1));
    expect((await household.load()).rules[0]).toMatchObject({ major: '食費', minor: 'コンビニ', excludeFromHousehold: true, priority: 100 });
  });

  it('payer change updates household and personal for own tx', async () => {
    const { household, personal } = await setup({ htxs: [htx('t1')], ptxs: [ptx('t1')] });
    fireEvent.change(screen.getByLabelText('支払者'), { target: { value: 'm_2' } });
    await waitFor(async () => expect((await household.load()).transactions[0].payerId).toBe('m_2'));
    const p = (await personal.load()).transactions[0];
    expect(p.payerId).toBe('m_2');
    expect(p.classifiedBy).toBe('unclassified');
    expect((await household.load()).transactions[0].classifiedBy).toBe('unclassified');
  });

  it('restores excluded rows with 家計に戻す', async () => {
    const { household, personal } = await setup({
      htxs: [htx('t1', { excluded: true })], ptxs: [ptx('t1', { household: false })],
    });
    expect(screen.queryByText('ローソン')).toBeNull();
    fireEvent.click(screen.getByLabelText('外した明細も表示'));
    expect(screen.getByText('家計から外した')).toBeTruthy();
    fireEvent.click(screen.getByText('家計に戻す'));
    await waitFor(async () => expect((await household.load()).transactions[0].excluded).toBe(false));
    expect((await personal.load()).transactions[0].household).toBe(true);
  });

  it('filters to unclassified', async () => {
    await setup({ htxs: [htx('t1'), htx('t2', { major: '食費', merchantRaw: 'ごはん屋', merchant: 'ごはん屋' })] });
    fireEvent.click(screen.getByLabelText('未分類で絞り込み'));
    expect(screen.queryByText('ごはん屋')).toBeNull();
    fireEvent.click(screen.getByLabelText('絞り込みを解除'));
    expect(screen.getByText('ごはん屋')).toBeTruthy();
  });

  it('major then minor then button writes once with both values', async () => {
    const { household } = await setup({ htxs: [htx('t1')], ptxs: [ptx('t1')] });
    const spy = vi.spyOn(household, 'updateTransactions');
    const btn = screen.getByText('この費目にする') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('大項目'), { target: { value: '食費' } });
    fireEvent.change(screen.getByLabelText('中項目'), { target: { value: 'コンビニ' } });
    expect(spy).not.toHaveBeenCalled();
    fireEvent.click(btn);
    await waitFor(() => screen.getByText('この店は次回からこの費目にする'));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0][0]).toMatchObject({ major: '食費', minor: 'コンビニ' });
    await clickYes();
    await waitFor(async () => expect((await household.load()).rules.length).toBe(1));
    expect((await household.load()).rules[0]).toMatchObject({ major: '食費', minor: 'コンビニ' });
  });

  it('disables action controls while a write is in flight', async () => {
    const { household } = await setup({ htxs: [htx('t1')], ptxs: [ptx('t1')] });
    let release: () => void = () => {};
    const orig = household.updateTransactions.bind(household);
    household.updateTransactions = async (t) => {
      await new Promise<void>((r) => { release = r; });
      return orig(t);
    };
    fireEvent.change(screen.getByLabelText('大項目'), { target: { value: '食費' } });
    fireEvent.click(screen.getByText('この費目にする'));
    await waitFor(() => expect((screen.getByLabelText('支払者') as HTMLSelectElement).disabled).toBe(true));
    expect((screen.getByLabelText('大項目') as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByLabelText('中項目') as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByText('家計から外す') as HTMLButtonElement).disabled).toBe(true);
    release();
    await waitFor(() => expect((screen.getByLabelText('支払者') as HTMLSelectElement).disabled).toBe(false));
  });

  it('merchant text with html is rendered as text', async () => {
    const evil = '<img src=x onerror=alert(1)>';
    const { view } = await setup({ htxs: [htx('t1', { merchantRaw: evil, merchant: evil })] });
    expect(screen.getByText(evil)).toBeTruthy();
    expect(view.container.querySelector('img')).toBeNull();
  });
});

describe('Household assets view', () => {
  const sa = (id: string, name: string, ownerId: string): SharedAccount => ({ id, name, type: 'bank', ownerId });
  const sb = (accountId: string, date: string, balance: number, ownerId: string): SharedBalance =>
    ({ id: `${accountId}|${date}`, accountId, date, balance, ownerId });
  const shared = {
    accounts: [sa('a1', '銀行A', 'm_1'), sa('a2', '銀行B', 'm_1'), sa('a3', '銀行C', 'm_2')],
    balances: [sb('a1', '2026-12-10', 500000, 'm_1'), sb('a1', '2026-11-30', 400000, 'm_1'), sb('a3', '2026-12-01', 800000, 'm_2')],
  };

  it('has no switch while nothing is shared', async () => {
    await setup({ htxs: [] });
    expect(screen.queryByRole('button', { name: '資産' })).toBeNull();
  });

  it('shows total, per person subtotal, as-of dates and an account without a balance', async () => {
    await setup({ htxs: [], shared });
    fireEvent.click(screen.getByRole('button', { name: '資産' }));
    expect(screen.getByText('世帯の資産').nextSibling?.textContent).toBe('¥1,300,000');
    expect(screen.getByText('共有されている口座だけの合計です')).toBeTruthy();
    expect(screen.getByText('銀行A').closest('li')?.textContent).toContain('¥500,000');
    expect(screen.getByText('銀行A').closest('li')?.textContent).toContain('12月10日時点');
    expect(screen.getByText('銀行B').closest('li')?.textContent).toContain('残高なし');
    expect(screen.getByRole('heading', { name: '花子' }).parentElement?.textContent).toContain('¥800,000');
    expect(screen.getByLabelText('過去12か月の世帯の資産の推移')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '支出' }));
    expect(screen.getByLabelText('担当グループ別')).toBeTruthy();
  });

  it('ignores tampered rows: unknown owner, mismatched balance owner, duplicate ids', async () => {
    await setup({ htxs: [], shared: {
      accounts: [...shared.accounts, sa('z', 'ゴースト口座', 'm_gone'), sa('a1', '銀行A（複製）', 'm_2')],
      balances: [...shared.balances, sb('z', '2026-12-01', 9_000_000, 'm_gone'), sb('a3', '2026-12-05', 7_000_000, 'm_1')],
    } });
    fireEvent.click(screen.getByRole('button', { name: '資産' }));
    expect(screen.getByText('世帯の資産').nextSibling?.textContent).toBe('¥1,300,000');
    expect(screen.queryByText('ゴースト口座')).toBeNull();
    expect(screen.queryByText('銀行A（複製）')).toBeNull();
  });
});
