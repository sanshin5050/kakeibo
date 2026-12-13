import type { Group } from '../../domain/types';
import type { GroupSummary } from '../../domain/summary';
import { yen } from './TxList';

export function BudgetBars({ groups, summaries }: { groups: Group[]; summaries: GroupSummary[] }) {
  const nameOf = new Map(groups.map((g) => [g.id, g.name]));
  return (
    <ul aria-label="担当グループ別" class="budget-list">
      {summaries.map((s) => {
        const pct = s.rate === null ? 0 : Math.min(100, Math.round(s.rate * 100));
        return (
          <li key={s.groupId} class="budget-item">
            <strong>{nameOf.get(s.groupId) ?? s.groupId}</strong>{' '}
            <span class="money">予算 {yen(s.budget)}</span>{' '}
            <span class="money">使った額 {yen(s.spent)}</span>{' '}
            <span class="money muted">残り {yen(s.remaining)}</span>{' '}
            <span class="muted">{s.rate === null ? '予算なし' : `消化率 ${Math.round(s.rate * 100)}%`}</span>
            {s.rate !== null && <progress class={s.rate !== null && s.rate > 1 ? 'bar over' : 'bar'} max={100} value={pct} aria-label={`${nameOf.get(s.groupId) ?? s.groupId}の消化率`} />}
          </li>
        );
      })}
    </ul>
  );
}
