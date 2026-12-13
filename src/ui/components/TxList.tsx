import type { ComponentChildren } from 'preact';

export function yen(n: number): string {
  return '¥' + Math.round(n).toLocaleString('ja-JP');
}

export interface TxListItem { id: string; date: string; merchantRaw: string; amount: number; major: string; minor: string }

export function TxList<T extends TxListItem & { excluded?: boolean }>({ items, actions, detail }: {
  items: T[];
  actions?: (t: T) => ComponentChildren;
  detail?: (t: T) => ComponentChildren;
}) {
  if (items.length === 0) return <p>明細はありません。</p>;
  return (
    <ul class="tx-list">
      {items.map((t) => (
        <li key={t.id} class={t.excluded ? 'tx excluded' : 'tx'}>
          <span class="tx-date">{t.date}</span>{' '}
          <span class="tx-merchant">{t.merchantRaw}</span>{' '}
          <span class={t.amount < 0 ? 'tx-amount money' : 'tx-amount money income'}>{t.amount < 0 ? yen(-t.amount) : `+${yen(t.amount)}`}</span>{' '}
          <span class="tx-cat">{t.major}{t.minor !== '' ? ` / ${t.minor}` : ''}</span>
          {detail && <span class="tx-detail"> {detail(t)}</span>}
          {actions && <div class="tx-actions">{actions(t)}</div>}
        </li>
      ))}
    </ul>
  );
}
