import { useMemo } from 'preact/hooks';
import type { Member } from '../../domain/types';
import { localDate } from '../../domain/time';
import type { PersonalData } from '../../store/repo';
import { accountTypeLabel, asOfLabel, assetSeries, dateLabel, latestBalance } from '../assets';
import { TrendChart } from '../components/TrendChart';
import { yen } from '../components/TxList';
import { diffLabel, monthLabel, shiftMonth } from '../view';

/** 資産管理 (shell): balances of this person's accounts only. Reads personal data; nothing here is written or shared. */
export function Assets({ me, personal, now, onImport }: {
  me: Member; personal: PersonalData; now: () => string; onImport?: () => void;
}) {
  const { balances } = personal;
  const accounts = useMemo(() => personal.accounts.filter((a) => a.ownerId === me.id), [personal.accounts, me.id]);
  const month = localDate(now()).slice(0, 7);
  const prevEnd = `${shiftMonth(month, -1)}-31`;
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => shiftMonth(month, i - 11)), [month]);
  const series = useMemo(() => assetSeries(accounts, balances, months), [accounts, balances, months]);

  const rows = accounts.map((a) => ({
    a, now: latestBalance(balances, a.id, '9999-12-31'), before: latestBalance(balances, a.id, prevEnd),
  }));
  const known = rows.filter((r) => r.now !== null);

  if (known.length === 0) {
    return (
      <div class="card empty-state">
        <p class="muted">銀行のCSVか楽天証券の資産残高CSVを取り込むと、残高と資産の推移がここに出ます</p>
        {onImport && <button type="button" class="primary" onClick={onImport}>取り込みへ</button>}
      </div>
    );
  }

  const total = known.reduce((s, r) => s + (r.now?.balance ?? 0), 0);
  const lastDate = known.reduce((d, r) => (r.now!.date > d ? r.now!.date : d), '');
  // 先月末から: only accounts that already had a balance at last month-end, so a newly linked account is not counted as growth.
  const comparable = known.filter((r) => r.before !== null);
  const prevTotal = comparable.reduce((s, r) => s + (r.before?.balance ?? 0), 0);
  const nowComparable = comparable.reduce((s, r) => s + (r.now?.balance ?? 0), 0);
  const added = known.filter((r) => r.before === null).reduce((s, r) => s + (r.now?.balance ?? 0), 0);
  const hasNew = known.some((r) => r.before === null);
  const trendRows = series.map((s) => ({ month: s.month, values: (s.total === null ? {} : { total: s.total }) as Record<string, number> }));

  return (
    <section class="two-col assets">
      <div class="col-main">
        <div class="card summary a-sum">
          <div class="muted">総資産</div>
          <div class="big num">{yen(total)}</div>
          {comparable.length > 0 && (
            <div class="muted sub">先月末から {diffLabel(nowComparable, prevTotal, yen)}</div>
          )}
          {comparable.length > 0 && hasNew && (
            <div class="muted sub">新しい口座 {yen(added)} を含まない</div>
          )}
          <div class="muted sub">{known.length}口座・最終更新 {dateLabel(lastDate)}</div>
        </div>
        <div class="card a-acct">
          <div class="card-head"><h2>口座</h2></div>
          <ul class="acct-list">
            {rows.map((r) => (
              <li key={r.a.id} class="acct">
                <span class="acct-name">{r.a.name} <span class="badge">{accountTypeLabel(r.a.type)}</span></span>
                <span class="num">{r.now ? yen(r.now.balance) : '残高なし'}</span>
                {r.now && (
                  <span class="meter-sub acct-date">
                    {asOfLabel(r.now.date)}
                    {r.before ? `・先月末比 ${diffLabel(r.now.balance, r.before.balance, yen)}` : ''}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
        <div class="card a-note">
          <h2>これから追加</h2>
          <p class="muted">楽天証券の資産残高CSVは取り込めます。ほかの証券会社と、手入力での残高更新は今後追加します</p>
        </div>
      </div>
      <div class="col-side">
        <div class="card a-trend">
          <h2>推移</h2>
          <TrendChart rows={trendRows} groups={[{ id: 'total', name: '総資産' }]}
            titleOf={(m) => (m === month ? `${Number(lastDate.slice(0, 4))}年${asOfLabel(lastDate)}` : `${monthLabel(m)}末`)}
            label={(n) => `過去${n}か月の総資産の推移`} />
        </div>
      </div>
    </section>
  );
}
