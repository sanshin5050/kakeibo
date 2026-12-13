import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { CategoryMajor } from '../../domain/types';
import { categorySlot, dayLabel, groupByDay } from '../view';

export function yen(n: number): string {
  return '¥' + Math.round(n).toLocaleString('ja-JP');
}

export interface TxListItem { id: string; date: string; merchantRaw: string; amount: number; major: string; minor: string }

/** Transactions grouped by day. Tapping a row opens its edit panel (`actions`). */
export function TxList<T extends TxListItem & { excluded?: boolean }>({ items, categories, actions, detail }: {
  items: T[];
  categories: CategoryMajor[];
  actions?: (t: T) => ComponentChildren;
  detail?: (t: T) => ComponentChildren;
}) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  if (items.length === 0) return <p class="muted">明細はありません。</p>;
  const toggle = (id: string) => {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    setOpen(next);
  };
  return (
    <div class="tx-groups">
      {groupByDay(items, (t) => (t.amount < 0 ? -t.amount : 0)).map((g) => (
        <div key={g.date} class="tx-day">
          <h3 class="day-head"><span>{dayLabel(g.date)}</span><span class="num">{g.total > 0 ? yen(g.total) : ''}</span></h3>
          <ul class="tx-list">
            {g.items.map((t) => {
              const isOpen = open.has(t.id);
              return (
                <li key={t.id} class={`tx cat-${categorySlot(t.major, categories)}${t.excluded ? ' excluded' : ''}`}>
                  <button type="button" class="tx-main" aria-expanded={actions ? isOpen : undefined}
                    onClick={() => actions && toggle(t.id)}>
                    <span class="dot" aria-hidden="true" />
                    <span class="tx-body">
                      <span class="tx-merchant">{t.merchantRaw}</span>
                      <span class="tx-sub">
                        {t.excluded && <span class="badge">外した</span>}
                        <span class="tx-cat">{t.major}{t.minor !== '' ? ` / ${t.minor}` : ''}</span>
                        {detail && <span class="tx-detail">{detail(t)}</span>}
                      </span>
                    </span>
                    <span class={t.amount < 0 ? 'tx-amount num' : 'tx-amount num plus'}>
                      {t.amount < 0 ? yen(-t.amount) : `+${yen(t.amount)}`}
                    </span>
                  </button>
                  {actions && <div class="tx-panel" hidden={!isOpen}>{actions(t)}</div>}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
