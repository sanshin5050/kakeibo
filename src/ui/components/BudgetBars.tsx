import type { Group } from '../../domain/types';
import type { GroupSummary } from '../../domain/summary';
import { yen } from './TxList';

export function BudgetBars({ groups, summaries }: { groups: Group[]; summaries: GroupSummary[] }) {
  const nameOf = new Map(groups.map((g) => [g.id, g.name]));
  return (
    <ul aria-label="担当グループ別" class="meter-list">
      {summaries.map((s) => {
        const name = nameOf.get(s.groupId) ?? s.groupId;
        const over = s.rate !== null && s.rate > 1;
        const pct = s.rate === null ? 0 : Math.min(100, Math.round(s.rate * 100));
        return (
          <li key={s.groupId} class="meter-row">
            <div class="meter-head">
              <strong class="meter-name">{name}</strong>
              <span class="num">{s.rate === null ? yen(s.spent) : `${yen(s.spent)} / ${yen(s.budget)}`}</span>
            </div>
            {s.rate !== null && (
              <progress class={over ? 'bar over' : 'bar'} max={100} value={pct} aria-label={`${name}の消化率`} />
            )}
            <div class="meter-sub">
              {s.rate === null
                ? '予算なし'
                : `${over ? `${yen(-s.remaining)} 超過` : `残り ${yen(s.remaining)}`}・消化率 ${Math.round(s.rate * 100)}%`}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
