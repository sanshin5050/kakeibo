import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { Shell } from './components/Shell';
import { TABS, type Tab } from './components/TabBar';
import { Household } from './screens/Household';
import { ManualEntry } from './screens/ManualEntry';
import { Personal } from './screens/Personal';
import { Import } from './screens/Import';
import { Settings } from './screens/Settings';
import { ReconnectBanner } from './ReconnectBanner';
import { Onboarding } from './screens/Onboarding';
import { isInAppBrowser, parseJoinParam, shareEmailMessage, inviteUrl } from './invite';
import { useAppState, type AppServices } from './state';

const validTab = (v: unknown): Tab => (TABS as unknown[]).includes(v) ? (v as Tab) : '家計';
const tabOf = (st: unknown): Tab => validTab((st as { tab?: unknown } | null)?.tab);

function Configured({ services, joinHint }: { services: AppServices; joinHint: string | null }) {
  const state = useAppState(services);
  const { phase } = state;
  // The tab lives in history so back/forward and reloads keep it (the URL does not change).
  const [tab, setTab] = useState<Tab>(() => tabOf(history.state));
  const tabRef = useRef(tab);
  const show = useCallback((t: Tab) => { tabRef.current = t; setTab(t); }, []);
  const navigate = useCallback((next: Tab) => {
    if (next === tabRef.current) return;
    history.pushState({ tab: next }, '');
    show(next);
  }, [show]);
  useEffect(() => {
    const onPop = (e: PopStateEvent) => show(tabOf(e.state));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [show]);
  useEffect(() => {
    if (phase !== 'ready' || !new URLSearchParams(location.search).has('join')) return;
    const u = new URL(location.href);
    u.searchParams.delete('join');
    u.searchParams.delete('openExternalBrowser');
    history.replaceState(history.state, '', u.pathname + u.search + u.hash);
  }, [phase]);
  const [joinDismissed, setJoinDismissed] = useState(false);
  const created = useRef(false);
  const otherHousehold = !joinDismissed && !created.current && phase === 'ready' && !!joinHint && state.personal !== null && state.personal.settings.householdId !== joinHint;
  const hid = state.personal?.settings.householdId ?? '';
  const joinUrl = inviteUrl(location.origin + location.pathname, hid);
  return (
    <main class="app">
      {phase !== 'ready' && <h1 class="app-title">家計簿</h1>}
      {phase !== 'signedOut' && <ReconnectBanner auth={services.auth} />}
      {state.error !== null && (
        <div role="alert" class="alert">
          <p>{state.error}</p>
          <button type="button" disabled={state.busy} onClick={() => void state.reload()}>再読み込み</button>
          {phase === 'loading' && <button type="button" onClick={() => services.logout()}>別のアカウントでログイン</button>}
        </div>
      )}
      {phase === 'ready' && state.shareFailed && (
        <div role="alert" class="alert">
          <p>資産の共有を更新できませんでした。前の内容が、この家計の全員に見えたままの可能性があります</p>
          <button type="button" disabled={state.busy} onClick={() => void state.reload()}>再読み込み</button>
        </div>
      )}
      {phase === 'signedOut' && (
        <div class="stack-col">
          {isInAppBrowser(navigator.userAgent) && (
            <p role="alert">LINE などのアプリの中のブラウザでは Google にログインできません。右上（または右下）のメニューから「ブラウザで開く」を選んでください</p>
          )}
          <button type="button" class="primary" onClick={() => services.auth.signIn()}>Googleでログイン</button>
        </div>
      )}
      {phase === 'loading' && state.error === null && <p>読み込み中…</p>}
      {phase === 'onboarding' && <Onboarding
        state={{ ...state, createHousehold: async (h, d) => { created.current = true; const ok = await state.createHousehold(h, d); if (!ok) created.current = false; return ok; } }}
        joinHint={joinHint} />}
      {phase === 'onboarding' && <button type="button" onClick={() => services.logout()}>別のアカウントでログイン</button>}
      {phase === 'ready' && state.me && state.household && state.personal && state.repos && (
        <Shell who={`${state.household.settings.householdName ?? ''} / ${state.me.name}`} tab={tab} onTab={navigate}>
          {otherHousehold && (
            <div role="alert" class="alert">
              <p>この招待リンクは、いま開いている家計とは別の家計のものです。別の家計に参加するには、その家計に登録されたアカウントでログインしてください</p>
              <button type="button" onClick={() => setJoinDismissed(true)}>閉じる</button>
              <button type="button" onClick={() => services.logout()}>別のアカウントでログイン</button>
            </div>
          )}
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
              now={services.now} onDone={state.reload} onImport={() => navigate('取り込み')}
            />
          ) : tab === '入力' ? (
            <ManualEntry
              me={state.me} personal={state.personal} household={state.household} repos={state.repos}
              now={services.now} onDone={state.reload}
            />
          ) : (
            <>
              <Settings
                me={state.me} personal={state.personal} household={state.household} repos={state.repos}
                share={(email) => services.shareWith(hid, email, shareEmailMessage(joinUrl))}
                revoke={(email) => services.revokeAccess(hid, email)}
                inviteUrl={joinUrl}
                now={services.now} onDone={state.reload}
              />
              <section class="stack-col">
                <button type="button" onClick={() => services.logout()}>ログアウト</button>
                <p class="muted">別のアカウントを使うときもここから</p>
              </section>
            </>
          )}
        </Shell>
      )}
    </main>
  );
}

export function App({ services, joinHint }: { services: AppServices | null; joinHint?: string | null }) {
  const [hint] = useState(() => joinHint !== undefined ? joinHint : parseJoinParam(location.search));
  if (services === null) {
    return (
      <main class="app">
        <h1 class="app-title">家計簿</h1>
        <p>VITE_GOOGLE_CLIENT_ID・VITE_GOOGLE_API_KEY・VITE_GOOGLE_APP_ID が設定されていません。.env に設定してください。</p>
      </main>
    );
  }
  return <Configured services={services} joinHint={hint} />;
}
