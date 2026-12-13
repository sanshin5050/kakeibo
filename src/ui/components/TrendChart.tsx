import { useEffect, useState } from 'preact/hooks';
import type { Group } from '../../domain/types';
import { abbrevYen, monthLabel, niceMax } from '../view';
import { yen } from './TxList';

const W = 360, H = 190, TOP = 8, BOTTOM = 22, LEFT = 34, RIGHT = 4;
const SLOTS = 8;

export interface TrendRow { month: string; values: Record<string, number> }

const WIDE = '(min-width: 768px)';

/** 12 months on wide screens, 6 on phones. Falls back to 12 where matchMedia is missing (tests). */
function useMonths(): number {
  const query = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(WIDE) : null;
  const [wide, setWide] = useState(query === null ? true : query.matches);
  useEffect(() => {
    if (query === null) return;
    const on = () => setWide(query.matches);
    query.addEventListener?.('change', on);
    return () => query.removeEventListener?.('change', on);
  }, []);
  return wide ? 12 : 6;
}

function topRounded(x: number, y: number, w: number, h: number, r: number): string {
  const k = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + k}Q${x},${y} ${x + k},${y}H${x + w - k}Q${x + w},${y} ${x + w},${y + k}V${y + h}Z`;
}

export function TrendChart({ rows, groups, label }: {
  rows: TrendRow[]; groups: Group[]; label: (months: number) => string;
}) {
  const months = useMonths();
  const shown = rows.slice(-months);
  const keys = groups.map((g) => g.id);
  for (const r of shown) for (const k of Object.keys(r.values)) if (!keys.includes(k)) keys.push(k);
  const nameOf = new Map(groups.map((g) => [g.id, g.name]));
  const slotOf = (k: string) => (keys.indexOf(k) % SLOTS) + 1;
  const totals = shown.map((r) => keys.reduce((s, k) => s + Math.max(0, r.values[k] ?? 0), 0));
  const top = niceMax(Math.max(0, ...totals));
  const plotH = H - TOP - BOTTOM;
  const slot = (W - LEFT - RIGHT) / Math.max(1, shown.length);
  const barW = Math.min(28, slot * 0.64);
  const yOf = (v: number) => TOP + plotH - (v / top) * plotH;
  return (
    <div class="trend">
      <svg role="img" aria-label={label(months)} viewBox={`0 0 ${W} ${H}`} width="100%">
        {[0.5, 1].map((f) => (
          <g key={f}>
            <line class="grid" x1={LEFT} x2={W - RIGHT} y1={yOf(top * f)} y2={yOf(top * f)} />
            <text class="axis" x={LEFT - 4} y={yOf(top * f) + 3} text-anchor="end">{abbrevYen(top * f)}</text>
          </g>
        ))}
        <line class="grid base" x1={LEFT} x2={W - RIGHT} y1={yOf(0)} y2={yOf(0)} />
        {shown.map((r, i) => {
          const x = LEFT + i * slot + (slot - barW) / 2;
          const isLast = i === shown.length - 1;
          const segs = keys.map((k) => ({ k, v: Math.max(0, r.values[k] ?? 0) })).filter((s) => s.v > 0);
          let y = yOf(0);
          return (
            <g key={r.month} class={isLast ? 'bar-g current' : 'bar-g'}>
              <title>{`${monthLabel(r.month)} ${yen(totals[i])}`}</title>
              {segs.map((s, j) => {
                const h = (s.v / top) * plotH;
                const gap = j > 0 ? 2 : 0;
                y -= h;
                const sy = y, sh = Math.max(1, h - gap);
                const isTop = j === segs.length - 1;
                return isTop
                  ? <path key={s.k} class={`seg cat-${slotOf(s.k)}`} d={topRounded(x, sy, barW, sh, 4)} />
                  : <rect key={s.k} class={`seg cat-${slotOf(s.k)}`} x={x} y={sy} width={barW} height={sh} />;
              })}
              <text class="axis" x={x + barW / 2} y={H - 6} text-anchor="middle">{`${Number(r.month.slice(5))}月`}</text>
            </g>
          );
        })}
      </svg>
      {keys.length > 1 && (
        <ul aria-label="凡例" class="legend">
          {keys.map((k) => (
            <li key={k} class={`cat-${slotOf(k)}`}><span class="dot" aria-hidden="true" />{nameOf.get(k) ?? k}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
