import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Import } from '../../src/ui/screens/Import';
import { MemoryTableStore } from '../../src/store/memoryStore';
import { ensureSchema } from '../../src/store/ensureSchema';
import { HOUSEHOLD_SHEETS, PERSONAL_SHEETS } from '../../src/store/schema';
import { HouseholdRepo, PersonalRepo, type HouseholdData, type PersonalData } from '../../src/store/repo';
import type { Account, ImportDefinition, Member } from '../../src/domain/types';
import { SEC_CSV } from '../fixtures/rakutenSec';

afterEach(cleanup);

const me: Member = { id: 'm_1', name: '太郎', email: 'a@example.com', groupId: 'g_1', joinedAt: '' };
const cardDef: ImportDefinition = {
  id: 'card_t', name: 'テストカード', accountType: 'card', builtin: false,
  detect: { headerIncludes: ['利用日', '利用先', '利用金額'] },
  columns: { date: '利用日', merchant: '利用先', amount: '利用金額' },
  amountSign: 'expense-positive', kindRules: [],
};
const account: Account = {
  id: 'a_card', name: 'カードA', type: 'card', ownerId: 'm_1', definitionId: 'card_t',
  primaryHolderId: 'm_1', cutoverDate: '', mfAliases: [],
};
const bankDef: ImportDefinition = {
  id: 'bank_t', name: 'テスト銀行', accountType: 'bank', builtin: false,
  detect: { headerIncludes: ['日付', '摘要', '出金', '残高'] },
  columns: { date: '日付', merchant: '摘要', outflow: '出金', balance: '残高' },
  amountSign: 'expense-positive', kindRules: [],
};
const bankAccount: Account = {
  id: 'a_bank', name: '銀行A', type: 'bank', ownerId: 'm_1', definitionId: 'bank_t',
  primaryHolderId: 'm_1', cutoverDate: '', mfAliases: [],
};
const BANK_CSV = '日付,摘要,出金,残高\n2026/12/01,A,100,9900\n2026/12/03,B,200,9700\n2026/12/03,C,300,9400\n2026/12/02,D,50,9850\n';
const CARD_CSV = '利用日,利用先,利用金額\n2026/12/01,ローソン,1280\n2026/12/02,スーパー,3000\n2026/12/02,スーパー,3000\n';
const MF_CSV = '"計算対象","日付","内容","金額（円）","保有金融機関","大項目","中項目","メモ","振替","ID"\n'
  + '"1","2026/12/03","ローソン","-1280","テスト楽天カード","食費","コンビニ","","0","id-001"\n'
  + '"1","2026/12/25","給与","250000","テスト銀行","収入","給与","","0","id-004"\n';

async function setup(opts: { accounts?: Account[]; slow?: boolean; failHouseholdOnce?: boolean; reloadFails?: boolean } = {}) {
  const flags = { reloadFails: opts.reloadFails ?? false };
  const pStore = new MemoryTableStore();
  const hStore = new MemoryTableStore();
  await ensureSchema(pStore, PERSONAL_SHEETS);
  await ensureSchema(hStore, HOUSEHOLD_SHEETS);
  const personal = new PersonalRepo(pStore);
  const household = new HouseholdRepo(hStore);
  await personal.saveAccounts(opts.accounts ?? [account]);
  await personal.saveDefinitions([cardDef, bankDef]);
  let release: () => void = () => {};
  if (opts.slow) {
    const orig = personal.addTransactions.bind(personal);
    const gate = new Promise<void>((r) => { release = r; });
    personal.addTransactions = async (t) => {
      await gate;
      return orig(t);
    };
  }
  if (opts.failHouseholdOnce) {
    const orig = household.addTransactions.bind(household);
    let failed = false;
    household.addTransactions = async (t) => {
      if (!failed) { failed = true; throw new Error('boom'); }
      return orig(t);
    };
  }
  const init = { p: await personal.load(), h: await household.load() };
  const onDone = vi.fn();
  let setDExt: (d: { p: PersonalData; h: HouseholdData }) => void = () => {};
  function Harness() {
    const [d, setD] = useState<{ p: PersonalData; h: HouseholdData }>(init);
    setDExt = setD;
    return (
      <Import
        me={me} personal={d.p} household={d.h} repos={{ personal, household }}
        now={() => '2026-12-13T00:00:00.000Z'}
        onDone={async () => { onDone(); if (flags.reloadFails) return false; setD({ p: await personal.load(), h: await household.load() }); }}
      />
    );
  }
  const view = render(<Harness />);
  const pick = (name: string, text: string) => {
    const input = view.container.querySelector('input[type=file]') as HTMLInputElement;
    const file = new File([text], name, { type: 'text/csv' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);
  };
  return { personal, household, pick, onDone, release: () => release(), flags, reload: async () => { setDExt({ p: await personal.load(), h: await household.load() }); } };
}

describe('Import screen', () => {
  it('preview shows counts then import writes personal and household', async () => {
    const t = await setup();
    t.pick('a.csv', CARD_CSV);
    await screen.findByText('追加');
    expect(screen.getByText('追加').nextSibling?.textContent).toBe('3件');
    expect(screen.getByText('期間').nextSibling?.textContent).toContain('2026-12-01');
    await t.personal.load().then((p) => expect(p.transactions).toHaveLength(0));
    fireEvent.click(screen.getByRole('button', { name: '取り込む' }));
    await waitFor(() => expect(t.onDone).toHaveBeenCalled());
    const p = await t.personal.load();
    expect(p.transactions).toHaveLength(3);
    expect(p.accounts[0].cutoverDate).toBe('2026-12-01');
    expect(p.imports).toHaveLength(1);
    expect((await t.household.load()).transactions).toHaveLength(3);
  });

  it('second import of same file adds nothing', async () => {
    const t = await setup();
    t.pick('a.csv', CARD_CSV);
    await screen.findByText('追加');
    fireEvent.click(screen.getByRole('button', { name: '取り込む' }));
    await waitFor(() => expect(t.onDone).toHaveBeenCalled());
    t.pick('a.csv', CARD_CSV);
    await waitFor(() => expect(screen.getByText('追加').nextSibling?.textContent).toBe('0件'));
    expect(screen.getByText('重複').nextSibling?.textContent).toBe('3件');
    expect((screen.getByRole('button', { name: '取り込む' }) as HTMLButtonElement).disabled).toBe(true);
    expect((await t.personal.load()).transactions).toHaveLength(3);
  });

  it('mf import asks institution mapping and household start month', async () => {
    const t = await setup({ accounts: [] });
    t.pick('mf.csv', MF_CSV);
    await screen.findByText('テスト楽天カード');
    expect(screen.getByText('テスト銀行')).toBeTruthy();
    const month = screen.getByLabelText('家計に載せる開始月') as HTMLInputElement;
    expect(month.value).toBe('2026-12');
    fireEvent.input(month, { target: { value: '2027-01' } });
    await waitFor(() => expect(screen.getByText('追加').nextSibling?.textContent).toBe('2件'));
    fireEvent.click(screen.getByRole('button', { name: '取り込む' }));
    await waitFor(() => expect(t.onDone).toHaveBeenCalled());
    const p = await t.personal.load();
    expect(p.accounts.map((a) => a.mfAliases).sort()).toEqual([['テスト楽天カード'], ['テスト銀行']]);
    expect(p.accounts.every((a) => a.definitionId === 'mf_me')).toBe(true);
    expect(p.transactions).toHaveLength(2);
    expect(p.transactions.every((x) => x.household === false)).toBe(true);
    expect((await t.household.load()).transactions).toHaveLength(0);
  });

  it('import button disabled while running', async () => {
    const t = await setup({ slow: true });
    t.pick('a.csv', CARD_CSV);
    await screen.findByText('追加');
    const btn = screen.getByRole('button', { name: '取り込む' }) as HTMLButtonElement;
    fireEvent.click(btn);
    await waitFor(() => expect(btn.disabled).toBe(true));
    fireEvent.click(btn);
    t.release();
    await waitFor(() => expect(t.onDone).toHaveBeenCalledTimes(1));
    expect((await t.personal.load()).transactions).toHaveLength(3);
  });

  it('shows csv errors and stays usable', async () => {
    const t = await setup();
    t.pick('bad.csv', '利用日,利用先\n"2026/12/01,x');
    await screen.findByRole('alert');
    t.pick('a.csv', CARD_CSV);
    await screen.findByText('追加');
  });

  const MF_ONE = MF_CSV.split('\n').slice(0, 2).join('\n') + '\n';
  const CARD_LATE = '利用日,利用先,利用金額\n2026/12/03,ローソン,1280\n2026/12/05,スーパー,500\n';

  it('card import after mf removes mf rows on or after first card date, personal and household', async () => {
    const t = await setup();
    t.pick('mf.csv', MF_ONE);
    const sel = await screen.findByLabelText('テスト楽天カードの口座');
    fireEvent.change(sel, { target: { value: 'a_card' } });
    await waitFor(() => expect(screen.getByText('追加').nextSibling?.textContent).toBe('1件'));
    fireEvent.click(screen.getByRole('button', { name: '取り込む' }));
    await waitFor(() => expect(t.onDone).toHaveBeenCalledTimes(1));
    expect((await t.household.load()).transactions).toHaveLength(1);
    t.pick('card.csv', CARD_LATE);
    await waitFor(() => expect(screen.getByText('切替日で置き換える明細').nextSibling?.textContent).toBe('1件'));
    fireEvent.click(screen.getByRole('button', { name: '取り込む' }));
    await waitFor(() => expect(t.onDone).toHaveBeenCalledTimes(2));
    const p = await t.personal.load();
    expect(p.transactions.map((x) => x.source)).toEqual(['card_t', 'card_t']);
    expect((await t.household.load()).transactions).toHaveLength(2);
  });

  it('mf import after card drops mf rows on or after the cutover date', async () => {
    const t = await setup();
    t.pick('card.csv', CARD_LATE);
    await screen.findByText('追加');
    fireEvent.click(screen.getByRole('button', { name: '取り込む' }));
    await waitFor(() => expect(t.onDone).toHaveBeenCalledTimes(1));
    t.pick('mf.csv', MF_ONE);
    const sel = await screen.findByLabelText('テスト楽天カードの口座');
    fireEvent.change(sel, { target: { value: 'a_card' } });
    await waitFor(() => expect(screen.getByText('範囲外').nextSibling?.textContent).toBe('1件'));
    expect(screen.getByText('追加').nextSibling?.textContent).toBe('0件');
  });

  it('after a failed commit the screen reloads and a retry adds no duplicates', async () => {
    const t = await setup({ failHouseholdOnce: true });
    t.pick('a.csv', CARD_CSV);
    await screen.findByText('追加');
    fireEvent.click(screen.getByRole('button', { name: '取り込む' }));
    await screen.findByRole('alert');
    await waitFor(() => expect(t.onDone).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText('追加').nextSibling?.textContent).toBe('0件'));
    expect((await t.personal.load()).transactions).toHaveLength(3);
  });

  it('mf with two institutions on one account keeps both aliases and unique ids', async () => {
    const t = await setup();
    t.pick('mf.csv', MF_CSV.replace('"テスト銀行"', '"テスト楽天カード別名"').replace('2026/12/25', '2026/12/03'));
    for (const inst of ['テスト楽天カード', 'テスト楽天カード別名']) {
      fireEvent.change(await screen.findByLabelText(`${inst}の口座`), { target: { value: 'a_card' } });
    }
    fireEvent.click(await screen.findByRole('button', { name: '取り込む' }));
    await waitFor(() => expect(t.onDone).toHaveBeenCalled());
    const p = await t.personal.load();
    expect(p.accounts[0].mfAliases.sort()).toEqual(['テスト楽天カード', 'テスト楽天カード別名']);
    expect(new Set(p.transactions.map((x) => x.id)).size).toBe(p.transactions.length);
  });

  it('allows saving only alias mappings when no rows are added', async () => {
    const t = await setup();
    t.pick('mf.csv', MF_ONE);
    fireEvent.change(await screen.findByLabelText('テスト楽天カードの口座'), { target: { value: 'a_card' } });
    fireEvent.click(await screen.findByRole('button', { name: '取り込む' }));
    await waitFor(() => expect(t.onDone).toHaveBeenCalledTimes(1));
    t.pick('mf2.csv', MF_ONE);
    await waitFor(() => expect(screen.getByText('重複').nextSibling?.textContent).toBe('1件'));
    expect((screen.getByRole('button', { name: '取り込む' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('after a failed write whose reload also fails, import stays disabled until a reload succeeds', async () => {
    const t = await setup({ failHouseholdOnce: true, reloadFails: true });
    t.pick('a.csv', CARD_CSV);
    await screen.findByText('追加');
    fireEvent.click(screen.getByRole('button', { name: '取り込む' }));
    await screen.findByText('再読み込みしてからやり直してください');
    expect((screen.getByRole('button', { name: '取り込む' }) as HTMLButtonElement).disabled).toBe(true);
    t.flags.reloadFails = false;
    fireEvent.click(screen.getByRole('button', { name: '再読み込み' }));
    await waitFor(() => expect(screen.queryByText('再読み込みしてからやり直してください')).toBeNull());
    expect(t.onDone).toHaveBeenCalledTimes(2);
    expect((await t.personal.load()).transactions).toHaveLength(3);
    await waitFor(() => expect(screen.getByText('追加').nextSibling?.textContent).toBe('0件'));
  });

  it('after a successful write whose reload fails, import is blocked until a reload succeeds', async () => {
    const t = await setup({ reloadFails: true });
    t.pick('a.csv', CARD_CSV);
    await screen.findByText('追加');
    fireEvent.click(screen.getByRole('button', { name: '取り込む' }));
    await screen.findByText('再読み込みしてからやり直してください');
    expect((await t.personal.load()).transactions).toHaveLength(3);
    t.flags.reloadFails = false;
    fireEvent.click(screen.getByRole('button', { name: '再読み込み' }));
    await waitFor(() => expect(screen.queryByText('再読み込みしてからやり直してください')).toBeNull());
  });

  it('saves the cutover date before the rows, so a failed row write keeps it', async () => {
    const t = await setup();
    const orig = t.personal.addTransactions.bind(t.personal);
    let failed = false;
    t.personal.addTransactions = async (rows) => {
      if (!failed) { failed = true; throw new Error('boom'); }
      return orig(rows);
    };
    t.pick('a.csv', CARD_CSV);
    await screen.findByText('追加');
    fireEvent.click(screen.getByRole('button', { name: '取り込む' }));
    await screen.findByRole('alert');
    const p = await t.personal.load();
    expect(p.transactions).toHaveLength(0);
    expect(p.accounts[0].cutoverDate).toBe('2026-12-01');
  });

  it('a retry whose rows are all duplicates can still save a pending cutover date', async () => {
    const t = await setup();
    t.pick('a.csv', CARD_CSV);
    await screen.findByText('追加');
    fireEvent.click(screen.getByRole('button', { name: '取り込む' }));
    await waitFor(() => expect(t.onDone).toHaveBeenCalledTimes(1));
    // Simulate a lost cutover: rows are there, the account has none.
    await t.personal.saveAccounts([account]);
    await t.reload();
    t.pick('a.csv', CARD_CSV);
    await waitFor(() => expect(screen.getByText('重複').nextSibling?.textContent).toBe('3件'));
    expect(screen.getByText('追加').nextSibling?.textContent).toBe('0件');
    const btn = screen.getByRole('button', { name: '取り込む' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    fireEvent.click(btn);
    await waitFor(() => expect(t.onDone).toHaveBeenCalledTimes(2));
    expect((await t.personal.load()).accounts[0].cutoverDate).toBe('2026-12-01');
    expect((await t.personal.load()).transactions).toHaveLength(3);
  });

  it('writes one balance per account: the latest date, last row of that date', async () => {
    const t = await setup({ accounts: [bankAccount] });
    t.pick('bank.csv', BANK_CSV);
    await screen.findByText('追加');
    fireEvent.click(screen.getByRole('button', { name: '取り込む' }));
    await waitFor(() => expect(t.onDone).toHaveBeenCalled());
    expect((await t.personal.load()).balances).toEqual([{ accountId: 'a_bank', date: '2026-12-03', balance: 9400 }]);
  });
});

describe('Rakuten Securities balance import', () => {
  const FILE = 'assetbalance(all)_20261210_110245.csv';
  const secAccount: Account = {
    id: 'a_sec', name: '楽天証券', type: 'securities', ownerId: 'm_1', definitionId: 'rakuten_sec',
    primaryHolderId: 'm_1', cutoverDate: '', mfAliases: [],
  };

  it('shows the total and parts, then records one balance and no transactions', async () => {
    const t = await setup({ accounts: [secAccount] });
    t.pick(FILE, SEC_CSV);
    await screen.findByText('形式: 楽天証券（資産残高）');
    expect(screen.getByText('残高の合計').nextSibling?.textContent).toContain('1,234,567');
    expect(screen.getByText('米国株式')).toBeTruthy();
    expect((screen.getByLabelText('日付') as HTMLInputElement).value).toBe('2026-12-10');
    fireEvent.click(screen.getByRole('button', { name: '取り込む' }));
    await waitFor(() => expect(t.onDone).toHaveBeenCalled());
    const p = await t.personal.load();
    expect(p.balances).toEqual([{ accountId: 'a_sec', date: '2026-12-10', balance: 1_234_567 }]);
    expect(p.transactions).toHaveLength(0);
    expect(p.imports).toEqual([expect.objectContaining({ fileName: FILE, added: 0, duplicates: 0 })]);
  });

  it('skips the balance write when the same value is already recorded', async () => {
    const t = await setup({ accounts: [secAccount] });
    await t.personal.addBalances([{ accountId: 'a_sec', date: '2026-12-10', balance: 1_234_567 }]);
    await t.reload();
    t.pick(FILE, SEC_CSV);
    await screen.findByText('形式: 楽天証券（資産残高）');
    fireEvent.click(screen.getByRole('button', { name: '取り込む' }));
    await screen.findByText(/そのままにしました/);
    expect((await t.personal.load()).balances).toHaveLength(1);
  });

  it('creates a new securities account when none exists, once even after a failed retry', async () => {
    const t = await setup({ accounts: [] });
    const orig = t.personal.addBalances.bind(t.personal);
    let fail = true;
    t.personal.addBalances = async (b) => { if (fail) { fail = false; throw new Error('boom'); } return orig(b); };
    t.pick(FILE, SEC_CSV);
    await screen.findByText('形式: 楽天証券（資産残高）');
    expect((screen.getByLabelText('口座名') as HTMLInputElement).value).toBe('楽天証券');
    fireEvent.click(screen.getByRole('button', { name: '取り込む' }));
    await screen.findByText(/取り込みに失敗しました/);
    await waitFor(() => expect((screen.getByRole('button', { name: '取り込む' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: '取り込む' }));
    await waitFor(() => expect(t.onDone.mock.calls.length).toBeGreaterThan(1));
    await waitFor(async () => expect((await t.personal.load()).balances).toHaveLength(1));
    const p = await t.personal.load();
    expect(p.accounts).toHaveLength(1);
    expect(p.accounts[0]).toMatchObject({ type: 'securities', definitionId: 'rakuten_sec', primaryHolderId: 'm_1' });
  });

  it('makes the user choose when only other securities accounts exist', async () => {
    const other = { ...secAccount, id: 'a_o', name: '別の証券', definitionId: '' };
    const t = await setup({ accounts: [other] });
    t.pick(FILE, SEC_CSV);
    await screen.findByText('形式: 楽天証券（資産残高）');
    expect((screen.getByRole('button', { name: '取り込む' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('口座'), { target: { value: 'a_o' } });
    expect((screen.getByRole('button', { name: '取り込む' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('blocks an empty or future date and an unreadable file', async () => {
    const t = await setup({ accounts: [secAccount] });
    t.pick(FILE, SEC_CSV);
    const date = (await screen.findByLabelText('日付')) as HTMLInputElement;
    fireEvent.input(date, { target: { value: '2026-12-14' } });
    expect((screen.getByRole('button', { name: '取り込む' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.input(date, { target: { value: '' } });
    expect((screen.getByRole('button', { name: '取り込む' }) as HTMLButtonElement).disabled).toBe(true);
    t.pick('x_20261210_110245.csv', SEC_CSV.replace('"1,200,000"', '"未取得"'));
    await screen.findByText(/評価額合計」の金額を読めませんでした/);
    expect(screen.queryByLabelText('日付')).toBeNull();
  });

  it('このファイルをやめる leaves the queue moving', async () => {
    const t = await setup({ accounts: [secAccount] });
    t.pick(FILE, SEC_CSV);
    await screen.findByText('形式: 楽天証券（資産残高）');
    fireEvent.click(screen.getByRole('button', { name: 'このファイルをやめる' }));
    await waitFor(() => expect(screen.queryByText('形式: 楽天証券（資産残高）')).toBeNull());
    expect((await t.personal.load()).balances).toHaveLength(0);
  });
});
