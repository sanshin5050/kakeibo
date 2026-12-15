import { useMemo } from 'preact/hooks';
import { localDate } from '../../domain/time';
import type { HouseholdData } from '../../store/repo';
import { accountTypeLabel, asOfLabel, assetSeries, latestBalance } from '../assets';
import { TrendChart } from '../components/TrendChart';
import { yen } from '../components/TxList';
import { monthLabel, shiftMonth } from '../view';

/** 世帯の資産: balances people chose to share. The household file is writable by all, so rows that do not add up are ignored. */
export function HouseholdAssets({ household, now }: { household: HouseholdData; now: () => string }) {
  const { members, sharedAccounts, sharedBalances } = household;
  const month = localDate(now()).slice(0, 7);
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => shiftMonth(month, i - 11)), [month]);

  const people = useMemo(() => {
    const seen = new Set<string>();
    const accounts = sharedAccounts.filter((a) => {
      if (seen.has(a.id) || !members.some((m) => m.id === a.ownerId)) return false; // duplicate id or not a member
      seen.add(a.id);
      return true;
    });
    const owner = new Map(accounts.map((a) => [a.id, a.ownerId]));
    const balances = sharedBalances.filter((b) => owner.get(b.accountId) === b.ownerId);
    return members.map((m) => {
      const mine = accounts.filter((a) => a.ownerId === m.id).map((a) => ({ a: { ...a, definitionId: '', primaryHolderId: a.ownerId, cutoverDate: '', mfAliases: [] }, now: latestBalance(balances, a.id, '9999-12-31') }));
      const sum = mine.reduce((s, r) => s + (r.now?.balance ?? 0), 0);
      return { m, rows: mine, sum, series: assetSeries(mine.map((r) => r.a), balances, months) };
    }).filter((p) => p.rows.length > 0);
  }, [members, sharedAccounts, sharedBalances, months]);

  if (people.length === 0) {
    return <div class="card empty-state"><p class="muted">共有されている口座はありません</p></div>;
  }
  const total = people.reduce((s, p) => s + p.sum, 0);
  const lastDate = people.flatMap((p) => p.rows).reduce((d, r) => (r.now && r.now.date > d ? r.now.date : d), '');
  const groups = people.map((p) => ({ id: p.m.id, name: p.m.name }));
  const trendRows = months.map((mo, i) => ({
    month: mo,
    values: Object.fromEntries(people.flatMap((p) => { const t = p.series[i].total; return t === null ? [] : [[p.m.id, t] as const]; })) as Record<string, number>,
  }));

  return (
    <section class="two-col assets">
      <div class="col-main">
        <div class="card summary a-sum">
          <div class="muted">世帯の資産</div>
          <div class="big num">{yen(total)}</div>
          <div class="muted sub">共有されている口座だけの合計です</div>
        </div>
        {people.map((p) => (
          <div key={p.m.id} class="card a-acct">
            <div class="card-head"><h2>{p.m.name}</h2><span class="num">{yen(p.sum)}</span></div>
            <ul class="acct-list">
              {p.rows.map((r) => (
                <li key={r.a.id} class="acct">
                  <span class="acct-name">{r.a.name} <span class="badge">{accountTypeLabel(r.a.type)}</span></span>
                  <span class="num">{r.now ? yen(r.now.balance) : '残高なし'}</span>
                  {r.now && <span class="meter-sub acct-date">{asOfLabel(r.now.date)}</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div class="col-side">
        <div class="card a-trend">
          <h2>推移</h2>
          <TrendChart rows={trendRows} groups={groups}
            titleOf={(m) => (m === month && lastDate !== '' ? `${Number(lastDate.slice(0, 4))}年${asOfLabel(lastDate)}` : `${monthLabel(m)}末`)}
            label={(n) => `過去${n}か月の世帯の資産の推移`} />
        </div>
      </div>
    </section>
  );
}
