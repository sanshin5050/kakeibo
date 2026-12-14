import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { afterEach, describe, expect, it } from 'vitest';
import { ManualEntry } from '../../src/ui/screens/ManualEntry';
import { MemoryTableStore } from '../../src/store/memoryStore';
import { ensureSchema } from '../../src/store/ensureSchema';
import { HOUSEHOLD_SHEETS, PERSONAL_SHEETS } from '../../src/store/schema';
import { HouseholdRepo, PersonalRepo, type HouseholdData, type PersonalData } from '../../src/store/repo';
import type { Account, Member, Rule } from '../../src/domain/types';

afterEach(cleanup);

const me: Member = { id: 'm_1', name: '太郎', email: 'a@example.com', groupId: 'g_1', joinedAt: '' };
const other: Member = { id: 'm_2', name: '花子', email: 'b@example.com', groupId: 'g_1', joinedAt: '' };
const cash: Account = {
  id: 'a_cash', name: '現金', type: 'cash', ownerId: 'm_1', definitionId: '', primaryHolderId: 'm_1', cutoverDate: '', mfAliases: [],
};

async function setup(opts: { withCash?: boolean; rules?: Rule[]; failHouseholdOnce?: boolean; reloadFails?: boolean } = {}) {
  const flags = { reloadFails: opts.reloadFails ?? false };
  const pStore = new MemoryTableStore();
  const hStore = new MemoryTableStore();
  await ensureSchema(pStore, PERSONAL_SHEETS);
  await ensureSchema(hStore, HOUSEHOLD_SHEETS);
  const personal = new PersonalRepo(pStore);
  const household = new HouseholdRepo(hStore);
  await household.saveMembers([me, other]);
  await household.saveGroups([{ id: 'g_1', name: '夫' }]);
  await household.saveCategories([
    { major: '食費', minors: ['コンビニ'], groupId: 'g_1' },
    { major: '未分類', minors: [], groupId: '' },
  ]);
  if (opts.rules) await household.saveRules(opts.rules);
  if (opts.withCash !== false) await personal.saveAccounts([cash]);
  if (opts.failHouseholdOnce) {
    const orig = household.addTransactions.bind(household);
    let failed = false;
    household.addTransactions = async (t) => {
      if (!failed) { failed = true; throw new Error('boom'); }
      return orig(t);
    };
  }
  const init = { p: await personal.load(), h: await household.load() };
  let doneCount = 0;
  function Harness() {
    const [d, setD] = useState<{ p: PersonalData; h: HouseholdData }>(init);
    return (
      <ManualEntry
        me={me} personal={d.p} household={d.h} repos={{ personal, household }}
        now={() => '2026-12-13T00:00:00.000Z'}
        onDone={async () => { doneCount++; if (flags.reloadFails) return false; setD({ p: await personal.load(), h: await household.load() }); }}
      />
    );
  }
  render(<Harness />);
  return { personal, household, done: () => doneCount, flags };
}

const fill = (amount: string, merchant: string) => {
  fireEvent.input(screen.getByLabelText('金額'), { target: { value: amount } });
  fireEvent.input(screen.getByLabelText('利用先'), { target: { value: merchant } });
};

describe('ManualEntry', () => {
  it('amount entered positive saved negative', async () => {
    const { personal } = await setup();
    fill('1200', 'パン屋');
    fireEvent.click(screen.getByText('登録'));
    await waitFor(async () => expect((await personal.load()).transactions.length).toBe(1));
    expect((await personal.load()).transactions[0]).toMatchObject({
      amount: -1200, kind: 'expense', date: '2026-12-13', month: '2026-12', merchantRaw: 'パン屋',
      accountId: 'a_cash', payerId: 'm_1', source: 'manual', status: 'confirmed', household: true,
      dedupKey: 'manual-m_1-20261213-0001', id: 'm_1-20261213-0001',
    });
  });

  it('manual entry by self writes both', async () => {
    const { personal, household, done } = await setup();
    fill('500', 'パン屋');
    fireEvent.change(screen.getByLabelText('大項目'), { target: { value: '食費' } });
    fireEvent.click(screen.getByText('登録'));
    await waitFor(() => screen.getByText('登録しました'));
    const p = (await personal.load()).transactions[0];
    const h = (await household.load()).transactions[0];
    expect(p).toMatchObject({ major: '食費', classifiedBy: 'manual' });
    expect(h).toMatchObject({ id: p.id, ownerId: 'm_1', registeredBy: 'm_1', major: '食費', excluded: false });
    expect(done()).toBe(1);
    expect((screen.getByLabelText('金額') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('利用先') as HTMLInputElement).value).toBe('');
  });

  it('proxy entry writes household only with owner set', async () => {
    const { personal, household } = await setup();
    fireEvent.change(screen.getByLabelText('支払者'), { target: { value: 'm_2' } });
    expect(screen.queryByLabelText('口座')).toBeNull();
    fill('800', 'スーパー');
    fireEvent.click(screen.getByText('登録'));
    await waitFor(async () => expect((await household.load()).transactions.length).toBe(1));
    expect((await personal.load()).transactions.length).toBe(0);
    expect((await household.load()).transactions[0]).toMatchObject({
      ownerId: 'm_2', registeredBy: 'm_1', payerId: 'm_2', accountId: '', amount: -800,
    });
  });

  it('proxy option disables income', async () => {
    await setup();
    const sel = screen.getByLabelText('種別') as HTMLSelectElement;
    const income = () => Array.from(sel.options).find((o) => o.value === 'income')!;
    expect(income().disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('支払者'), { target: { value: 'm_2' } });
    expect(income().disabled).toBe(true);
  });

  it('income is saved positive and not added to household', async () => {
    const { personal, household } = await setup();
    fireEvent.change(screen.getByLabelText('種別'), { target: { value: 'income' } });
    fill('3000', 'お小遣い');
    fireEvent.click(screen.getByText('登録'));
    await waitFor(async () => expect((await personal.load()).transactions.length).toBe(1));
    expect((await personal.load()).transactions[0]).toMatchObject({ amount: 3000, kind: 'income', household: false });
    expect((await household.load()).transactions.length).toBe(0);
  });

  it('auto-creates the cash account when missing', async () => {
    const { personal } = await setup({ withCash: false });
    expect(screen.getByText('現金（自動作成）')).toBeTruthy();
    fill('100', 'ガム');
    fireEvent.click(screen.getByText('登録'));
    await waitFor(async () => expect((await personal.load()).transactions.length).toBe(1));
    const accts = (await personal.load()).accounts;
    expect(accts.length).toBe(1);
    expect(accts[0]).toMatchObject({ name: '現金', type: 'cash', ownerId: 'm_1', primaryHolderId: 'm_1', definitionId: '' });
    expect((await personal.load()).transactions[0].accountId).toBe(accts[0].id);
  });

  it.each(['0', '-5', '1.5', ''])('invalid amount %j blocks save', async (v) => {
    const { personal, done } = await setup();
    fill(v, 'パン屋');
    fireEvent.click(screen.getByText('登録'));
    await waitFor(() => screen.getByRole('alert'));
    expect((await personal.load()).transactions.length).toBe(0);
    expect(done()).toBe(0);
  });

  it('requires merchant', async () => {
    const { personal } = await setup();
    fill('100', '  ');
    fireEvent.click(screen.getByText('登録'));
    await waitFor(() => screen.getByRole('alert'));
    expect((await personal.load()).transactions.length).toBe(0);
  });
});

describe('ManualEntry defaults and exclusion', () => {
  it('default date comes from localDate', async () => {
    await setup();
    const d = new Date('2026-12-13T00:00:00.000Z');
    const pad = (n: number) => String(n).padStart(2, '0');
    const expected = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    expect((screen.getByLabelText('利用日') as HTMLInputElement).value).toBe(expected);
  });

  it('proxy entry matching an exclude rule is written excluded', async () => {
    const { household } = await setup({ rules: [{
      priority: 10, match: 'contains', keyword: 'スーパー', accountId: '', major: '食費', minor: '',
      kind: '', excludeFromHousehold: true,
    }] });
    fireEvent.change(screen.getByLabelText('支払者'), { target: { value: 'm_2' } });
    fill('800', 'スーパー');
    fireEvent.click(screen.getByText('登録'));
    await waitFor(async () => expect((await household.load()).transactions.length).toBe(1));
    expect((await household.load()).transactions[0].excluded).toBe(true);
  });

  it('after a successful write whose reload fails, 登録 stays disabled until a reload succeeds', async () => {
    const t = await setup({ reloadFails: true });
    fill('1200', 'パン屋');
    fireEvent.click(screen.getByText('登録'));
    await screen.findByText('再読み込みしてからやり直してください');
    expect((screen.getByRole('button', { name: '登録' }) as HTMLButtonElement).disabled).toBe(true);
    expect((await t.personal.load()).transactions).toHaveLength(1);
    t.flags.reloadFails = false;
    fireEvent.click(screen.getByRole('button', { name: '再読み込み' }));
    await waitFor(() => expect((screen.getByRole('button', { name: '登録' }) as HTMLButtonElement).disabled).toBe(false));
  });

  it('after a failed write the 登録 button stays disabled until a reload succeeds (no duplicate ids)', async () => {
    const t = await setup({ failHouseholdOnce: true, reloadFails: true });
    fill('1200', 'パン屋');
    fireEvent.click(screen.getByText('登録'));
    await screen.findByText('再読み込みしてからやり直してください');
    expect((screen.getByRole('button', { name: '登録' }) as HTMLButtonElement).disabled).toBe(true);
    t.flags.reloadFails = false;
    fireEvent.click(screen.getByRole('button', { name: '再読み込み' }));
    await waitFor(() => expect(screen.queryByText('再読み込みしてからやり直してください')).toBeNull());
    expect((screen.getByRole('button', { name: '登録' }) as HTMLButtonElement).disabled).toBe(false);
    fill('300', 'ガム');
    fireEvent.click(screen.getByText('登録'));
    await waitFor(async () => expect((await t.personal.load()).transactions).toHaveLength(2));
    const ids = (await t.personal.load()).transactions.map((x) => x.id);
    expect(new Set(ids).size).toBe(2);
  });
});
