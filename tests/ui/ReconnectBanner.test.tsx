import { act, fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { ReconnectBanner } from '../../src/ui/ReconnectBanner';
import { createAuth, DRIVE_FILE_SCOPE } from '../../src/google/auth';
import type { TokenResp } from '../../src/google/auth';

function setup() {
  let cb: (r: TokenResp) => void = () => {};
  const request = vi.fn();
  const auth = createAuth({
    clientId: 'c', scope: DRIVE_FILE_SCOPE,
    makeTokenClient: (c) => { cb = c; return { requestAccessToken: request }; },
    now: () => 0,
  });
  return { auth, respond: (r: TokenResp) => cb(r), request };
}

describe('ReconnectBanner', () => {
  it('renders nothing unless expired', () => {
    const { auth, respond } = setup();
    const { container } = render(<ReconnectBanner auth={auth} />);
    expect(container.textContent).toBe('');
    act(() => respond({ access_token: 't', expires_in: 3600 }));
    expect(container.textContent).toBe('');
  });

  it('shows 続ける when expired and reconnects on click', () => {
    const { auth, respond, request } = setup();
    render(<ReconnectBanner auth={auth} />);
    act(() => respond({ access_token: 't', expires_in: 3600 }));
    act(() => auth.markExpired());
    expect(screen.getByText('Googleとの接続が切れました')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '続ける' }));
    expect(request).toHaveBeenCalledWith({ prompt: '' });
    act(() => respond({ access_token: 't2', expires_in: 3600 }));
    expect(screen.queryByText('Googleとの接続が切れました')).toBeNull();
  });
});
