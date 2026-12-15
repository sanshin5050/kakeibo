import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectiveBudgets } from '../../src/domain/budget';
import { Settings } from '../../src/ui/screens/Settings';
import { MemoryTableStore } from '../../src/store/memoryStore';
import { ensureSchema } from '../../src/store/ensureSchema';
import { HOUSEHOLD_SHEETS, PERSONAL_SHEETS } from '../../src/store/schema';
import { HouseholdRepo, PersonalRepo, type HouseholdData, type PersonalData } from '../../src/store/repo';
import { inviteText } from '../../src/ui/invite';
import type { Account, Budget, ImportDefinition, Member, Rule } from '../../src/domain/types';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const me: Member = { id: 'm_1', name: '太郎', email: 'a@example.com', groupId: 'g_1', joinedAt: '' };
const other: Member = { id: 'm_2', name: '花子', email: 'b@example.com', groupId: 'g_2', joinedAt: '' };
const acct: Account = {
  id: 'a_1', name: '楽天カード', type: 'card', ownerId: 'm_1', definitionId: 'custom_x',
  primaryHolderId: 'm_1', cutoverDate: '', mfAliases: [],
};
const customDef: ImportDefinition = {
  id: 'custom_x', name: '独自', accountType: 'card', builtin: false, detect: { headerIncludes: ['a'] },
  columns: { date: 'd', merchant: 'm', amount: 'a' }, amountSign: 'expense-positive', kindRules: [],
};
const rule = (priority: number, keyword: string): Rule => ({
  priority, match: 'contains', keyword, accountId: '', major: '食費', minor: '', kind: '', excludeFromHousehold: false,
});

const URL_ = 'https://example.test/kakeibo/?join=HID1234567890&openExternalBrowser=1';

async function setup(opts: {
  meAs?: Member; budgets?: Budget[]; rules?: Rule[]; members?: Member[]; share?: (e: string) => Promise<void>; accounts?: Account[];
  revoke?: (e: string) => Promise<boolean>; householdName?: string;
} = {}) {
  const pStore = new MemoryTableStore();
  const hStore = new MemoryTableStore();
  await ensureSchema(pStore, PERSONAL_SHEETS);
  await ensureSchema(hStore, HOUSEHOLD_SHEETS);
  const personal = new PersonalRepo(pStore);
  const household = new HouseholdRepo(hStore);
  await household.saveMembers(opts.members ?? [me, other]);
  await household.saveGroups([{ id: 'g_1', name: '夫' }, { id: 'g_2', name: '妻' }]);
  await household.saveCategories([
    { major: '食費', minors: ['外食'], groupId: 'g_1' },
    { major: '未分類', minors: [], groupId: '' },
  ]);
  await household.saveBudgets(opts.budgets ?? []);
  await household.saveRules(opts.rules ?? []);
  await household.saveSettings({ defaultGroupId: 'g_1', ownerMemberId: 'm_1', householdName: opts.householdName ?? '' });
  await personal.saveAccounts(opts.accounts ?? [acct]);
  await personal.saveDefinitions([customDef]);
  const init = { p: await personal.load(), h: await household.load() };
  const share = vi.fn(opts.share ?? (async () => {}));
  let membersAtRevoke = -1;
  const revoke = vi.fn(async (e: string) => {
    membersAtRevoke = (await household.load()).members.length;
    return (opts.revoke ?? (async () => true))(e);
  });
  const m = opts.meAs ?? me;
  function Harness() {
    const [d, setD] = useState<{ p: PersonalData; h: HouseholdData }>(init);
    return (
      <Settings
        me={m} personal={d.p} household={d.h} repos={{ personal, household }} share={share} revoke={revoke} inviteUrl={URL_}
        now={() => '2026-12-13T00:00:00.000Z'}
        onDone={async () => { setD({ p: await personal.load(), h: await household.load() }); }}
      />
    );
  }
  render(<Harness />);
  return { personal, household, share, revoke, membersAtRevoke: () => membersAtRevoke };
}

const sec = (name: string) => screen.getByRole('heading', { name }).closest('section') as HTMLElement;
const input = (el: HTMLElement | Document, label: string, value: string) =>
  fireEvent.input(within(el as HTMLElement).getByLabelText(label), { target: { value } });

async function addMember(email: string, name = '次郎') {
  const s = sec('メンバー');
  input(s, '表示名', name);
  input(s, 'メールアドレス', email);
  fireEvent.click(within(s).getByRole('button', { name: '追加' }));
}

describe('Settings', () => {
  it('adding member shares household file', async () => {
    const { household, share } = await setup();
    await addMember('new@example.com');
    await waitFor(async () => expect((await household.load()).members).toHaveLength(3));
    expect(share).toHaveBeenCalledWith('new@example.com');
    const added = (await household.load()).members[2];
    expect(added).toMatchObject({ name: '次郎', email: 'new@example.com', groupId: 'g_1', joinedAt: '' });
    expect(added.id).toMatch(/^m_[0-9a-z]{8}$/);
  });

  it('share failure adds no member', async () => {
    const { household } = await setup({ share: async () => { throw new Error('共有に失敗'); } });
    await addMember('new@example.com');
    await screen.findByText('共有に失敗');
    expect((await household.load()).members).toHaveLength(2);
  });

  it('rejects a duplicate email', async () => {
    const { household, share } = await setup();
    await addMember('B@Example.com');
    await screen.findByRole('alert');
    expect(share).not.toHaveBeenCalled();
    expect((await household.load()).members).toHaveLength(2);
  });

  it('remove is disabled for me and for the last member', async () => {
    await setup();
    const s = sec('メンバー');
    const rows = within(s).getAllByRole('listitem');
    expect((within(rows[0]).getByRole('button', { name: '外す' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(rows[1]).getByRole('button', { name: '外す' }) as HTMLButtonElement).disabled).toBe(false);
    cleanup();
    await setup({ members: [me] });
    const only = within(sec('メンバー')).getAllByRole('listitem');
    expect((within(only[0]).getByRole('button', { name: '外す' }) as HTMLButtonElement).disabled).toBe(true);
  });

  async function removeOther() {
    const s = sec('メンバー');
    fireEvent.click(within(within(s).getAllByRole('listitem')[1]).getByRole('button', { name: '外す' }));
    fireEvent.click(within(s).getByRole('button', { name: '本当に外す' }));
  }
  const REVOKE_MSG = 'メンバーから外しましたが、ファイルの共有を解除できませんでした。Google ドライブで、このファイルの共有から b@example.com を外してください';

  it('removes a member after confirmation, then revokes access', async () => {
    const { household, revoke, membersAtRevoke } = await setup();
    await removeOther();
    await waitFor(async () => expect((await household.load()).members.map((m) => m.id)).toEqual(['m_1']));
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('b@example.com'));
    await waitFor(() => expect(membersAtRevoke()).toBe(1));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('revoke failure keeps the member removed and shows the alert', async () => {
    const { household } = await setup({ revoke: async () => { throw new Error('boom'); } });
    await removeOther();
    await screen.findByText(REVOKE_MSG);
    expect((await household.load()).members.map((m) => m.id)).toEqual(['m_1']);
  });

  it('revoke resolving false tells the rep to check the Drive sharing', async () => {
    const { revoke } = await setup({ revoke: async () => false });
    await removeOther();
    await waitFor(() => expect(revoke).toHaveBeenCalled());
    await screen.findByText('メンバーから外しました。ファイルの共有が見つからなかったので、Google ドライブで共有に b@example.com の人が残っていないか確認してください');
  });

  it('removing a member also deletes their shared rows, and only theirs', async () => {
    const { household } = await setup();
    await household.addSharedAccounts([{ id: 'x', name: 'X', type: 'bank', ownerId: 'm_2' }, { id: 'y', name: 'Y', type: 'bank', ownerId: 'm_1' }]);
    await household.addSharedBalances([
      { id: 'x|2026-12-01', accountId: 'x', date: '2026-12-01', balance: 5, ownerId: 'm_2' },
      { id: 'y|2026-12-01', accountId: 'y', date: '2026-12-01', balance: 6, ownerId: 'm_1' },
    ]);
    await removeOther();
    await waitFor(async () => expect((await household.load()).sharedAccounts.map((a) => a.id)).toEqual(['y']));
    expect((await household.load()).sharedBalances.map((b) => b.id)).toEqual(['y|2026-12-01']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('if the shared rows cannot be deleted the removal still completes and says so', async () => {
    const { household } = await setup();
    household.deleteSharedBalances = async () => { throw new Error('boom'); };
    await removeOther();
    await screen.findByText(/共有していた残高を家計ファイルから消せませんでした/);
    expect((await household.load()).members.map((m) => m.id)).toEqual(['m_1']);
  });

  it('asset sharing: every own account, off by default, naming the other members', async () => {
    const { personal } = await setup({ accounts: [acct, { ...acct, id: 'a_2', name: '銀行', type: 'bank', ownerId: 'm_2' }] });
    const s = sec('資産の共有');
    expect(within(s).getByText(/この家計の全員（花子）に見えます/)).toBeTruthy();
    expect(within(s).getByText(/変更履歴/)).toBeTruthy();
    const boxes = within(s).getAllByRole('checkbox') as HTMLInputElement[];
    expect(boxes).toHaveLength(1);
    expect(boxes[0].checked).toBe(false);
    expect((await personal.load()).settings.sharedAccountIds).toBeUndefined();
  });

  it('toggling saves the choice, and turning it off removes it', async () => {
    const { personal } = await setup();
    const box = () => within(sec('資産の共有')).getByRole('checkbox', { name: /楽天カード/ }) as HTMLInputElement;
    fireEvent.click(box());
    await waitFor(async () => expect((await personal.load()).settings.sharedAccountIds).toBe('["a_1"]'));
    await waitFor(() => expect(box().checked).toBe(true));
    fireEvent.click(box());
    await waitFor(async () => expect((await personal.load()).settings.sharedAccountIds).toBe('[]'));
  });

  const invited: Member = { ...other, joinedAt: '' };
  const joined: Member = { ...other, joinedAt: '2026-12-01T00:00:00.000Z' };
  const row = () => within(sec('メンバー')).getAllByRole('listitem')[1];

  it('shows join status to rep and non-rep', async () => {
    await setup({ members: [me, joined] });
    expect(within(row()).getByText('参加済み')).toBeTruthy();
    cleanup();
    await setup({ members: [me, invited], meAs: { ...me, id: 'm_2' } });
    expect(within(row()).getByText('招待中')).toBeTruthy();
  });

  it('rep: invite buttons only for invited members; no 送る without navigator.share', async () => {
    await setup({ members: [me, joined] });
    expect(within(row()).queryByRole('button', { name: '招待文をコピー' })).toBeNull();
    cleanup();
    await setup({ members: [me, invited] });
    expect(within(row()).getByRole('button', { name: '招待文をコピー' })).toBeTruthy();
    expect(within(row()).getByRole('button', { name: '共有し直す' })).toBeTruthy();
    expect(within(row()).queryByRole('button', { name: '送る' })).toBeNull();
  });

  it('non-rep sees no invite buttons', async () => {
    await setup({ members: [me, invited], meAs: { ...me, id: 'm_2' } });
    expect(within(row()).queryByRole('button', { name: '招待文をコピー' })).toBeNull();
    expect(within(row()).queryByRole('button', { name: '共有し直す' })).toBeNull();
  });

  it('copies the invite text', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    await setup({ members: [me, invited], householdName: '田中家' });
    fireEvent.click(within(row()).getByRole('button', { name: '招待文をコピー' }));
    await screen.findByText('コピーしました');
    expect(writeText).toHaveBeenCalledWith(inviteText('田中家', 'b@example.com', URL_));
  });

  it('sends the invite text via navigator.share', async () => {
    const share = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, share });
    await setup({ members: [me, invited], householdName: '田中家' });
    fireEvent.click(within(row()).getByRole('button', { name: '送る' }));
    await waitFor(() => expect(share).toHaveBeenCalledWith({ text: inviteText('田中家', 'b@example.com', URL_) }));
  });

  it('shows an alert when navigator.share fails, but not on AbortError', async () => {
    const share = vi.fn(async () => { throw new DOMException('x', 'NotAllowedError'); });
    vi.stubGlobal('navigator', { ...navigator, share });
    await setup({ members: [me, invited] });
    fireEvent.click(within(row()).getByRole('button', { name: '送る' }));
    await screen.findByText('送れませんでした。招待文をコピーして送ってください');
    cleanup();
    const abort = vi.fn(async () => { throw new DOMException('x', 'AbortError'); });
    vi.stubGlobal('navigator', { ...navigator, share: abort });
    await setup({ members: [me, invited] });
    fireEvent.click(within(row()).getByRole('button', { name: '送る' }));
    await waitFor(() => expect(abort).toHaveBeenCalled());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('re-shares with the member email', async () => {
    const { share } = await setup({ members: [me, invited] });
    fireEvent.click(within(row()).getByRole('button', { name: '共有し直す' }));
    await screen.findByText('共有し直しました');
    expect(share).toHaveBeenCalledWith('b@example.com');
  });

  it('rep sees the test-user note on the add form; non-rep does not', async () => {
    await setup();
    expect(screen.getByText('追加した人の Google アカウントを、Google Cloud のテストユーザーにも登録してください。登録していないとログインできません。')).toBeTruthy();
    cleanup();
    await setup({ meAs: other });
    expect(screen.queryByText(/テストユーザー/)).toBeNull();
  });

  it('non-rep sees no add form', async () => {
    await setup({ meAs: other });
    const s = sec('メンバー');
    expect(within(s).queryByLabelText('メールアドレス')).toBeNull();
    expect(within(s).getByText('メンバーの変更は家計の代表だけができます')).toBeTruthy();
  });

  it('saves a category budget row with the owner group, and shows the carried value as placeholder', async () => {
    const { household } = await setup({
      budgets: [{ month: '2026-11', groupId: 'g_1', amount: 30000, major: '食費' }],
    });
    const s = sec('予算');
    expect((within(s).getByLabelText('食費の予算') as HTMLInputElement).placeholder).toBe('¥30,000（前月から）');
    input(s, '食費の予算', '45000');
    fireEvent.click(within(s).getByRole('button', { name: '保存' }));
    await waitFor(async () => expect((await household.load()).budgets).toContainEqual(
      { month: '2026-12', groupId: 'g_1', amount: 45000, major: '食費' }));
    expect((await household.load()).budgets).toContainEqual({ month: '2026-11', groupId: 'g_1', amount: 30000, major: '食費' });
  });

  it('stops a category budget by saving 0', async () => {
    const { household } = await setup({ budgets: [{ month: '2026-11', groupId: 'g_1', amount: 30000, major: '食費' }] });
    const s = sec('予算');
    input(s, '食費の予算', '0');
    fireEvent.click(within(s).getByRole('button', { name: '保存' }));
    await waitFor(async () => expect((await household.load()).budgets).toContainEqual(
      { month: '2026-12', groupId: 'g_1', amount: 0, major: '食費' }));
  });

  it('saves a moved category under its current owner group', async () => {
    const { household } = await setup({ budgets: [{ month: '2026-11', groupId: 'g_2', amount: 30000, major: '食費' }] });
    const s = sec('予算');
    input(s, '食費の予算', '40000');
    fireEvent.click(within(s).getByRole('button', { name: '保存' }));
    await waitFor(async () => expect((await household.load()).budgets).toContainEqual(
      { month: '2026-12', groupId: 'g_1', amount: 40000, major: '食費' }));
  });

  it('shows the sum of duplicate rows for a month and saves one row', async () => {
    const { household } = await setup({ budgets: [
      { month: '2026-12', groupId: 'g_1', amount: 8000, major: '' }, { month: '2026-12', groupId: 'g_1', amount: 2000, major: '' },
    ] });
    const s = sec('予算');
    expect((within(s).getByLabelText('夫の予算') as HTMLInputElement).value).toBe('10000');
    fireEvent.click(within(s).getByRole('button', { name: '保存' }));
    await waitFor(async () => expect((await household.load()).budgets).toEqual(
      [{ month: '2026-12', groupId: 'g_1', amount: 10000, major: '' }]));
  });

  it('lists budgets of removed categories so they can be stopped', async () => {
    const { household } = await setup({ budgets: [{ month: '2026-11', groupId: 'g_1', amount: 7000, major: '趣味' }] });
    const s = sec('予算');
    expect(within(s).getByText('削除された費目')).toBeTruthy();
    input(s, '趣味の予算', '0');
    fireEvent.click(within(s).getByRole('button', { name: '保存' }));
    await waitFor(async () => expect((await household.load()).budgets).toContainEqual(
      { month: '2026-12', groupId: 'g_1', amount: 0, major: '趣味' }));
    // The 0 row stays listed so a later save of the month keeps the stop.
    expect(within(sec('予算')).getByText('削除された費目')).toBeTruthy();
  });

  it('keeps the 0 row of a removed category when the month is saved again', async () => {
    const { household } = await setup({ budgets: [{ month: '2026-11', groupId: 'g_1', amount: 7000, major: '趣味' }] });
    const s = sec('予算');
    input(s, '趣味の予算', '0');
    fireEvent.click(within(s).getByRole('button', { name: '保存' }));
    await waitFor(async () => expect((await household.load()).budgets).toContainEqual(
      { month: '2026-12', groupId: 'g_1', amount: 0, major: '趣味' }));
    input(sec('予算'), '食費の予算', '5000');
    fireEvent.click(within(sec('予算')).getByRole('button', { name: '保存' }));
    await waitFor(async () => expect((await household.load()).budgets).toContainEqual(
      { month: '2026-12', groupId: 'g_1', amount: 5000, major: '食費' }));
    const b = (await household.load()).budgets;
    expect(b).toContainEqual({ month: '2026-12', groupId: 'g_1', amount: 0, major: '趣味' });
    expect(effectiveBudgets(b, '2026-12').majors.has('趣味')).toBe(false);
  });

  it('shows the category total against the group budget and warns when over', async () => {
    await setup({ budgets: [{ month: '2026-12', groupId: 'g_1', amount: 10000, major: '' }] });
    const s = sec('予算');
    expect(within(s).getByText('費目の予算の合計 ¥0 / 担当の予算 ¥10,000')).toBeTruthy();
    input(s, '食費の予算', '12000');
    expect(within(s).getByText('費目の予算の合計 ¥12,000 / 担当の予算 ¥10,000')).toBeTruthy();
    expect(within(s).getByText('費目の予算の合計が担当の予算を超えています')).toBeTruthy();
  });

  it('rejects a non-integer category budget', async () => {
    const { household } = await setup();
    const s = sec('予算');
    input(s, '食費の予算', '12.5');
    fireEvent.click(within(s).getByRole('button', { name: '保存' }));
    await screen.findByText('食費の予算は0以上の整数で入力してください');
    expect((await household.load()).budgets).toEqual([]);
  });

  it('saving a budget keeps other months and per-major rows', async () => {
    const other11: Budget = { month: '2026-11', groupId: 'g_1', amount: 1, major: '' };
    const perMajor: Budget = { month: '2026-12', groupId: 'g_1', amount: 5, major: '食費' };
    const { household } = await setup({ budgets: [other11, perMajor, { month: '2026-12', groupId: 'g_1', amount: 9, major: '' }] });
    const s = sec('予算');
    input(s, '夫の予算', '40000');
    fireEvent.click(within(s).getByRole('button', { name: '保存' }));
    await waitFor(async () => expect((await household.load()).budgets).toContainEqual(
      { month: '2026-12', groupId: 'g_1', amount: 40000, major: '' }));
    const b = (await household.load()).budgets;
    expect(b).toContainEqual(other11);
    expect(b).toContainEqual(perMajor);
    expect(b).toHaveLength(3);
  });

  it('rule priority reorder persists', async () => {
    const { household } = await setup({ rules: [rule(10, 'セブン'), rule(20, 'ローソン')] });
    const s = sec('分類ルール');
    fireEvent.click(within(within(s).getAllByRole('listitem')[1]).getByRole('button', { name: '上へ' }));
    await waitFor(async () => {
      const r = await household.load();
      expect(r.rules.find((x) => x.keyword === 'ローソン')?.priority).toBe(10);
    });
    expect((await household.load()).rules.find((x) => x.keyword === 'セブン')?.priority).toBe(20);
  });

  it('renumbers first when priorities are equal', async () => {
    const { household } = await setup({ rules: [rule(10, 'セブン'), rule(10, 'ローソン')] });
    fireEvent.click(within(within(sec('分類ルール')).getAllByRole('listitem')[1]).getByRole('button', { name: '上へ' }));
    await waitFor(async () => {
      const r = (await household.load()).rules;
      expect(r.map((x) => [x.keyword, x.priority]).sort()).toEqual([['セブン', 20], ['ローソン', 10]].sort());
    });
  });

  it('adds a rule at the bottom', async () => {
    const { household } = await setup({ rules: [rule(10, 'セブン')] });
    const s = sec('分類ルール');
    input(s, 'キーワード', 'スタバ');
    fireEvent.click(within(s).getByRole('button', { name: '追加' }));
    await waitFor(async () => expect((await household.load()).rules).toHaveLength(2));
    expect((await household.load()).rules.find((r) => r.keyword === 'スタバ')?.priority).toBe(20);
  });

  it('blocks deleting a definition that is in use', async () => {
    const { personal } = await setup();
    const s = sec('独自の取込定義');
    fireEvent.click(within(s).getByRole('button', { name: '削除' }));
    await screen.findByText('この取込定義を使っている口座があります');
    expect((await personal.load()).definitions).toHaveLength(1);
  });

  it('deletes an unused definition', async () => {
    const { personal } = await setup({ accounts: [{ ...acct, definitionId: '' }] });
    fireEvent.click(within(sec('独自の取込定義')).getByRole('button', { name: '削除' }));
    await waitFor(async () => expect((await personal.load()).definitions).toHaveLength(0));
  });

  it('saves a new account', async () => {
    const { personal } = await setup();
    const s = sec('口座');
    input(s, '名前', '三菱UFJ');
    fireEvent.click(within(s).getByRole('button', { name: '追加' }));
    await waitFor(async () => expect((await personal.load()).accounts).toHaveLength(2));
    const a = (await personal.load()).accounts[1];
    expect(a).toMatchObject({ name: '三菱UFJ', ownerId: 'm_1', primaryHolderId: 'm_1', definitionId: '', mfAliases: [] });
    expect(a.id).toMatch(/^a_[0-9a-z]{8}$/);
  });

  it('keeps the securities balance format when editing such an account', async () => {
    const { personal } = await setup({ accounts: [{ ...acct, type: 'securities', definitionId: 'rakuten_sec' }] });
    const s = sec('口座');
    fireEvent.click(within(s).getByRole('button', { name: '編集' }));
    expect(within(s).getByRole('option', { name: '楽天証券（資産残高）' })).toBeTruthy();
    fireEvent.click(within(s).getByRole('button', { name: '保存' }));
    await waitFor(async () => expect((await personal.load()).accounts[0].definitionId).toBe('rakuten_sec'));
  });

  it('primary holder is only for cards and resets to the owner otherwise', async () => {
    const { personal } = await setup({ accounts: [{ ...acct, type: 'bank', definitionId: '', primaryHolderId: 'm_2' }] });
    const s = sec('口座');
    fireEvent.click(within(s).getByRole('button', { name: '編集' }));
    expect(within(s).queryByLabelText('本会員')).toBeNull();
    fireEvent.click(within(s).getByRole('button', { name: '保存' }));
    await waitFor(async () => expect((await personal.load()).accounts[0].primaryHolderId).toBe('m_1'));
    fireEvent.click(within(s).getByRole('button', { name: '編集' }));
    fireEvent.change(within(s).getByLabelText('種類', { selector: 'select' }), { target: { value: 'card' } });
    expect(within(s).getByLabelText('本会員')).toBeTruthy();
  });

  it('keeps a group another person added meanwhile', async () => {
    const { household } = await setup();
    await household.saveGroups([...(await household.load()).groups, { id: 'g_3', name: '子' }]);
    const s = sec('担当グループ');
    input(s, '新しいグループ名', '祖父母');
    fireEvent.click(within(s).getByRole('button', { name: '追加' }));
    await waitFor(async () => expect((await household.load()).groups).toHaveLength(4));
    expect((await household.load()).groups.map((g) => g.id)).toContain('g_3');
  });

  it('keeps a rule another person added meanwhile', async () => {
    const { household } = await setup({ rules: [rule(10, 'セブン'), rule(20, 'ローソン')] });
    await household.saveRules([...(await household.load()).rules, rule(30, 'スタバ')]);
    fireEvent.click(within(within(sec('分類ルール')).getAllByRole('listitem')[1]).getByRole('button', { name: '上へ' }));
    await waitFor(async () => expect((await household.load()).rules.find((x) => x.keyword === 'ローソン')?.priority).toBe(10));
    expect((await household.load()).rules.map((x) => x.keyword).sort()).toEqual(['スタバ', 'セブン', 'ローソン']);
  });

  it('refuses to reorder a rule that changed meanwhile', async () => {
    const { household } = await setup({ rules: [rule(10, 'セブン'), rule(20, 'ローソン')] });
    await household.saveRules([rule(10, 'セブン')]);
    fireEvent.click(within(within(sec('分類ルール')).getAllByRole('listitem')[1]).getByRole('button', { name: '上へ' }));
    await screen.findByText('ほかの人が変更しました。再読み込みしてやり直してください');
    expect((await household.load()).rules).toHaveLength(1);
  });

  it('keeps budget rows another person added meanwhile', async () => {
    const { household } = await setup();
    const theirs: Budget = { month: '2026-11', groupId: 'g_2', amount: 7, major: '' };
    await household.saveBudgets([theirs]);
    const s = sec('予算');
    input(s, '夫の予算', '100');
    fireEvent.click(within(s).getByRole('button', { name: '保存' }));
    await waitFor(async () => expect((await household.load()).budgets).toHaveLength(2));
    expect((await household.load()).budgets).toContainEqual(theirs);
  });
});
