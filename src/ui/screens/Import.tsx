import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Account, AccountType, ImportDefinition, Member, ParsedRow } from '../../domain/types';
import { classify } from '../../domain/classify';
import { BUILTIN_DEFINITIONS, MF_DEFINITION } from '../../import/builtin';
import { parseCsv } from '../../import/csv';
import { decodeBytes } from '../../import/decode';
import { applyDefinition } from '../../import/definition';
import { detectDefinition } from '../../import/detect';
import { planImport, type ImportPlan } from '../../import/plan';
import type { HouseholdData, HouseholdRepo, PersonalData, PersonalRepo } from '../../store/repo';
import { pushToHousehold } from '../../store/sync';

export interface ImportProps {
  me: Member;
  personal: PersonalData;
  household: HouseholdData;
  repos: { personal: PersonalRepo; household: HouseholdRepo };
  now: () => string;
  onDone: () => Promise<void>;
  onNeedMapping?: (rows: string[][]) => void;
}

const TYPE_LABELS: Record<AccountType, string> = {
  card: 'カード', bank: '銀行', emoney: '電子マネー', securities: '証券', cash: '現金',
};
const NEW_ACCOUNT = '__new__';

function newAccountId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return 'a_' + Array.from(bytes, (b) => (b % 36).toString(36)).join('');
}

function TypeSelect({ value, onChange, label }: { value: AccountType; onChange: (t: AccountType) => void; label: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange((e.target as HTMLSelectElement).value as AccountType)}>
      {(Object.keys(TYPE_LABELS) as AccountType[]).map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
    </select>
  );
}

function AddAccountForm({ def, me, members, onAdd }: {
  def: ImportDefinition; me: Member; members: Member[]; onAdd: (a: Account) => void;
}) {
  const [name, setName] = useState(def.name);
  const [type, setType] = useState<AccountType>(def.accountType);
  const [holder, setHolder] = useState(me.id);
  return (
    <div>
      <p>この形式の口座がありません。</p>
      <label>名前 <input value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label>
      <label>種類 <TypeSelect label="種類" value={type} onChange={setType} /></label>
      {type === 'card' && (
        <label>本会員
          <select value={holder} onChange={(e) => setHolder((e.target as HTMLSelectElement).value)}>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
      )}
      <button type="button" disabled={name.trim() === ''} onClick={() => onAdd({
        id: newAccountId(), name: name.trim(), type, ownerId: me.id, definitionId: def.id,
        primaryHolderId: type === 'card' ? holder : me.id, cutoverDate: '', mfAliases: [],
      })}>口座を追加</button>
    </div>
  );
}

interface Loaded { fileName: string; rows: string[][] }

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
  const [accounts, setAccounts] = useState<Account[]>(personal.accounts);
  const [defId, setDefId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, { name: string; type: AccountType }>>({});
  const [fromMonth, setFromMonth] = useState(now().slice(0, 7));
  const newIds = useRef<Record<string, string>>({});

  useEffect(() => { setAccounts(personal.accounts); }, [personal.accounts]);

  const definitions = useMemo(() => [...BUILTIN_DEFINITIONS, ...personal.definitions], [personal.definitions]);
  const head = queue[0];

  useEffect(() => {
    setLoaded(null);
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
        setError(null);
        setLoaded({ fileName: head.name, rows });
        setDefId(detectDefinition(rows, definitions)?.id ?? '');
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
  const myAccounts = accounts.filter((a) => a.ownerId === me.id);
  const defAccounts = def ? myAccounts.filter((a) => a.definitionId === def.id) : [];

  useEffect(() => {
    if (!def || isMf) return;
    if (!defAccounts.some((a) => a.id === accountId)) setAccountId(defAccounts.length === 1 ? defAccounts[0].id : '');
  }, [def, isMf, accounts]);

  const groups = useMemo(() => {
    const m = new Map<string, ParsedRow[]>();
    if (parsed && isMf) for (const r of parsed.rows) m.set(r.institution ?? '', [...(m.get(r.institution ?? '') ?? []), r]);
    return m;
  }, [parsed, isMf]);

  // Per-institution choice: explicit selection, else an account that already lists the alias, else "new".
  const choiceFor = (inst: string): string =>
    mapping[inst] ?? myAccounts.find((a) => a.mfAliases.includes(inst))?.id ?? NEW_ACCOUNT;
  const draftFor = (inst: string) => drafts[inst] ?? { name: inst || 'マネーフォワードME', type: 'bank' as AccountType };
  const mfAccountFor = (inst: string): Account => {
    const c = choiceFor(inst);
    const existing = myAccounts.find((a) => a.id === c);
    if (existing) return existing.mfAliases.includes(inst) ? existing : { ...existing, mfAliases: [...existing.mfAliases, inst] };
    const d = draftFor(inst);
    newIds.current[inst] ??= newAccountId();
    return {
      id: newIds.current[inst], name: d.name, type: d.type, ownerId: me.id, definitionId: MF_DEFINITION.id,
      primaryHolderId: me.id, cutoverDate: '', mfAliases: [inst],
    };
  };

  const result = useMemo(() => {
    if (!loaded || !def || !parsed) return null;
    const classifyFn = (t: Parameters<typeof classify>[0]) => classify(t, household.rules);
    const base = { definition: def, memberId: me.id, existing: personal.transactions, classifyFn, now: now(), fileName: loaded.fileName };
    const parts: { account: Account; plan: ImportPlan }[] = [];
    if (isMf) {
      for (const [inst, rows] of groups) {
        const account = mfAccountFor(inst);
        parts.push({ account, plan: planImport(rows, [], { ...base, account, householdFromMonth: fromMonth }) });
      }
      const sum = parts.map((p) => p.plan);
      const skipped = parsed.skipped;
      const dates = sum.flatMap((p) => (p.period ? [p.period.from, p.period.to] : [])).sort();
      return {
        parts,
        total: {
          toAdd: sum.flatMap((p) => p.toAdd), duplicates: sum.reduce((n, p) => n + p.duplicates, 0),
          outOfRange: sum.reduce((n, p) => n + p.outOfRange, 0), skippedRows: skipped,
          unclassified: sum.reduce((n, p) => n + p.unclassified, 0), removeIds: sum.flatMap((p) => p.removeIds),
          newCutoverDate: null, period: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null,
        } as ImportPlan,
      };
    }
    const account = defAccounts.find((a) => a.id === accountId);
    if (!account) return null;
    const plan = planImport(parsed.rows, parsed.skipped, { ...base, account });
    return { parts: [{ account, plan }], total: plan };
  }, [loaded, def, parsed, accountId, accounts, mapping, drafts, fromMonth, personal.transactions, household.rules]);

  const finishFile = () => { setQueue((q) => q.slice(1)); };

  const commit = async () => {
    if (!result || !loaded || running) return;
    setRunning(true);
    setError(null);
    try {
      const { parts, total } = result;
      await repos.personal.addTransactions(total.toAdd);
      await repos.personal.deleteTransactions(total.removeIds);
      const inHousehold = new Set(household.transactions.map((h) => h.id));
      await repos.household.deleteTransactions(total.removeIds.filter((id) => inHousehold.has(id)));
      const touched = new Map(parts.map((p) => [p.account.id, { ...p.account, cutoverDate: p.plan.newCutoverDate ?? p.account.cutoverDate }]));
      const nextAccounts = accounts.map((a) => touched.get(a.id) ?? a);
      for (const a of touched.values()) if (!nextAccounts.some((x) => x.id === a.id)) nextAccounts.push(a);
      await repos.personal.saveAccounts(nextAccounts);
      setAccounts(nextAccounts);
      await repos.household.addTransactions(pushToHousehold(total.toAdd, household.transactions, me.id));
      await repos.personal.addImportLog({
        fileName: loaded.fileName, at: now(), added: total.toAdd.length, duplicates: total.duplicates,
      });
      setMessage(`${loaded.fileName}: ${total.toAdd.length}件を取り込みました`);
      finishFile();
      await props.onDone();
    } catch (e) {
      setError(`取り込みに失敗しました: ${e instanceof Error ? e.message : String(e)}`);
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

  const canImport = !running && result !== null && result.total.toAdd.length + result.total.removeIds.length > 0;

  return (
    <section onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); takeFiles(e.dataTransfer?.files); }}>
      <h2>取り込み</h2>
      <label>ファイルを選ぶ
        <input type="file" accept=".csv,text/csv" multiple
          onChange={(e) => { const i = e.target as HTMLInputElement; takeFiles(i.files); }} />
      </label>
      {error !== null && <p role="alert">{error}</p>}
      {message !== null && <p role="status">{message}</p>}
      {queue.length > 1 && <p>残り {queue.length - 1} ファイル</p>}
      {loaded && (
        <div>
          <h3>{loaded.fileName}</h3>
          {!def && (
            <div>
              <p>形式を判定できませんでした。</p>
              <select aria-label="取り込み形式" value={defId} onChange={(e) => setDefId((e.target as HTMLSelectElement).value)}>
                <option value="">形式を選んでください</option>
                {definitions.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              {props.onNeedMapping && (
                <button type="button" onClick={() => props.onNeedMapping?.(loaded.rows)}>列を自分で対応付ける</button>
              )}
            </div>
          )}
          {def && <p>形式: {def.name}</p>}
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
            <div>
              <table>
                <thead><tr><th>保有金融機関</th><th>口座</th></tr></thead>
                <tbody>
                  {[...groups.keys()].map((inst) => (
                    <tr key={inst}>
                      <td>{inst || '（不明）'}</td>
                      <td>
                        <select aria-label={`${inst}の口座`} value={choiceFor(inst)}
                          onChange={(e) => setMapping({ ...mapping, [inst]: (e.target as HTMLSelectElement).value })}>
                          {myAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                          <option value={NEW_ACCOUNT}>新しい口座として追加</option>
                        </select>
                        {choiceFor(inst) === NEW_ACCOUNT && (
                          <TypeSelect label={`${inst}の種類`} value={draftFor(inst).type}
                            onChange={(type) => setDrafts({ ...drafts, [inst]: { ...draftFor(inst), type } })} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <label>家計に載せる開始月
                <input type="month" value={fromMonth} onInput={(e) => setFromMonth((e.target as HTMLInputElement).value)} />
              </label>
            </div>
          )}
          {result && <Preview plan={result.total} />}
          {def && (
            <button type="button" disabled={!canImport} onClick={() => void commit()}>取り込む</button>
          )}
          <button type="button" disabled={running} onClick={finishFile}>このファイルをやめる</button>
        </div>
      )}
    </section>
  );
}
