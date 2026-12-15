import { useRef, useState } from 'preact/hooks';
import type { Account, Member } from '../../domain/types';
import { randomId } from '../../domain/ids';
import { localDate } from '../../domain/time';
import { RAKUTEN_SEC_ID, RAKUTEN_SEC_NAME, dateFromFileName, type SecBalance } from '../../import/rakutenSec';
import type { PersonalData, PersonalRepo } from '../../store/repo';
import { latestBalance } from '../assets';
import { yen } from './TxList';

const NEW = '__new__';

const realDate = (s: string): boolean => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
};

/** Rakuten Securities 資産残高: records one balance (no transactions). Replaces the normal import flow. */
export function SecImport({ fileName, sec, me, personal, accounts, setAccounts, repo, now, stale, setStale, setError, setMessage, onFinish, onDone }: {
  fileName: string; sec: SecBalance; me: Member; personal: PersonalData;
  accounts: Account[]; setAccounts: (a: Account[]) => void; repo: PersonalRepo; now: () => string;
  stale: boolean; setStale: (v: boolean) => void; setError: (m: string | null) => void; setMessage: (m: string | null) => void;
  onFinish: () => void; onDone: () => Promise<boolean | void>;
}) {
  const mine = accounts.filter((a) => a.ownerId === me.id && a.type === 'securities');
  const [date, setDate] = useState(() => dateFromFileName(fileName));
  const [choice, setChoice] = useState(() => {
    const rakuten = mine.filter((a) => a.definitionId === RAKUTEN_SEC_ID);
    if (rakuten.length === 1) return rakuten[0].id;
    // Other securities accounts exist: make the user pick, so a duplicate is never created silently.
    return mine.length === 0 ? NEW : '';
  });
  const [name, setName] = useState('楽天証券');
  const [running, setRunning] = useState(false);
  // One id per file, so a retry after a partial failure reuses the account it already saved.
  const newId = useRef(randomId('a_'));

  const today = localDate(now());
  const dateProblem = date === '' ? '日付を入力してください'
    : !realDate(date) ? '日付が正しくありません'
    : date > today ? '未来の日付は取り込めません' : null;
  const chosen = choice === NEW ? null : mine.find((a) => a.id === choice) ?? null;
  const ready = !running && !stale && dateProblem === null && (choice === NEW ? name.trim() !== '' : chosen !== null);

  const commit = async () => {
    if (!ready) return;
    setRunning(true);
    setError(null);
    let wrote = false;
    try {
      wrote = true;
      let account = chosen;
      if (choice === NEW) {
        account = accounts.find((a) => a.id === newId.current) ?? {
          id: newId.current, name: name.trim(), type: 'securities', ownerId: me.id, definitionId: RAKUTEN_SEC_ID,
          primaryHolderId: me.id, cutoverDate: '', mfAliases: [],
        };
        if (!accounts.some((a) => a.id === account!.id)) {
          const next = [...accounts, account];
          await repo.saveAccounts(next);
          setAccounts(next);
        }
      }
      const id = (account as Account).id;
      const cur = latestBalance(personal.balances, id, date);
      const same = cur !== null && cur.date === date && cur.balance === sec.total;
      if (!same) await repo.addBalances([{ accountId: id, date, balance: sec.total }]);
      await repo.addImportLog({ fileName, at: now(), added: 0, duplicates: 0 });
      setMessage(same
        ? `${fileName}: ${date} の残高は記録済みの ${yen(sec.total)} と同じなので、そのままにしました`
        : `${fileName}: ${date} の残高 ${yen(sec.total)} を記録しました`);
      onFinish();
      if ((await onDone()) === false) setStale(true);
    } catch (e) {
      setError(`取り込みに失敗しました: ${e instanceof Error ? e.message : String(e)}`);
      setStale(true);
      if (wrote) await onDone().catch(() => undefined);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div class="stack-col">
      <p>形式: {RAKUTEN_SEC_NAME}</p>
      <dl>
        <dt>残高の合計</dt><dd class="num">{yen(sec.total)}</dd>
        {sec.parts.map((p) => <><dt key={`t${p.name}`}>{p.name}</dt><dd key={`d${p.name}`} class="num">{yen(p.amount)}</dd></>)}
      </dl>
      <p class="muted">内訳は確認用です。保存されるのは合計だけです</p>
      <label>日付
        <input type="date" value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} />
      </label>
      {dateProblem !== null && <p class="muted" role="status">{dateProblem}</p>}
      <label>口座
        <select value={choice} onChange={(e) => setChoice((e.target as HTMLSelectElement).value)}>
          <option value="">選んでください</option>
          {mine.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          <option value={NEW}>新しい口座として追加</option>
        </select>
      </label>
      {choice === NEW && (
        <label>口座名 <input value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label>
      )}
      <div class="row">
        <button type="button" class="primary" disabled={!ready} onClick={() => void commit()}>取り込む</button>
        <button type="button" disabled={running} onClick={onFinish}>このファイルをやめる</button>
      </div>
    </div>
  );
}
