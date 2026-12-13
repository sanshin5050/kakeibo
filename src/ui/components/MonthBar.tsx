import { monthLabel, shiftMonth } from '../view';

export function MonthBar({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  return (
    <div class="month-bar">
      <button type="button" class="icon-btn" aria-label="前の月" onClick={() => onChange(shiftMonth(month, -1))}>‹</button>
      <strong>{monthLabel(month)}</strong>
      <button type="button" class="icon-btn" aria-label="次の月" onClick={() => onChange(shiftMonth(month, 1))}>›</button>
    </div>
  );
}
