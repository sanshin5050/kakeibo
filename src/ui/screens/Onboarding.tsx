import { useState } from 'preact/hooks';
import type { AppState } from '../state';

export function Onboarding({ state }: { state: AppState }) {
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
  return (
    <div>
      <button type="button" disabled={state.busy} class="primary" onClick={() => setMode('create')}>家計を作る</button>
      <button type="button" disabled={state.busy} onClick={() => void state.joinHousehold()}>家計に参加する</button>
      {state.notice !== null && <p role="alert">{state.notice}</p>}
    </div>
  );
}
