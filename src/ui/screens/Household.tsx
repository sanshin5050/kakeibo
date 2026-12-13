import { localDate } from '../../domain/time';
import { useMemo, useState } from 'preact/hooks';
import type { HouseholdTransaction, Member, Rule, Transaction } from '../../domain/types';
import { monthlyTrend, summarizeHouseholdMonth } from '../../domain/summary';
import type { HouseholdData, HouseholdRepo, PersonalData, PersonalRepo } from '../../store/repo';
import { BudgetBars } from '../components/BudgetBars';
import { CategoryPicker } from '../components/CategoryPicker';
import { TrendChart } from '../components/TrendChart';
import { TxList, yen } from '../components/TxList';

export interface HouseholdProps {
  me: Member;
  personal: PersonalData;
  household: HouseholdData;
  repos: { personal: PersonalRepo; household: HouseholdRepo };
  now: () => string;
  /** Resolves false when the reload failed; undefined counts as success. */
  onDone: () => Promise<boolean | void>;
}

type Prompt = { kind: 'category' | 'exclude'; keyword: string; major: string; minor: string };

function shiftMonth(m: string, d: number): string {
  const idx = Number(m.slice(0, 4)) * 12 + (Number(m.slice(5, 7)) - 1) + d;
  return `${String(Math.floor(idx / 12)).padStart(4, '0')}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

function learnRule(rules: Rule[], p: Prompt): Rule[] {
  const i = rules.findIndex((r) => r.match === 'equals' && r.keyword === p.keyword && r.accountId === '');
  if (i >= 0) {
    const next = rules.slice();
    next[i] = p.kind === 'category'
      ? { ...rules[i], major: p.major, minor: p.minor, excludeFromHousehold: false }
      : { ...rules[i], excludeFromHousehold: true };
    return next;
  }
  const priority = rules.length === 0 ? 100 : Math.min(...rules.map((r) => r.priority)) - 10;
  return [...rules, {
    priority, match: 'equals', keyword: p.keyword, accountId: '', major: p.major, minor: p.minor,
    kind: '', excludeFromHousehold: p.kind === 'exclude',
  }];
}

export function Household({ me, personal, household, repos, now, onDone }: HouseholdProps) {
  const [month, setMonth] = useState(() => localDate(now()).slice(0, 7));
  const [onlyUnclassified, setOnlyUnclassified] = useState(false);
  const [showExcluded, setShowExcluded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const { members, groups, categories, budgets, rules, transactions } = household;
  const defaultGroupId = household.settings.defaultGroupId ?? '';
  const groupName = (id: string) => groups.find((g) => g.id === id)?.name ?? id;
  const memberName = (id: string) => members.find((m) => m.id === id)?.name ?? id;

  const summary = useMemo(
    () => summarizeHouseholdMonth(month, transactions, members, groups, categories, budgets, defaultGroupId),
    [month, transactions, members, groups, categories, budgets, defaultGroupId],
  );
  const trend = useMemo(() => {
    const ownerOf = new Map(categories.map((c) => [c.major, c.groupId]));
    const rows = transactions.filter((t) => !t.excluded).map((t) => ({
      month: t.month, amount: -t.amount, group: ownerOf.get(t.major) || defaultGroupId,
    }));
    return monthlyTrend(rows, month, 12, (t) => t.group);
  }, [month, transactions, categories, defaultGroupId]);

  const items = transactions
    .filter((t) => t.month === month)
    .filter((t) => (t.excluded ? showExcluded : true))
    .filter((t) => !onlyUnclassified || (!t.excluded && t.major === '未分類'))
    .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.id < b.id ? 1 : a.id > b.id ? -1 : 0));

  async function mutate(
    t: HouseholdTransaction, hh: Partial<HouseholdTransaction>, pp: Partial<Transaction>, then?: Prompt,
  ) {
    setError(null);
    setBusy(true);
    try {
      const at = now();
      await repos.household.updateTransactions([{ ...t, ...hh, updatedAt: at }]);
      const own = t.ownerId === me.id ? personal.transactions.find((p) => p.id === t.id) : undefined;
      if (own) await repos.personal.updateTransactions([{ ...own, ...pp, updatedAt: at }]);
      setPrompt(then ?? null);
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function answer(yes: boolean) {
    const p = prompt;
    setPrompt(null);
    if (!yes || p === null) return;
    setError(null);
    setBusy(true);
    try {
      await repos.household.saveRules(learnRule(rules, p));
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const actions = (t: HouseholdTransaction) => t.excluded ? (
    <>
      <span>家計から外した</span>{' '}
      <button type="button" disabled={busy} onClick={() => void mutate(t, { excluded: false },
        { household: personal.transactions.find((p) => p.id === t.id)?.kind === 'expense' })}>家計に戻す</button>
    </>
  ) : (
    <details>
      <summary>変更</summary>
      <CategoryPicker categories={categories} disabled={busy} value={{ major: t.major, minor: t.minor }}
        onChange={(v) => void mutate(t, { ...v, classifiedBy: 'manual' }, { ...v, classifiedBy: 'manual' },
          { kind: 'category', keyword: t.merchant, ...v })} />
      <select aria-label="支払者" value={t.payerId} disabled={busy}
        onChange={(e) => void mutate(t, { payerId: (e.target as HTMLSelectElement).value }, { payerId: (e.target as HTMLSelectElement).value })}>
        {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      <button type="button" disabled={busy} onClick={() => void mutate(t, { excluded: true }, { household: false },
        { kind: 'exclude', keyword: t.merchant, major: t.major, minor: t.minor })}>家計から外す</button>
    </details>
  );

  return (
    <section class="two-col">
      <div class="col-main">
      <div class="month-nav">
        <button type="button" onClick={() => setMonth(shiftMonth(month, -1))}>前の月</button>
        <strong>{month}</strong>
        <button type="button" onClick={() => setMonth(shiftMonth(month, 1))}>次の月</button>
      </div>
      {error !== null && <p role="alert">{error}</p>}
      <p class="total money">支出合計 {yen(summary.total)}</p>
      <BudgetBars groups={groups} summaries={summary.groups} />
      {summary.crossPayments.map((c) => (
        <p key={`${c.payerGroupId}-${c.ownerGroupId}`}>
          {`${groupName(c.payerGroupId)}が${groupName(c.ownerGroupId)}の分を立て替え ${yen(c.amount)}`}
        </p>
      ))}
      <h2>大項目別</h2>
      <ul>
        {summary.byMajor.map((m) => <li key={m.major}>{m.major} {yen(m.spent)}</li>)}
      </ul>
      {summary.unclassified > 0 && (
        <button type="button" onClick={() => setOnlyUnclassified(true)}>{`未分類 ${summary.unclassified}件`}</button>
      )}
      {onlyUnclassified && <button type="button" onClick={() => setOnlyUnclassified(false)}>すべて表示</button>}
      <h2>過去12か月の推移</h2>
      <TrendChart rows={trend} groups={groups} />
      </div>
      <div class="col-side">
      <h2>明細</h2>
      <label>
        <input type="checkbox" checked={showExcluded} onChange={(e) => setShowExcluded((e.target as HTMLInputElement).checked)} />
        外した明細も表示
      </label>
      {prompt !== null && (
        <div role="group" aria-label="ルールの学習">
          <p>{prompt.kind === 'category' ? 'この店は次回からこの費目にする' : 'この店は次回から家計に載せない'}</p>
          <button type="button" disabled={busy} onClick={() => void answer(true)}>はい</button>
          <button type="button" disabled={busy} onClick={() => void answer(false)}>いいえ</button>
        </div>
      )}
      <TxList items={items} actions={actions} detail={(t) => (
        <span>{memberName(t.payerId)}{t.ownerId !== t.payerId ? `（${memberName(t.ownerId)}の明細）` : ''}</span>
      )} />
      </div>
    </section>
  );
}
