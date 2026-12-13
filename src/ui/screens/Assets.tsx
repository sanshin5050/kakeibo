import { useMemo } from 'preact/hooks';
import type { Member } from '../../domain/types';
import { localDate } from '../../domain/time';
import type { PersonalData } from '../../store/repo';
import { accountTypeLabel, assetSeries, dateLabel, latestBalance } from '../assets';
import { TrendChart } from '../components/TrendChart';
import { yen } from '../components/TxList';
import { diffLabel, shiftMonth } from '../view';

/** 資産管理 (shell): balances of this person's accounts only. Reads personal data; nothing here is written or shared. */
export function Assets({ me, personal, now, onImport }: {
  me: Member; personal: PersonalData; now: () => string; onImport?: () => void;
}) {
  const { balances } = personal;
  const accounts = useMemo(() => personal.accounts.filter((a) => a.ownerId === me.id), [personal.accounts, me.id]);
  const month = localDate(now()).slice(0, 7);
  const prev = shiftMonth(month, -1);
  const prevEnd = `${prev}-31`;
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => shiftMonth(month, i - 11)), [month]);
  const series = useMemo(() => assetSeries(accounts, balances, months), [accounts, balances, months]);

  const rows = accounts.map((a) => ({
    a, now: latestBalance(balances, a.id, '9999-12-31'), before: latestBalance(balances, a.id, prevEnd),
  }));
  const known = rows.filter((r) => r.now !== null);

  if (known.length === 0) {
    return (
      <div class="card empty-state">
        <p class="muted">銀行のCSVを取り込むと、残高と資産の推移がここに出ます</p>
        {onImport && <button type="button" class="primary" onClick={onImport}>取り込みへ</button>}
      </div>
    );
  }

  const total = known.reduce((s, r) => s + (r.now?.balance ?? 0), 0);
  const prevTotal = series[series.length - 2]?.total ?? null;
  const lastDate = known.reduce((d, r) => (r.now!.date > d ? r.now!.date : d), '');
  const trendRows = series.map((s) => ({ month: s.month, values: { total: s.total ?? 0 } }));

  return (
    <section class="two-col">
      <div class="col-main">
        <div class="card summary">
          <div class="muted">総資産</div>
          <div class="big num">{yen(total)}</div>
          {prevTotal !== null && (
            <div class="muted sub">先月末から {diffLabel(total, prevTotal, yen)}</div>
          )}
          <div class="muted sub">{known.length}口座・最終更新 {dateLabel(lastDate)}</div>
        </div>
        <div class="card">
          <h2>推移</h2>
          <TrendChart rows={trendRows} groups={[{ id: 'total', name: '総資産' }]} monthSuffix="末"
            label={(n) => `過去${n}か月の総資産の推移`} />
        </div>
        <div class="card">
          <h2>これから追加</h2>
          <p class="muted">証券口座などの残高、手入力での残高更新は今後追加します</p>
        </div>
      </div>
      <div class="col-side card">
        <div class="card-head"><h2>口座</h2></div>
        <ul class="acct-list">
          {rows.map((r) => (
            <li key={r.a.id} class="acct">
              <span class="acct-name">{r.a.name} <span class="badge">{accountTypeLabel(r.a.type)}</span></span>
              <span class="num">{r.now ? yen(r.now.balance) : '残高なし'}</span>
              {r.now && (
                <span class="meter-sub acct-date">
                  {`${Number(r.now.date.slice(5, 7))}月${Number(r.now.date.slice(8, 10))}日時点`}
                  {r.before ? `・先月末比 ${diffLabel(r.now.balance, r.before.balance, yen)}` : ''}
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
