import type { CategoryMajor } from '../../domain/types';
import { categorySlot, withShare } from '../view';
import { yen } from './TxList';

/** 費目別: one tappable row per 大項目. `active` is the filtered 大項目 (or '未分類'). */
export function CategoryMeter({ rows, total, categories, active, onPick, empty = 'この月の支出はまだありません' }: {
  rows: { major: string; spent: number }[]; total: number; categories: CategoryMajor[];
  active: string | null; onPick?: (major: string) => void; empty?: string;
}) {
  if (rows.length === 0) return <p class="muted">{empty}</p>;
  return (
    <ul class="meter-list" aria-label="費目別">
      {withShare(rows, total).map((r) => (
        <li key={r.major} class={`meter-row cat-${categorySlot(r.major, categories)}`}>
          {onPick ? (
            <button type="button" class="meter-btn" aria-label={`${r.major}で絞り込み`} aria-pressed={active === r.major}
              onClick={() => onPick(r.major)}>
            <span class="meter-head">
              <span class="dot" aria-hidden="true" />
              <span class="meter-name">{r.major}</span>
              <span class="num">{yen(r.spent)}</span>
              <span class="num share">{Math.round(r.share * 100)}%</span>
            </span>
            <span class="thin" aria-hidden="true"><span style={{ width: `${Math.max(2, Math.round(r.rel * 100))}%` }} /></span>
            </button>
          ) : (
            <div class="meter-btn">
            <span class="meter-head">
              <span class="dot" aria-hidden="true" />
              <span class="meter-name">{r.major}</span>
              <span class="num">{yen(r.spent)}</span>
              <span class="num share">{Math.round(r.share * 100)}%</span>
            </span>
            <span class="thin" aria-hidden="true"><span style={{ width: `${Math.max(2, Math.round(r.rel * 100))}%` }} /></span>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
