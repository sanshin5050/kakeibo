import { ReconnectBanner } from './ReconnectBanner';
import { Onboarding } from './screens/Onboarding';
import { useAppState, type AppServices } from './state';

function Configured({ services }: { services: AppServices }) {
  const state = useAppState(services);
  const { phase } = state;
  return (
    <main>
      <h1>家計簿</h1>
      {phase !== 'signedOut' && <ReconnectBanner auth={services.auth} />}
      {state.error !== null && (
        <div role="alert">
          <p>{state.error}</p>
          <button type="button" disabled={state.busy} onClick={() => void state.reload()}>再読み込み</button>
        </div>
      )}
      {phase === 'signedOut' && (
        <button type="button" onClick={() => services.auth.signIn()}>Googleでログイン</button>
      )}
      {phase === 'loading' && state.error === null && <p>読み込み中…</p>}
      {phase === 'onboarding' && <Onboarding state={state} />}
      {phase === 'ready' && state.me && state.household && (
        <p>{state.household.settings.householdName ?? ''} / {state.me.name}</p>
      )}
    </main>
  );
}

export function App({ services }: { services: AppServices | null }) {
  if (services === null) {
    return (
      <main>
        <h1>家計簿</h1>
        <p>VITE_GOOGLE_CLIENT_ID・VITE_GOOGLE_API_KEY・VITE_GOOGLE_APP_ID が設定されていません。.env に設定してください。</p>
      </main>
    );
  }
  return <Configured services={services} />;
}
