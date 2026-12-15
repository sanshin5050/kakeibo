import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import './ui/app.css';
import { buildDemo, type DemoData } from './demoData';
import { Shell } from './ui/components/Shell';
import { TABS, type Tab } from './ui/components/TabBar';
import { Household } from './ui/screens/Household';
import { Import } from './ui/screens/Import';
import { ManualEntry } from './ui/screens/ManualEntry';
import { Personal } from './ui/screens/Personal';
import { Settings } from './ui/screens/Settings';
import { applyAssetShare } from './store/assetShare';
import type { HouseholdData, PersonalData } from './store/repo';

// Demo page: the real screens over in-memory stores with fictional data. No sign-in, no Google calls.
const now = () => new Date().toISOString();

function Demo({ demo }: { demo: DemoData }) {
  const { me, repos } = demo;
  const [data, setData] = useState<{ personal: PersonalData; household: HouseholdData } | null>(null);
  const [tab, setTab] = useState<Tab>(() => {
    const h = decodeURIComponent(location.hash.slice(1));
    return (TABS as string[]).includes(h) ? (h as Tab) : '家計';
  });
  const reload = async () => {
    const personal = await repos.personal.load();
    // Same as the real app: copy the balances I chose to share into the household file.
    const household = await applyAssetShare(repos, me.id, personal, await repos.household.load());
    setData({ personal, household });
  };
  useEffect(() => { void reload(); }, []);
  if (data === null) return <main class="app"><p>読み込み中…</p></main>;
  const props = { me, personal: data.personal, household: data.household, repos, now, onDone: reload };
  return (
    <main class="app">
      <span class="demo-badge">お試しデータ</span>
      <Shell who={`${data.household.settings.householdName ?? ''} / ${me.name}`} tab={tab} onTab={setTab}>
        {tab === '取り込み' ? <Import {...props} />
          : tab === '家計' ? <Household {...props} />
          : tab === '自分' ? <Personal {...props} onImport={() => setTab('取り込み')} />
          : tab === '入力' ? <ManualEntry {...props} />
          : <Settings {...props} share={async () => undefined} revoke={async () => true}
            inviteUrl={`${location.origin}${location.pathname}?join=demo`} />}
      </Shell>
    </main>
  );
}

void buildDemo(now()).then((demo) => render(<Demo demo={demo} />, document.getElementById('app')!));
