import type { ComponentChildren } from 'preact';
import { TabBar, type Tab } from './TabBar';

/** Phone: top bar + bottom tabs. PC: left sidebar (brand, who, tabs) + content. */
export function Shell({ who, tab, onTab, children }: {
  who: string; tab: Tab; onTab: (t: Tab) => void; children: ComponentChildren;
}) {
  return (
    <div class="layout">
      <aside class="side">
        <header class="topbar">
          <h1 class="brand">家計簿</h1>
          <span class="who">{who}</span>
        </header>
        <TabBar tab={tab} onChange={onTab} />
      </aside>
      <div class="content">{children}</div>
    </div>
  );
}
