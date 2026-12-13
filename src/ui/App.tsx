import { useState } from 'preact/hooks';
import { TabBar, type Tab } from './components/TabBar';
import { Household } from './screens/Household';
import { ManualEntry } from './screens/ManualEntry';
import { Personal } from './screens/Personal';
import { Import } from './screens/Import';
import { Settings } from './screens/Settings';
import { ReconnectBanner } from './ReconnectBanner';
import { Onboarding } from './screens/Onboarding';
import { useAppState, type AppServices } from './state';

function Configured({ services }: { services: AppServices }) {
  const state = useAppState(services);
  const { phase } = state;
  const [tab, setTab] = useState<Tab>('家計');
  return (
    <main class="app">
      <h1 class="app-title">家計簿</h1>
      {phase !== 'signedOut' && <ReconnectBanner auth={services.auth} />}
      {state.error !== null && (
        <div role="alert" class="alert">
          <p>{state.error}</p>
          <button type="button" disabled={state.busy} onClick={() => void state.reload()}>再読み込み</button>
        </div>
      )}
      {phase === 'signedOut' && (
        <button type="button" onClick={() => services.auth.signIn()}>Googleでログイン</button>
      )}
      {phase === 'loading' && state.error === null && <p>読み込み中…</p>}
      {phase === 'onboarding' && <Onboarding state={state} />}
      {phase === 'ready' && state.me && state.household && state.personal && state.repos && (
        <div class="layout">
          <div class="content">
          <p class="who">{state.household.settings.householdName ?? ''} / {state.me.name}</p>
          {tab === '取り込み' ? (
            <Import
              me={state.me} personal={state.personal} household={state.household} repos={state.repos}
              now={services.now} onDone={state.reload}
            />
          ) : tab === '家計' ? (
            <Household
              me={state.me} personal={state.personal} household={state.household} repos={state.repos}
              now={services.now} onDone={state.reload}
            />
          ) : tab === '自分' ? (
            <Personal
              me={state.me} personal={state.personal} household={state.household} repos={state.repos}
              now={services.now} onDone={state.reload}
            />
          ) : tab === '入力' ? (
            <ManualEntry
              me={state.me} personal={state.personal} household={state.household} repos={state.repos}
              now={services.now} onDone={state.reload}
            />
          ) : (
            <Settings
              me={state.me} personal={state.personal} household={state.household} repos={state.repos}
              share={(email) => services.shareWith(state.personal!.settings.householdId, email)}
              now={services.now} onDone={state.reload}
            />
          )}
          </div>
          <TabBar tab={tab} onChange={setTab} />
        </div>
      )}
    </main>
  );
}

export function App({ services }: { services: AppServices | null }) {
  if (services === null) {
    return (
      <main class="app">
        <h1 class="app-title">家計簿</h1>
        <p>VITE_GOOGLE_CLIENT_ID・VITE_GOOGLE_API_KEY・VITE_GOOGLE_APP_ID が設定されていません。.env に設定してください。</p>
      </main>
    );
  }
  return <Configured services={services} />;
}
