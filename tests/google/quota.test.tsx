import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../../src/ui/App';
import { useAppState, type AppServices, type AppState } from '../../src/ui/state';
import type { Auth, AuthState } from '../../src/google/auth';
import type { FileKind } from '../../src/google/drive';
import { SheetsTableStore } from '../../src/google/sheetsStore';
import { makeFakeSheets } from './fakeSheets';

function fakeAuth(): Auth {
  let state: AuthState = 'signedOut';
  const subs = new Set<(s: AuthState) => void>();
  const set = (s: AuthState) => { state = s; subs.forEach((f) => f(s)); };
  return {
    state: () => state, subscribe: (f) => { subs.add(f); return () => { subs.delete(f); }; },
    signIn: () => set('active'), reconnect: () => set('active'), token: () => 't', markExpired: () => set('expired'), signOut: () => set('signedOut'),
  };
}

/** Fake Google: Sheets REST fakes per spreadsheet plus a counting Drive layer. */
function makeWorld() {
  const fakes = new Map<string, ReturnType<typeof makeFakeSheets>>();
  const files: { id: string; kind: FileKind; name: string }[] = [];
  let n = 0;
  let driveReads = 0;
  const services = (): AppServices => ({
    auth: fakeAuth(),
    myEmail: async () => { driveReads++; return 'me@example.com'; },
    findOwnFiles: async () => { driveReads++; return files; },
    createSpreadsheet: async (kind, title) => {
      const id = `F${++n}`;
      fakes.set(id, makeFakeSheets(id));
      files.push({ id, kind, name: title });
      return id;
    },
    pickHouseholdFile: async () => null,
    fileRole: async () => null,
    openStore: (id) => new SheetsTableStore(id, fakes.get(id)!.fetchFn),
    shareWith: async () => {},
    revokeAccess: async () => true,
    now: () => '2026-12-13T00:00:00.000Z',
    logout: () => {},
  });
  const sheetsReads = () => [...fakes.values()].reduce((s, f) => s + f.calls.filter((c) => c.method === 'GET').length, 0);
  return { services, reads: () => sheetsReads() + driveReads };
}

afterEach(cleanup);

describe('Google API read quota (Sheets: 60 reads/min/user)', () => {
  it('create, restart and a single reload stay within budget', async () => {
    const w = makeWorld();
    render(<App services={w.services()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Googleでログイン' }));
    fireEvent.click(await screen.findByRole('button', { name: '家計を作る' }));
    fireEvent.input(screen.getByLabelText('世帯名'), { target: { value: 'H' } });
    fireEvent.input(screen.getByLabelText('あなたの表示名'), { target: { value: 'Me' } });
    fireEvent.click(screen.getByRole('button', { name: '作成する' }));
    await screen.findByRole('button', { name: '設定' }, { timeout: 5000 });
    expect(w.reads()).toBeLessThanOrEqual(20);
    cleanup();

    // Returning user.
    let state: AppState | null = null;
    const Probe = ({ s }: { s: AppServices }) => { state = useAppState(s); return <p>{state.phase}</p>; };
    const before = w.reads();
    const svc = w.services();
    render(<Probe s={svc} />);
    act(() => svc.auth.signIn());
    await waitFor(() => expect(state!.phase).toBe('ready'), { timeout: 5000 });
    expect(w.reads() - before).toBeLessThanOrEqual(10);

    // One action reload.
    const beforeReload = w.reads();
    await act(async () => { await state!.reload(); });
    await waitFor(() => expect(state!.busy).toBe(false));
    expect(state!.phase).toBe('ready');
    expect(w.reads() - beforeReload).toBeLessThanOrEqual(4);
  });
});
