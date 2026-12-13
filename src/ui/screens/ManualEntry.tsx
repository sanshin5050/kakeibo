import { localDate } from '../../domain/time';
import { useEffect, useState } from 'preact/hooks';
import type { Account, Member, Transaction } from '../../domain/types';
import { classify } from '../../domain/classify';
import { newId } from '../../domain/ids';
import { normalizeMerchant } from '../../domain/normalize';
import type { HouseholdData, HouseholdRepo, PersonalData, PersonalRepo } from '../../store/repo';
import { toHousehold } from '../../store/sync';
import { StaleNotice } from '../components/StaleNotice';
import { CategoryPicker } from '../components/CategoryPicker';
import { randomId } from '../../domain/ids';

export interface ManualEntryProps {
  me: Member;
  personal: PersonalData;
  household: HouseholdData;
  repos: { personal: PersonalRepo; household: HouseholdRepo };
  now: () => string;
  /** Resolves false when the reload failed; undefined counts as success. */
  onDone: () => Promise<boolean | void>;
}

const CASH_AUTO = '__cash_auto__';

export function ManualEntry({ me, personal, household, repos, now, onDone }: ManualEntryProps) {
  const [date, setDate] = useState(() => localDate(now()));
  const [amount, setAmount] = useState('');
  const [merchant, setMerchant] = useState('');
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [cat, setCat] = useState({ major: '', minor: '' });
  const [payerId, setPayerId] = useState(me.id);
  const [accountId, setAccountId] = useState('');
  const [memo, setMemo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  // Set after a failed write: the props may be stale, so writing again could mint duplicate ids.
  const [stale, setStale] = useState(false);
  useEffect(() => { setStale(false); }, [personal, household]); // fresh data arrived

  const myAccounts = personal.accounts.filter((a) => a.ownerId === me.id);
  const cash = myAccounts.find((a) => a.name === '現金' && a.type === 'cash');
  const selfPayer = payerId === me.id;
  const effectiveKind = selfPayer ? kind : 'expense';
  const accountValue = accountId !== '' ? accountId : (cash?.id ?? CASH_AUTO);

  async function save() {
    setError(null);
    setSaved(false);
    if (!/^[1-9][0-9]*$/.test(amount.trim())) { setError('金額は1以上の整数で入力してください。'); return; }
    if (merchant.trim() === '') { setError('利用先を入力してください。'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setError('利用日を入力してください。'); return; }
    setBusy(true);
    try {
      const n = Number(amount.trim());
      const at = now();
      let acctId = '';
      if (selfPayer) {
        acctId = accountValue;
        if (acctId === CASH_AUTO) {
          const created: Account = {
            id: randomId('a_'), name: '現金', type: 'cash', ownerId: me.id, definitionId: '',
            primaryHolderId: me.id, cutoverDate: '', mfAliases: [],
          };
          await repos.personal.saveAccounts([...personal.accounts, created]);
          acctId = created.id;
        }
      }
      const ids = new Set([...personal.transactions.map((t) => t.id), ...household.transactions.map((t) => t.id)]);
      const id = newId(date, ids, `${me.id}-`);
      let t: Transaction = {
        id, date, month: date.slice(0, 7), amount: effectiveKind === 'expense' ? -n : n,
        accountId: acctId, payerId, merchantRaw: merchant, merchant: normalizeMerchant(merchant),
        major: cat.major, minor: cat.major === '' ? '' : cat.minor,
        kind: effectiveKind, household: effectiveKind === 'expense', status: 'confirmed',
        classifiedBy: cat.major !== '' ? 'manual' : 'unclassified',
        source: 'manual', sourceRef: '', dedupKey: `manual-${id}`, memo, updatedAt: at,
      };
      if (cat.major === '') t = classify(t, household.rules);
      if (selfPayer) {
        await repos.personal.addTransactions([t]);
        if (t.kind === 'expense' && t.household) await repos.household.addTransactions([toHousehold(t, me.id, me.id)]);
      } else {
        await repos.household.addTransactions([{ ...toHousehold(t, payerId, me.id), excluded: !(t.kind === 'expense' && t.household) }]);
      }
      setAmount('');
      setMerchant('');
      setCat({ major: '', minor: '' });
      setMemo('');
      setSaved(true);
      // The write succeeded; if the reload fails the props are stale, so block further writes.
      if ((await onDone()) === false) setStale(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStale(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h2>手入力</h2>
      {error !== null && <p role="alert">{error}</p>}
      {saved && <p role="status">登録しました</p>}
      {stale && <StaleNotice onReload={onDone} />}
      <label>利用日 <input type="date" value={date} disabled={busy}
        onInput={(e) => setDate((e.target as HTMLInputElement).value)} /></label>
      <label>金額 <input type="text" inputMode="numeric" value={amount} disabled={busy}
        onInput={(e) => setAmount((e.target as HTMLInputElement).value)} /></label>
      <label>利用先 <input type="text" value={merchant} disabled={busy}
        onInput={(e) => setMerchant((e.target as HTMLInputElement).value)} /></label>
      <label>種別 <select value={effectiveKind} disabled={busy}
        onChange={(e) => setKind((e.target as HTMLSelectElement).value as 'expense' | 'income')}>
        <option value="expense">支出</option>
        <option value="income" disabled={!selfPayer}>収入</option>
      </select></label>
      <div>費目 <CategoryPicker categories={household.categories} value={cat} disabled={busy} immediate onChange={setCat} /></div>
      <label>支払者 <select value={payerId} disabled={busy}
        onChange={(e) => setPayerId((e.target as HTMLSelectElement).value)}>
        {household.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select></label>
      {selfPayer && (
        <label>口座 <select value={accountValue} disabled={busy}
          onChange={(e) => setAccountId((e.target as HTMLSelectElement).value)}>
          {cash === undefined && <option value={CASH_AUTO}>現金（自動作成）</option>}
          {myAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select></label>
      )}
      <label>メモ <input type="text" value={memo} disabled={busy}
        onInput={(e) => setMemo((e.target as HTMLInputElement).value)} /></label>
      <button type="button" class="primary" disabled={busy || stale} onClick={() => void save()}>登録</button>
    </section>
  );
}
