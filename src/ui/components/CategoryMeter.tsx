import { categorySlot, withShare } from '../view';
import { yen } from './TxList';

const money = (n: number) => (n < 0 ? `−${yen(-n)}` : yen(n));

export interface MeterRow {
  major: string; spent: number; count?: number;
  budget?: number | null; remaining?: number | null; rate?: number | null;
}

/** 費目別: one tappable row per 大項目. `active` is the filtered 大項目 (or '未分類'). */
export function CategoryMeter({ rows, total, active, onPick, empty = 'この月の支出はまだありません' }: {
  rows: MeterRow[]; total: number;
  active?: string | null; onPick?: (major: string) => void; empty?: string;
}) {
  if (rows.length === 0) return <p class="muted">{empty}</p>;
  return (
    <ul class="meter-list" aria-label="費目別">
      {withShare(rows, total).map((r) => {
        const hasBudget = r.budget !== null && r.budget !== undefined && r.rate !== null && r.rate !== undefined;
        const over = hasBudget && (r.rate as number) > 1;
        const pctOf = (x: number) => Math.max(0, Math.round(x * 100));
        // Never negative (refunds), but a small positive amount still shows a sliver.
        const frac = hasBudget ? Math.min(1, Math.max(0, r.rate as number)) : r.rel;
        const barPct = frac > 0 ? Math.max(2, Math.round(frac * 100)) : 0;
        const inner = (
          <>
            <span class="meter-head">
              <span class="dot" aria-hidden="true" />
              <span class="meter-name">{r.major}{r.count !== undefined ? ` ${r.count}件` : ''}</span>
              {hasBudget
                ? <span class="num">{`${money(r.spent)} / ${yen(r.budget as number)}`}</span>
                : <>
                    <span class="num">{money(r.spent)}</span>
                    <span class="num share">{r.share === null ? '' : `${Math.round(r.share * 100)}%`}</span>
                  </>}
            </span>
            <span class={over ? 'thin over' : 'thin'} aria-hidden="true">
              <span style={{ width: `${barPct}%` }} />
            </span>
            {hasBudget && (
              <span class="meter-sub">
                {over
                  ? <span class="over-text">{`${yen(-(r.remaining as number))} 超過`}</span>
                  : `残り ${yen(r.remaining as number)}・${pctOf(r.rate as number)}%`}
              </span>
            )}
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
