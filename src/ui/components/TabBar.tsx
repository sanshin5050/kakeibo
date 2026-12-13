import type { ComponentChildren } from 'preact';

export type Tab = '家計' | '自分' | '取り込み' | '入力' | '設定';
export const TABS: Tab[] = ['家計', '自分', '取り込み', '入力', '設定'];

const P = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;
const ICONS: Record<Tab, ComponentChildren> = {
  家計: <path {...P} d="M4 11l8-7 8 7M6 10v10h12V10M10 20v-6h4v6" />,
  自分: <g {...P}><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></g>,
  取り込み: <path {...P} d="M12 16V4M7 9l5-5 5 5M5 20h14" />,
  入力: <path {...P} d="M4 20l1-4L16 5l3 3L8 19l-4 1zM14 7l3 3" />,
  設定: <g {...P}><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" /></g>,
};

export function TabBar({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }) {
  return (
    <nav aria-label="メニュー" class="tabbar">
      {TABS.map((t) => (
        <button key={t} type="button" aria-current={t === tab ? 'page' : undefined} onClick={() => onChange(t)}>
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">{ICONS[t]}</svg>
          <span>{t}</span>
        </button>
      ))}
    </nav>
  );
}
