export type Tab = '家計' | '自分' | '取り込み' | '入力' | '設定';
export const TABS: Tab[] = ['家計', '自分', '取り込み', '入力', '設定'];

export function TabBar({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }) {
  return (
    <nav aria-label="メニュー" class="tabbar">
      {TABS.map((t) => (
        <button key={t} type="button" aria-current={t === tab ? 'page' : undefined} onClick={() => onChange(t)}>{t}</button>
      ))}
    </nav>
  );
}
