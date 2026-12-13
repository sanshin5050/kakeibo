import type { ComponentChildren } from 'preact';

export function yen(n: number): string {
  return '¥' + Math.round(n).toLocaleString('ja-JP');
}

export interface TxListItem { id: string; date: string; merchantRaw: string; amount: number; major: string; minor: string }

export function TxList<T extends TxListItem>({ items, actions, detail }: {
  items: T[];
  actions?: (t: T) => ComponentChildren;
  detail?: (t: T) => ComponentChildren;
}) {
  if (items.length === 0) return <p>明細はありません。</p>;
  return (
    <ul>
      {items.map((t) => (
        <li key={t.id}>
          <span>{t.date}</span>{' '}
          <span>{t.merchantRaw}</span>{' '}
          <span>{t.amount < 0 ? yen(-t.amount) : `+${yen(t.amount)}`}</span>{' '}
          <span>{t.major}{t.minor !== '' ? ` / ${t.minor}` : ''}</span>
          {detail && <span> {detail(t)}</span>}
          {actions && <div>{actions(t)}</div>}
        </li>
      ))}
    </ul>
  );
}
