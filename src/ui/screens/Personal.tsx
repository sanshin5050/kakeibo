import { localDate } from '../../domain/time';
import { useMemo, useState } from 'preact/hooks';
import type { HouseholdTransaction, Kind, Member, Transaction } from '../../domain/types';
import { monthlyTrend, summarizePersonalMonth } from '../../domain/summary';
import type { HouseholdData, HouseholdRepo, PersonalData, PersonalRepo } from '../../store/repo';
import { toHousehold } from '../../store/sync';
import { CategoryPicker } from '../components/CategoryPicker';
import { TrendChart } from '../components/TrendChart';
import { CategoryMeter } from '../components/CategoryMeter';
import { Assets } from './Assets';
import { MonthBar } from '../components/MonthBar';
import { TxList, yen } from '../components/TxList';

export interface PersonalProps {
  me: Member;
  personal: PersonalData;
  household: HouseholdData;
  repos: { personal: PersonalRepo; household: HouseholdRepo };
  now: () => string;
  /** Lets the empty 資産管理 view send the user to the 取り込み tab. */
  onImport?: () => void;
  /** Resolves false when the reload failed; undefined counts as success. */
  onDone: () => Promise<boolean | void>;
}

const KIND_LABEL: Record<Kind, string> = { expense: '支出', income: '収入', transfer: '振替' };
const TREND_GROUPS = [{ id: 'income', name: '収入' }, { id: 'expense', name: '支出' }];

export function Personal({ me, personal, household, repos, now, onDone, onImport }: PersonalProps) {
  const [view, setView] = useState<'支出管理' | '資産管理'>('支出管理');
  const [month, setMonth] = useState(() => localDate(now()).slice(0, 7));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { transactions, accounts, balances } = personal;

  const summary = useMemo(() => summarizePersonalMonth(month, transactions), [month, transactions]);
  const trend = useMemo(() => {
    const rows = transactions
      .filter((t) => t.kind === 'income' || t.kind === 'expense')
      .map((t) => ({ month: t.month, kind: t.kind, amount: t.kind === 'expense' ? -t.amount : t.amount }));
    return monthlyTrend(rows, month, 12, (t) => t.kind);
  }, [month, transactions]);

  const byMajor = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of transactions) if (t.month === month && t.kind === 'expense') m.set(t.major, (m.get(t.major) ?? 0) - t.amount);
    return [...m].filter(([, v]) => v > 0).map(([major, spent]) => ({ major, spent })).sort((a, b) => b.spent - a.spent);
  }, [month, transactions]);

  const latest = (accountId: string) => {
    let best: { date: string; balance: number } | undefined;
    for (const b of balances) if (b.accountId === accountId && (!best || b.date >= best.date)) best = b;
    return best;
  };

  const items = transactions
    .filter((t) => t.month === month)
    .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.id < b.id ? 1 : a.id > b.id ? -1 : 0));

  async function mutate(
    t: Transaction, build: (at: string, h: HouseholdTransaction | undefined) => {
      p: Partial<Transaction>; h?: Partial<HouseholdTransaction>; addHousehold?: boolean; removeHousehold?: boolean;
    },
  ) {
    setError(null);
    setBusy(true);
    try {
      const at = now();
      const h = household.transactions.find((x) => x.id === t.id);
      const r = build(at, h);
      const next = { ...t, ...r.p, updatedAt: at };
      await repos.personal.updateTransactions([next]);
      if (h && r.removeHousehold) {
        if (h.ownerId === me.id) await repos.household.deleteTransactions([h.id]); // owner-only
      } else if (h && r.h) await repos.household.updateTransactions([{ ...h, ...r.h, updatedAt: at }]);
      else if (!h && r.addHousehold) await repos.household.addTransactions([toHousehold(next, me.id, me.id)]);
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const changeKind = (t: Transaction, kind: Kind) => mutate(t, () => (
    kind === 'expense' ? { p: { kind } } : { p: { kind, household: false }, removeHousehold: true }
  ));
  const changeCategory = (t: Transaction, v: { major: string; minor: string }) => mutate(t, () => ({
    p: { ...v, classifiedBy: 'manual' }, h: { ...v, classifiedBy: 'manual' },
  }));
  const restore = (t: Transaction) => mutate(t, () => ({ p: { household: true }, h: { excluded: false }, addHousehold: true }));

  const actions = (t: Transaction) => (
    <div class="edit">
      <div class="field">
        <span class="field-label" aria-hidden="true">種別</span>
      <select aria-label="種別" value={t.kind} disabled={busy}
        onChange={(e) => void changeKind(t, (e.target as HTMLSelectElement).value as Kind)}>
        {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
      </select>
      </div>
      <div class="field">
        <span class="field-label" aria-hidden="true">費目</span>
        <CategoryPicker categories={household.categories} disabled={busy} value={{ major: t.major, minor: t.minor }}
          onChange={(v) => void changeCategory(t, v)} />
      </div>
      {t.kind === 'expense' && !t.household && (
        <button type="button" disabled={busy} onClick={() => void restore(t)}>家計に戻す</button>
      )}
    </div>
  );

  const balance = summary.income - summary.spent;
  const seg = (
    <div class="seg" role="group" aria-label="表示の切り替え">
      {(['支出管理', '資産管理'] as const).map((v) => (
        <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{v}</button>
      ))}
    </div>
  );
  if (view === '資産管理') {
    return <>{seg}<Assets me={me} personal={personal} now={now} onImport={onImport} /></>;
  }
  return (
    <>
      {seg}
      <MonthBar month={month} onChange={setMonth} />
      {error !== null && <p role="alert">{error}</p>}
      <section class="two-col">
      <div class="col-main">
        <div class="card">
          <div class="stats">
            <div class="stat"><span class="muted"><i class="mark good" aria-hidden="true" />収入</span><span class="num">+{yen(summary.income)}</span></div>
            <div class="stat"><span class="muted"><i class="mark" aria-hidden="true" />支出</span><span class="num">{yen(summary.spent)}</span></div>
            <div class="stat"><span class="muted"><i class="mark none" aria-hidden="true" />収支</span><span class="num">{balance < 0 ? `−${yen(-balance)}` : `+${yen(balance)}`}</span></div>
          </div>
          <p class="meter-sub">
            <span>家計分 <span class="num">{yen(summary.householdSpent)}</span></span>
            {' ・ '}
            <span>個人分 <span class="num">{yen(summary.personalSpent)}</span></span>
          </p>
        </div>
        <div class="card">
          <h2>口座</h2>
          <ul class="acct-list">
            {accounts.filter((a) => a.ownerId === me.id).map((a) => {
              const b = latest(a.id);
              return (
                <li key={a.id} class="acct">
                  <span class="acct-name">{a.name}</span>
                  <span class="num">{b ? yen(b.balance) : '残高なし'}</span>
                  {b && <span class="meter-sub acct-date">{b.date} 時点</span>}
                </li>
              );
            })}
          </ul>
        </div>
        <div class="card">
          <h2>費目別</h2>
          <CategoryMeter rows={byMajor} total={summary.spent}
            active={null} />
        </div>
        <div class="card">
          <h2>推移</h2>
          <TrendChart rows={trend} groups={TREND_GROUPS} grouped tones={{ income: 'good', expense: 'accent' }} label={(n) => `過去${n}か月の収入・支出`} />
        </div>
      </div>
      <div class="col-side card">
        <div class="card-head"><h2>明細</h2></div>
        <TxList items={items} dayTotal={(t) => (t.kind === 'expense' ? -t.amount : 0)} actions={actions} detail={(t) => (
          <>{KIND_LABEL[t.kind]}{t.kind === 'expense' && !t.household ? <> <span class="badge">家計外</span></> : ''}</>
        )} />
      </div>
      </section>
    </>
  );
}
