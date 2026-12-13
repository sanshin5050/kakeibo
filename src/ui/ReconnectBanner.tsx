import { useEffect, useState } from 'preact/hooks';
import type { Auth, AuthState } from '../google/auth';

export function ReconnectBanner({ auth }: { auth: Auth }) {
  const [state, setState] = useState<AuthState>(auth.state());
  useEffect(() => {
    setState(auth.state());
    return auth.subscribe(setState);
  }, [auth]);
  if (state !== 'expired') return null;
  return (
    <div role="alert" class="reconnect">
      <span>Googleとの接続が切れました</span>
      <button type="button" onClick={() => auth.reconnect()}>続ける</button>
    </div>
  );
}
