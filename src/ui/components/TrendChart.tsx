import type { Group } from '../../domain/types';
import { yen } from './TxList';

const COLORS = 6; // chart palette size; colors live in app.css (--chart-0..5)
const W = 600, H = 200, PAD = 24;

export interface TrendRow { month: string; values: Record<string, number> }

export function TrendChart({ rows, groups, label = '過去12か月の推移' }: { rows: TrendRow[]; groups: Group[]; label?: string }) {
  const keys = groups.map((g) => g.id);
  for (const r of rows) for (const k of Object.keys(r.values)) if (!keys.includes(k)) keys.push(k);
  const nameOf = new Map(groups.map((g) => [g.id, g.name]));
  const totals = rows.map((r) => keys.reduce((s, k) => s + Math.max(0, r.values[k] ?? 0), 0));
  const max = Math.max(1, ...totals);
  const slot = (W - PAD * 2) / Math.max(1, rows.length);
  const barW = slot * 0.7;
  return (
    <div class="trend">
      <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} width="100%">
        {rows.map((r, i) => {
          let y = H - PAD;
          const x = PAD + i * slot + (slot - barW) / 2;
          return (
            <g key={r.month}>
              {keys.map((k) => {
                const v = Math.max(0, r.values[k] ?? 0);
                if (v === 0) return null;
                const h = (v / max) * (H - PAD * 2);
                y -= h;
                return (
                  <rect key={k} x={x} y={y} width={barW} height={h} class={`c${keys.indexOf(k) % COLORS}`}>
                    <title>{`${r.month} ${nameOf.get(k) ?? k} ${yen(v)}`}</title>
                  </rect>
                );
              })}
              <text class="axis" x={x + barW / 2} y={H - 8} font-size="9" text-anchor="middle">{r.month.slice(5)}</text>
            </g>
          );
        })}
      </svg>
      <ul aria-label="凡例" class="legend">
        {keys.map((k) => (
          <li key={k}><span class={`c${keys.indexOf(k) % COLORS}`}>■</span> {nameOf.get(k) ?? k}</li>
        ))}
      </ul>
    </div>
  );
}
