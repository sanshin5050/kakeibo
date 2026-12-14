import { useState } from 'preact/hooks';
import type { AppState } from '../state';

export function Onboarding({ state, joinHint }: { state: AppState; joinHint?: string | null }) {
  const [mode, setMode] = useState<'choose' | 'create'>('choose');
  const [householdName, setHouseholdName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const canCreate = householdName.trim() !== '' && displayName.trim() !== '';

  if (mode === 'create') {
    return (
      <form onSubmit={(e) => { e.preventDefault(); void state.createHousehold(householdName.trim(), displayName.trim()); }}>
        <label>世帯名 <input value={householdName} onInput={(e) => setHouseholdName((e.target as HTMLInputElement).value)} /></label>
        <label>あなたの表示名 <input value={displayName} onInput={(e) => setDisplayName((e.target as HTMLInputElement).value)} /></label>
        <button type="submit" class="primary" disabled={state.busy || !canCreate}>作成する</button>
        <button type="button" disabled={state.busy} onClick={() => setMode('choose')}>戻る</button>
      </form>
    );
  }
  if (joinHint) {
    return (
      <div class="stack-col">
        <p>招待された家計に参加します。</p>
        <button type="button" disabled={state.busy} class="primary" onClick={() => void state.joinHousehold(joinHint)}>家計に参加する</button>
        {state.notice !== null && <p role="alert" class="callout">{state.notice}</p>}
        <button type="button" disabled={state.busy} onClick={() => setMode('create')}>自分で新しく家計を作る</button>
      </div>
    );
  }
  return (
    <div class="stack-col">
      <h2>はじめに</h2>
      <button type="button" disabled={state.busy} class="primary" onClick={() => setMode('create')}>家計を作る</button>
      <p class="muted">家計の代表が最初に 1 回だけ使います。家計のファイルがあなたの Google ドライブに作られます。</p>
      <button type="button" disabled={state.busy} onClick={() => void state.joinHousehold()}>家計に参加する</button>
      <p class="muted">家族から招待された人はこちら。招待されたファイルを選んで参加します。</p>
      {state.notice !== null && <p role="alert" class="callout">{state.notice}</p>}
    </div>
  );
}
