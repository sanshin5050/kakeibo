import { categorySlot, withShare } from '../view';
import { yen } from './TxList';

const money = (n: number) => (n < 0 ? `−${yen(-n)}` : yen(n));

/** 費目別: one tappable row per 大項目. `active` is the filtered 大項目 (or '未分類'). */
export function CategoryMeter({ rows, total, active, onPick, empty = 'この月の支出はまだありません' }: {
  rows: { major: string; spent: number; count?: number }[]; total: number;
  active?: string | null; onPick?: (major: string) => void; empty?: string;
}) {
  if (rows.length === 0) return <p class="muted">{empty}</p>;
  return (
    <ul class="meter-list" aria-label="費目別">
      {withShare(rows, total).map((r) => {
        const inner = (
          <>
            <span class="meter-head">
              <span class="dot" aria-hidden="true" />
              <span class="meter-name">{r.major}{r.count !== undefined ? ` ${r.count}件` : ''}</span>
              <span class="num">{money(r.spent)}</span>
              <span class="num share">{r.share === null ? '' : `${Math.round(r.share * 100)}%`}</span>
            </span>
            <span class="thin" aria-hidden="true"><span style={{ width: `${Math.round(r.rel * 100)}%` }} /></span>
          </>
        );
        return (
          <li key={r.major} class={`meter-row cat-${categorySlot(r.major)}`}>
            {onPick ? (
              <button type="button" class="meter-btn" aria-label={`${r.major}で絞り込み`} aria-pressed={active === r.major}
                onClick={() => onPick(r.major)}>{inner}</button>
            ) : <div class="meter-btn">{inner}</div>}
          </li>
        );
      })}
    </ul>
  );
}
