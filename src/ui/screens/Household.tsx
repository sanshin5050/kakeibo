import { localDate } from '../../domain/time';
import { useMemo, useState } from 'preact/hooks';
import type { HouseholdTransaction, Member, Rule, Transaction } from '../../domain/types';
import { monthlyTrend, summarizeHouseholdMonth } from '../../domain/summary';
import type { HouseholdData, HouseholdRepo, PersonalData, PersonalRepo } from '../../store/repo';
import { BudgetBars } from '../components/BudgetBars';
import { CategoryPicker } from '../components/CategoryPicker';
import { TrendChart } from '../components/TrendChart';
import { CategoryMeter, type MeterRow } from '../components/CategoryMeter';
import { HouseholdAssets } from './HouseholdAssets';
import { MonthBar } from '../components/MonthBar';
import { TxList, yen } from '../components/TxList';
import { diffLabel, shiftMonth } from '../view';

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
  const [majorFilter, setMajorFilter] = useState<string | null>(null);
  const [showExcluded, setShowExcluded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [view, setView] = useState<'支出' | '資産'>('支出');
  const { members, groups, categories, budgets, rules, transactions } = household;
  const defaultGroupId = household.settings.defaultGroupId ?? '';
  const groupName = (id: string) => groups.find((g) => g.id === id)?.name ?? id;
  const memberName = (id: string) => members.find((m) => m.id === id)?.name ?? id;

  const summary = useMemo(
    () => summarizeHouseholdMonth(month, transactions, members, groups, categories, budgets, defaultGroupId),
    [month, transactions, members, groups, categories, budgets, defaultGroupId],
  );
  const prevTotal = useMemo(
    () => summarizeHouseholdMonth(shiftMonth(month, -1), transactions, members, groups, categories, budgets, defaultGroupId).total,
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
    .filter((t) => majorFilter === null || t.major === majorFilter)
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
      <div class="row">
      <span class="muted">家計から外した</span>
      <button type="button" disabled={busy} onClick={() => void mutate(t, { excluded: false },
        { household: personal.transactions.find((p) => p.id === t.id)?.kind === 'expense' })}>家計に戻す</button>
      </div>
    </>
  ) : (
    <div class="edit">
      <div class="field">
        <span class="field-label" aria-hidden="true">費目</span>
        <CategoryPicker categories={categories} disabled={busy} value={{ major: t.major, minor: t.minor }}
          onChange={(v) => void mutate(t, { ...v, classifiedBy: 'manual' }, { ...v, classifiedBy: 'manual' },
            { kind: 'category', keyword: t.merchant, ...v })} />
      </div>
      <div class="field">
        <span class="field-label" aria-hidden="true">支払者</span>
        <select aria-label="支払者" value={t.payerId} disabled={busy}
          onChange={(e) => void mutate(t, { payerId: (e.target as HTMLSelectElement).value }, { payerId: (e.target as HTMLSelectElement).value })}>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </div>
      <button type="button" disabled={busy} onClick={() => void mutate(t, { excluded: true }, { household: false },
        { kind: 'exclude', keyword: t.merchant, major: t.major, minor: t.minor })}>家計から外す</button>
    </div>
  );

  const pickMajor = (major: string) => {
    if (major === '未分類') {
      setMajorFilter(null);
      setOnlyUnclassified(!onlyUnclassified);
    } else {
      setOnlyUnclassified(false);
      setMajorFilter(majorFilter === major ? null : major);
    }
  };
  // 未分類 rows stay reachable even when they net to 0 or less (e.g. only a refund).
  const meterRows = useMemo(() => {
    const un = transactions.filter((t) => t.month === month && !t.excluded && t.major === '未分類');
    const rows: MeterRow[] = summary.byMajor.map((m) => (
      m.major === '未分類' ? { ...m, count: un.length } : m));
    if (un.length > 0 && !rows.some((m) => m.major === '未分類')) {
      rows.push({ major: '未分類', spent: un.reduce((a, t) => a - t.amount, 0), count: un.length });
    }
    return rows;
  }, [month, transactions, summary]);
  const budgetedCount = meterRows.filter((m) => m.budget !== null && m.budget !== undefined).length;
  const overCount = meterRows.filter((m) => m.rate !== null && m.rate !== undefined && m.rate > 1).length;
  const clearFilter = () => { setOnlyUnclassified(false); setMajorFilter(null); };
  const activeFilter = onlyUnclassified ? '未分類' : majorFilter;

  // The switch exists only while something is shared; if that stops while on 資産, show 支出.
  const hasShared = household.sharedAccounts.length > 0;
  const seg = hasShared && (
    <div class="seg" role="group" aria-label="表示の切り替え">
      {(['支出', '資産'] as const).map((v) => (
        <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{v}</button>
      ))}
    </div>
  );
  if (hasShared && view === '資産') return <>{seg}<HouseholdAssets household={household} now={now} /></>;

  return (
    <>
      {seg}
      <MonthBar month={month} onChange={(m) => { setMonth(m); clearFilter(); }} />
      {error !== null && <p role="alert">{error}</p>}
      <section class="two-col">
      <div class="col-main">
        <div class="card summary">
          <div class="muted">今月の支出</div>
          <div class="big num">{yen(summary.total)}</div>
          <div class="muted sub">先月 {yen(prevTotal)}（{diffLabel(summary.total, prevTotal, yen)}）</div>
        </div>
        <div class="card">
          <h2>予算</h2>
          <BudgetBars groups={groups} summaries={summary.groups} />
          {summary.crossPayments.map((c) => (
            <p key={`${c.payerGroupId}-${c.ownerGroupId}`} class="meter-sub">
              {`${groupName(c.payerGroupId)}が${groupName(c.ownerGroupId)}の分を立て替え ${yen(c.amount)}`}
            </p>
          ))}
        </div>
        <div class="card">
          <h2>費目別</h2>
          <p class="legend-note">予算のある費目は 使った額 / 予算</p>
          {budgetedCount > 0 && (
            <p class="budget-line">
              予算対比：予算のある費目 {budgetedCount}件中{' '}
              <span class={overCount > 0 ? 'over-text' : undefined}>{overCount}件</span>が超過
            </p>
          )}
          <CategoryMeter rows={meterRows} total={summary.total}
            active={activeFilter} onPick={pickMajor} />
        </div>
        <div class="card">
          <h2>推移</h2>
          <TrendChart rows={trend} groups={groups} label={(n) => `過去${n}か月の推移`} />
        </div>
      </div>
      <div class="col-side card">
        <div class="card-head">
          <h2>明細</h2>
          <label class="toggle">
            <input type="checkbox" checked={showExcluded} onChange={(e) => setShowExcluded((e.target as HTMLInputElement).checked)} />
            外した明細も表示
          </label>
        </div>
        {activeFilter !== null && (
          <div class="chip">
            <span>{activeFilter}で絞り込み</span>
            <button type="button" aria-label="絞り込みを解除" onClick={clearFilter}>×</button>
          </div>
        )}
        {prompt !== null && (
          <div role="group" aria-label="ルールの学習" class="callout">
            <p>{prompt.kind === 'category' ? 'この店は次回からこの費目にする' : 'この店は次回から家計に載せない'}</p>
            <div class="row">
              <button type="button" class="primary" disabled={busy} onClick={() => void answer(true)}>はい</button>
              <button type="button" disabled={busy} onClick={() => void answer(false)}>いいえ</button>
            </div>
          </div>
        )}
        <TxList items={items} dayTotal={(t) => (t.excluded ? 0 : -t.amount)} actions={actions} detail={(t) => (
          <>{memberName(t.payerId)}{t.ownerId !== t.payerId ? `（${memberName(t.ownerId)}の明細）` : ''}</>
        )} />
      </div>
      </section>
    </>
  );
}
