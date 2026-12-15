import { localDate } from '../../domain/time';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Account, AccountType, ImportDefinition, Member } from '../../domain/types';
import { classify } from '../../domain/classify';
import { BUILTIN_DEFINITIONS, MF_DEFINITION } from '../../import/builtin';
import { parseCsv } from '../../import/csv';
import { decodeBytes } from '../../import/decode';
import { applyDefinition } from '../../import/definition';
import { detectDefinition } from '../../import/detect';
import { latestBalances } from '../../import/balance';
import { planMfImport } from '../../import/mfPlan';
import { detectRakutenSec, parseRakutenSec, type SecBalance } from '../../import/rakutenSec';
import { planImport, type ImportPlan } from '../../import/plan';
import { randomId } from '../../domain/ids';
import { MfMapping, NEW_ACCOUNT, TypeSelect } from '../components/MfMapping';
import type { HouseholdData, HouseholdRepo, PersonalData, PersonalRepo } from '../../store/repo';
import { pushToHousehold } from '../../store/sync';
import { SecImport } from '../components/SecImport';
import { StaleNotice } from '../components/StaleNotice';
import { MappingBuilder } from './MappingBuilder';

export interface ImportProps {
  me: Member;
  personal: PersonalData;
  household: HouseholdData;
  repos: { personal: PersonalRepo; household: HouseholdRepo };
  now: () => string;
  /** Resolves false when the reload failed; undefined counts as success. */
  onDone: () => Promise<boolean | void>;
}

function AddAccountForm({ def, me, members, onAdd }: {
  def: ImportDefinition; me: Member; members: Member[]; onAdd: (a: Account) => void;
}) {
  const [name, setName] = useState(def.name);
  const [type, setType] = useState<AccountType>(def.accountType);
  const [holder, setHolder] = useState(me.id);
  return (
    <div class="stack-col callout">
      <p>この形式の口座がありません。先に口座を追加してください。</p>
      <label>名前 <input value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label>
      <label>種類<TypeSelect label="種類" value={type} onChange={setType} /></label>
      {type === 'card' && (
        <label>本会員
          <select value={holder} onChange={(e) => setHolder((e.target as HTMLSelectElement).value)}>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
      )}
      <button type="button" class="primary" disabled={name.trim() === ''} onClick={() => onAdd({
        id: randomId('a_'), name: name.trim(), type, ownerId: me.id, definitionId: def.id,
        primaryHolderId: type === 'card' ? holder : me.id, cutoverDate: '', mfAliases: [],
      })}>口座を追加</button>
    </div>
  );
}

interface Loaded { fileName: string; rows: string[][]; sec: SecBalance | null }

function Preview({ plan }: { plan: ImportPlan }) {
  return (
    <dl>
      <dt>期間</dt><dd>{plan.period ? `${plan.period.from} 〜 ${plan.period.to}` : '—'}</dd>
      <dt>追加</dt><dd>{plan.toAdd.length}件</dd>
      <dt>重複</dt><dd>{plan.duplicates}件</dd>
      <dt>範囲外</dt><dd>{plan.outOfRange}件</dd>
      <dt>読み飛ばした行</dt><dd>{plan.skippedRows.length === 0 ? '0件' : `${plan.skippedRows.length}件（${plan.skippedRows.join('、')}行目）`}</dd>
      <dt>未分類</dt><dd>{plan.unclassified}件</dd>
      <dt>切替日で置き換える明細</dt><dd>{plan.removeIds.length}件</dd>
    </dl>
  );
}

export function Import(props: ImportProps) {
  const { me, personal, household, repos, now } = props;
  const [queue, setQueue] = useState<File[]>([]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  // Set after a failed write: the props may be stale, so writing again could mint duplicate ids.
  const [stale, setStale] = useState(false);
  const [building, setBuilding] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>(personal.accounts);
  const [defId, setDefId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, { name: string; type: AccountType }>>({});
  const [fromMonth, setFromMonth] = useState(localDate(now()).slice(0, 7));
  const newIds = useRef<Record<string, string>>({});

  useEffect(() => { setAccounts(personal.accounts); }, [personal.accounts]);
  useEffect(() => { setStale(false); }, [personal, household]); // fresh data arrived

  const definitions = useMemo(() => [...BUILTIN_DEFINITIONS, ...personal.definitions], [personal.definitions]);
  const definitionsRef = useRef(definitions);
  definitionsRef.current = definitions;
  const head = queue[0];

  useEffect(() => {
    setLoaded(null);
    setBuilding(false);
    setDefId('');
    setAccountId('');
    setMapping({});
    setDrafts({});
    newIds.current = {};
    if (!head) return;
    let cancelled = false;
    (async () => {
      try {
        const rows = parseCsv(decodeBytes(new Uint8Array(await head.arrayBuffer())));
        if (cancelled) return;
        // Securities balance files have their own flow, checked before the column-based formats.
        const sec = detectRakutenSec(rows) ? parseRakutenSec(rows) : null;
        setError(null);
        setLoaded({ fileName: head.name, rows, sec });
        if (!sec) setDefId(detectDefinition(rows, definitionsRef.current)?.id ?? '');
      } catch (e) {
        if (cancelled) return;
        setError(`${head.name}: ${e instanceof Error ? e.message : String(e)}`);
        setQueue((q) => q.slice(1));
      }
    })();
    return () => { cancelled = true; };
  }, [head]);

  const def = definitions.find((d) => d.id === defId) ?? null;
  const isMf = def?.id === MF_DEFINITION.id;
  const parsed = useMemo(
    () => (loaded && def ? applyDefinition(loaded.rows, def) : null),
    [loaded, def],
  );
  const myAccounts = useMemo(() => accounts.filter((a) => a.ownerId === me.id), [accounts, me.id]);
  const defAccounts = useMemo(
    () => (def ? myAccounts.filter((a) => a.definitionId === def.id) : []),
    [myAccounts, def],
  );

  useEffect(() => {
    if (!def || isMf) return;
    if (!defAccounts.some((a) => a.id === accountId)) setAccountId(defAccounts.length === 1 ? defAccounts[0].id : '');
  }, [def, isMf, defAccounts, accountId]);

  const institutions = useMemo(
    () => (parsed && isMf ? [...new Set(parsed.rows.map((r) => r.institution ?? ''))] : []),
    [parsed, isMf],
  );

  // Per-institution choice: explicit selection, else an account that already lists the alias, else "new".
  const choiceFor = (inst: string): string =>
    mapping[inst] ?? (inst === '' ? undefined : myAccounts.find((a) => a.mfAliases.includes(inst))?.id) ?? NEW_ACCOUNT;
  const draftFor = (inst: string) => drafts[inst] ?? { name: inst || 'マネーフォワードME', type: 'bank' as AccountType };
  const mfAccountFor = (inst: string): Account => {
    const existing = myAccounts.find((a) => a.id === choiceFor(inst));
    if (existing) return existing;
    const d = draftFor(inst);
    newIds.current[inst] ??= randomId('a_');
    return {
      id: newIds.current[inst], name: d.name, type: d.type, ownerId: me.id, definitionId: MF_DEFINITION.id,
      primaryHolderId: me.id, cutoverDate: '', mfAliases: [],
    };
  };

  const result = useMemo(() => {
    if (!loaded || !def || !parsed) return null;
    const classifyFn = (t: Parameters<typeof classify>[0]) => classify(t, household.rules);
    const reservedIds = new Set(household.transactions.map((h) => h.id));
    const base = {
      definition: def, memberId: me.id, existing: personal.transactions, classifyFn, reservedIds,
      now: now(), fileName: loaded.fileName,
    };
    if (isMf) {
      const r = planMfImport(parsed.rows, parsed.skipped, mfAccountFor, new Set(accounts.map((a) => a.id)),
        { ...base, householdFromMonth: fromMonth });
      return { accounts: r.accounts, plan: r.plan, accountsChanged: r.accountsChanged };
    }
    const account = defAccounts.find((a) => a.id === accountId);
    if (!account) return null;
    const plan = planImport(parsed.rows, parsed.skipped, { ...base, account });
    return { accounts: [{ ...account, cutoverDate: plan.newCutoverDate ?? account.cutoverDate }], plan, accountsChanged: false };
  }, [loaded, def, parsed, isMf, accountId, defAccounts, myAccounts, accounts, mapping, drafts, fromMonth,
    personal.transactions, household.rules, household.transactions, me.id]);

  const saveDefinition = async (d: ImportDefinition) => {
    if (stale) return; // the definitions list is out of date; saving would drop earlier ones
    try {
      await repos.personal.saveDefinitions([...personal.definitions, d]);
      // Saved; if the reload fails the next save would overwrite this one with a stale list.
      if ((await props.onDone()) === false) setStale(true);
      setBuilding(false);
      setDefId(d.id);
    } catch (e) {
      setError(`形式を保存できませんでした: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const finishFile = () => { setQueue((q) => q.slice(1)); };

  const commit = async () => {
    if (!result || !loaded || running) return;
    setRunning(true);
    setError(null);
    let wrote = false;
    try {
      const { plan } = result;
      wrote = true;
      // The cutover date goes first: it only widens what a retry can dedupe, and must never be lost.
      const touched = new Map(result.accounts.map((a) => [a.id, a]));
      const nextAccounts = accounts.map((a) => touched.get(a.id) ?? a);
      for (const a of touched.values()) if (!nextAccounts.some((x) => x.id === a.id)) nextAccounts.push(a);
      await repos.personal.saveAccounts(nextAccounts);
      setAccounts(nextAccounts);
      await repos.personal.addTransactions(plan.toAdd);
      await repos.personal.deleteTransactions(plan.removeIds);
      const mine = new Set(household.transactions.filter((h) => h.ownerId === me.id).map((h) => h.id));
      await repos.household.deleteTransactions(plan.removeIds.filter((id) => mine.has(id)));
      await repos.household.addTransactions(pushToHousehold(plan.toAdd, household.transactions, me.id));
      const balances = latestBalances(parsed?.rows ?? [], (r) => (isMf ? mfAccountFor(r.institution ?? '').id : accountId))
        .filter((b) => !personal.balances.some((x) => x.accountId === b.accountId && x.date === b.date && x.balance === b.balance));
      await repos.personal.addBalances(balances);
      await repos.personal.addImportLog({
        fileName: loaded.fileName, at: now(), added: plan.toAdd.length, duplicates: plan.duplicates,
      });
      setMessage(`${loaded.fileName}: ${plan.toAdd.length}件を取り込みました`);
      finishFile();
      // The writes succeeded; if the reload fails the props are stale, so block further writes.
      if ((await props.onDone()) === false) setStale(true);
    } catch (e) {
      setError(`取り込みに失敗しました: ${e instanceof Error ? e.message : String(e)}`);
      setStale(true);
      // Some writes may have happened: reload so the next 取り込む plans against fresh data.
      if (wrote) await props.onDone().catch(() => undefined);
    } finally {
      setRunning(false);
    }
  };

  const addAccount = async (a: Account) => {
    const next = [...accounts, a];
    try {
      await repos.personal.saveAccounts(next);
      setAccounts(next);
      setAccountId(a.id);
    } catch (e) {
      setError(`口座を追加できませんでした: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const takeFiles = (list: FileList | File[] | null | undefined) => {
    const files = list ? Array.from(list) : [];
    if (files.length === 0) return;
    setMessage(null);
    setError(null);
    setQueue(files);
  };

  const canImport = !running && !stale && result !== null
    && (result.plan.toAdd.length + result.plan.removeIds.length > 0 || result.accountsChanged
      || result.plan.newCutoverDate !== null);

  return (
    <section onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); takeFiles(e.dataTransfer?.files); }}>
      <h2>取り込み</h2>
      <label class="dropzone">ファイルを選ぶ
        <input type="file" accept=".csv,text/csv" multiple
          onChange={(e) => { const i = e.target as HTMLInputElement; takeFiles(i.files); }} />
      </label>
      {error !== null && <p role="alert">{error}</p>}
      {message !== null && <p role="status">{message}</p>}
      {stale && <StaleNotice onReload={props.onDone} />}
      {queue.length > 1 && <p>残り {queue.length - 1} ファイル</p>}
      {loaded && (
        <div class="stack-col">
          <h3>{loaded.fileName}</h3>
          {loaded.sec && (
            <SecImport key={loaded.fileName} fileName={loaded.fileName} sec={loaded.sec} me={me} personal={personal}
              accounts={accounts} setAccounts={setAccounts} repo={repos.personal} now={now}
              stale={stale} setStale={setStale} setError={setError} setMessage={setMessage}
              onFinish={finishFile} onDone={props.onDone} />
          )}
          {!loaded.sec && !def && building && (
            <MappingBuilder rows={loaded.rows} existing={personal.definitions}
              onSaved={(d) => void saveDefinition(d)} onCancel={() => setBuilding(false)} />
          )}
          {!loaded.sec && !def && !building && (
            <div class="stack-col">
              <p>形式を判定できませんでした。</p>
              <select aria-label="取り込み形式" value={defId} onChange={(e) => setDefId((e.target as HTMLSelectElement).value)}>
                <option value="">形式を選んでください</option>
                {definitions.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <button type="button" disabled={stale} onClick={() => setBuilding(true)}>列を自分で対応付ける</button>
            </div>
          )}
          {!loaded.sec && def && <p>形式: {def.name}</p>}
          {def && !isMf && defAccounts.length === 0 && (
            <AddAccountForm def={def} me={me} members={household.members} onAdd={(a) => void addAccount(a)} />
          )}
          {def && !isMf && defAccounts.length > 1 && (
            <label>口座
              <select value={accountId} onChange={(e) => setAccountId((e.target as HTMLSelectElement).value)}>
                <option value="">選んでください</option>
                {defAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          )}
          {def && !isMf && defAccounts.length === 1 && <p>口座: {defAccounts[0].name}</p>}
          {isMf && (
            <MfMapping
              institutions={institutions} accounts={myAccounts} choiceFor={choiceFor}
              typeFor={(i) => draftFor(i).type}
              onChoose={(i, v) => setMapping({ ...mapping, [i]: v })}
              onType={(i, type) => setDrafts({ ...drafts, [i]: { ...draftFor(i), type } })}
              fromMonth={fromMonth} onMonth={setFromMonth}
            />
          )}
          {result && <Preview plan={result.plan} />}
          {!loaded.sec && (
            <div class="row">
              {def && (
                <button type="button" class="primary" disabled={!canImport} onClick={() => void commit()}>取り込む</button>
              )}
              <button type="button" disabled={running} onClick={finishFile}>このファイルをやめる</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
