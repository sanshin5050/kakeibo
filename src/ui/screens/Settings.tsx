import { useEffect, useState } from 'preact/hooks';
import { randomId } from '../../domain/ids';
import { localDate } from '../../domain/time';
import type { Account, AccountType, Budget, CategoryMajor, Group, Kind, Member, Rule } from '../../domain/types';
import { BUILTIN_DEFINITIONS } from '../../import/builtin';
import type { HouseholdData, HouseholdRepo, PersonalData, PersonalRepo } from '../../store/repo';
import { CategoryPicker } from '../components/CategoryPicker';
import { TypeSelect } from '../components/MfMapping';

export interface SettingsProps {
  me: Member;
  personal: PersonalData;
  household: HouseholdData;
  repos: { personal: PersonalRepo; household: HouseholdRepo };
  share: (email: string) => Promise<void>;
  now: () => string;
  onDone: () => Promise<void>;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+$/;
const DRIVE_NOTE = 'Googleドライブの共有は自動では解除されません。必要ならドライブで共有を解除してください';
const KIND_LABELS: Record<Kind, string> = { expense: '支出', income: '収入', transfer: '振替' };

function shiftMonth(m: string, d: number): string {
  const idx = Number(m.slice(0, 4)) * 12 + (Number(m.slice(5, 7)) - 1) + d;
  return `${String(Math.floor(idx / 12)).padStart(4, '0')}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

const val = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value;

interface Ctl { busy: boolean; run: (fn: () => Promise<void>) => Promise<void>; fail: (msg: string) => void; info: (msg: string) => void }

export function Settings({ me, personal, household, repos, share, now, onDone }: SettingsProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const { members, groups, categories, budgets, rules } = household;
  const isRep = (household.settings.ownerMemberId ?? members[0]?.id) === me.id;

  async function run(fn: () => Promise<void>) {
    setError(null);
    setNote(null);
    setBusy(true);
    try {
      await fn();
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  const ctl: Ctl = { busy, run, fail: (m) => { setError(m); setNote(null); }, info: (m) => { setError(null); setNote(m); } };

  return (
    <div>
      {error !== null && <p role="alert">{error}</p>}
      {note !== null && <p>{note}</p>}
      <AccountsSection me={me} personal={personal} members={members} repos={repos} ctl={ctl} />
      <MembersSection me={me} members={members} groups={groups} isRep={isRep} repos={repos} share={share} ctl={ctl}
        onRemoved={() => setNote(DRIVE_NOTE)} />
      <GroupsSection groups={groups} repos={repos} ctl={ctl} />
      <CategoriesSection household={household} repos={repos} ctl={ctl} />
      <BudgetSection month0={localDate(now()).slice(0, 7)} groups={groups} budgets={budgets} repos={repos} ctl={ctl} />
      <RulesSection rules={rules} categories={categories} accounts={personal.accounts} repos={repos} ctl={ctl} />
      <DefinitionsSection personal={personal} repos={repos} ctl={ctl} />
    </div>
  );
}

function AccountsSection({ me, personal, members, repos, ctl }: {
  me: Member; personal: PersonalData; members: Member[]; repos: SettingsProps['repos']; ctl: Ctl;
}) {
  const blank = { name: '', type: 'bank' as AccountType, definitionId: '', primaryHolderId: me.id, cutoverDate: '' };
  const [editing, setEditing] = useState<string | null>(null);
  const [f, setF] = useState(blank);
  const defs = [...BUILTIN_DEFINITIONS, ...personal.definitions.filter((d) => !BUILTIN_DEFINITIONS.some((b) => b.id === d.id))];

  function edit(a: Account) {
    setEditing(a.id);
    setF({ name: a.name, type: a.type, definitionId: a.definitionId, primaryHolderId: a.primaryHolderId, cutoverDate: a.cutoverDate });
  }
  function submit() {
    if (f.name.trim() === '') { ctl.fail('名前を入力してください'); return; }
    const fields = { name: f.name.trim(), type: f.type, definitionId: f.definitionId, primaryHolderId: f.primaryHolderId, cutoverDate: f.cutoverDate };
    const next: Account[] = editing === null
      ? [...personal.accounts, { id: randomId('a_'), ownerId: me.id, mfAliases: [], ...fields }]
      : personal.accounts.map((a) => (a.id === editing ? { ...a, ...fields } : a));
    void ctl.run(async () => {
      await repos.personal.saveAccounts(next);
      setEditing(null);
      setF(blank);
    });
  }

  return (
    <section>
      <h2>口座</h2>
      <ul>
        {personal.accounts.map((a) => (
          <li key={a.id}>
            {a.name}
            {a.mfAliases.length > 0 && <span>（MF: {a.mfAliases.join('、')}）</span>}{' '}
            <button type="button" disabled={ctl.busy} onClick={() => edit(a)}>編集</button>
          </li>
        ))}
      </ul>
      <label>名前 <input value={f.name} disabled={ctl.busy} onInput={(e) => setF({ ...f, name: val(e) })} /></label>
      <label>種類 <TypeSelect label="種類" value={f.type} onChange={(t) => setF({ ...f, type: t })} /></label>
      <label>取込定義{' '}
        <select value={f.definitionId} disabled={ctl.busy} onChange={(e) => setF({ ...f, definitionId: val(e) })}>
          <option value="">なし</option>
          {defs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <label>本会員{' '}
        <select value={f.primaryHolderId} disabled={ctl.busy} onChange={(e) => setF({ ...f, primaryHolderId: val(e) })}>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </label>
      <label>切替日 <input type="date" value={f.cutoverDate} disabled={ctl.busy} onInput={(e) => setF({ ...f, cutoverDate: val(e) })} /></label>
      <button type="button" disabled={ctl.busy} onClick={submit}>{editing === null ? '追加' : '保存'}</button>
      {editing !== null && (
        <button type="button" disabled={ctl.busy} onClick={() => { setEditing(null); setF(blank); }}>やめる</button>
      )}
    </section>
  );
}

function GroupSelect({ label, value, groups, disabled, onChange }: {
  label: string; value: string; groups: Group[]; disabled: boolean; onChange: (v: string) => void;
}) {
  return (
    <select aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(val(e))}>
      {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
    </select>
  );
}

function MembersSection({ me, members, groups, isRep, repos, share, ctl, onRemoved }: {
  me: Member; members: Member[]; groups: Group[]; isRep: boolean; repos: SettingsProps['repos'];
  share: SettingsProps['share']; ctl: Ctl; onRemoved: () => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [groupId, setGroupId] = useState(groups[0]?.id ?? '');
  const [confirming, setConfirming] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, { name: string; groupId: string }>>({});
  const draftOf = (m: Member) => drafts[m.id] ?? { name: m.name, groupId: m.groupId };
  const groupName = (id: string) => groups.find((g) => g.id === id)?.name ?? '';

  function add() {
    const addr = email.trim();
    if (name.trim() === '') { ctl.fail('表示名を入力してください'); return; }
    if (!EMAIL_RE.test(addr)) { ctl.fail('メールアドレスの形式が正しくありません'); return; }
    if (members.some((m) => m.email.toLowerCase() === addr.toLowerCase())) {
      ctl.fail('このメールアドレスはすでにメンバーです');
      return;
    }
    void ctl.run(async () => {
      await share(addr);
      await repos.household.saveMembers([...members, { id: randomId('m_'), name: name.trim(), email: addr, groupId }]);
      setName('');
      setEmail('');
    });
  }
  function saveEdit(m: Member) {
    const d = draftOf(m);
    if (d.name.trim() === '') { ctl.fail('表示名を入力してください'); return; }
    void ctl.run(async () => {
      await repos.household.saveMembers(members.map((x) => (x.id === m.id ? { ...x, name: d.name.trim(), groupId: d.groupId } : x)));
    });
  }
  function remove(m: Member) {
    void ctl.run(async () => {
      await repos.household.saveMembers(members.filter((x) => x.id !== m.id));
      setConfirming(null);
      onRemoved();
    });
  }

  return (
    <section>
      <h2>メンバー</h2>
      <ul>
        {members.map((m) => (
          <li key={m.id}>
            {isRep ? (
              <>
                <input aria-label={`${m.name}の表示名`} value={draftOf(m).name} disabled={ctl.busy}
                  onInput={(e) => setDrafts({ ...drafts, [m.id]: { ...draftOf(m), name: val(e) } })} />
                <span>{m.email}</span>
                <GroupSelect label={`${m.name}の担当グループ`} value={draftOf(m).groupId} groups={groups} disabled={ctl.busy}
                  onChange={(v) => setDrafts({ ...drafts, [m.id]: { ...draftOf(m), groupId: v } })} />
                <button type="button" disabled={ctl.busy} onClick={() => saveEdit(m)}>保存</button>{' '}
                <button type="button" disabled={ctl.busy || m.id === me.id || members.length <= 1}
                  onClick={() => setConfirming(m.id)}>外す</button>
                {confirming === m.id && (
                  <button type="button" disabled={ctl.busy} onClick={() => remove(m)}>本当に外す</button>
                )}
              </>
            ) : (
              <span>{m.name} {m.email} {groupName(m.groupId)}</span>
            )}
          </li>
        ))}
      </ul>
      {isRep ? (
        <div>
          <label>表示名 <input value={name} disabled={ctl.busy} onInput={(e) => setName(val(e))} /></label>
          <label>メールアドレス <input type="email" value={email} disabled={ctl.busy} onInput={(e) => setEmail(val(e))} /></label>
          <label>担当グループ <GroupSelect label="担当グループ" value={groupId} groups={groups} disabled={ctl.busy} onChange={setGroupId} /></label>
          <button type="button" disabled={ctl.busy} onClick={add}>追加</button>
        </div>
      ) : (
        <p>メンバーの変更は家計の代表だけができます</p>
      )}
    </section>
  );
}

function GroupsSection({ groups, repos, ctl }: { groups: Group[]; repos: SettingsProps['repos']; ctl: Ctl }) {
  const [name, setName] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  function rename(g: Group) {
    const n = (drafts[g.id] ?? g.name).trim();
    if (n === '') { ctl.fail('名前を入力してください'); return; }
    void ctl.run(() => repos.household.saveGroups(groups.map((x) => (x.id === g.id ? { ...x, name: n } : x))));
  }
  function add() {
    if (name.trim() === '') { ctl.fail('名前を入力してください'); return; }
    void ctl.run(async () => {
      await repos.household.saveGroups([...groups, { id: randomId('g_'), name: name.trim() }]);
      setName('');
    });
  }
  return (
    <section>
      <h2>担当グループ</h2>
      <ul>
        {groups.map((g) => (
          <li key={g.id}>
            <input aria-label={`${g.name}の名前`} value={drafts[g.id] ?? g.name} disabled={ctl.busy}
              onInput={(e) => setDrafts({ ...drafts, [g.id]: val(e) })} />
            <button type="button" disabled={ctl.busy} onClick={() => rename(g)}>名前を変更</button>
          </li>
        ))}
      </ul>
      <label>新しいグループ名 <input value={name} disabled={ctl.busy} onInput={(e) => setName(val(e))} /></label>
      <button type="button" disabled={ctl.busy} onClick={add}>追加</button>
    </section>
  );
}

function CategoriesSection({ household, repos, ctl }: { household: HouseholdData; repos: SettingsProps['repos']; ctl: Ctl }) {
  const { groups, categories } = household;
  const defaultGroupId = household.settings.defaultGroupId ?? '';
  const defaultName = groups.find((g) => g.id === defaultGroupId)?.name ?? '';
  const [minorDrafts, setMinorDrafts] = useState<Record<string, string>>({});
  const update = (major: string, patch: Partial<CategoryMajor>) =>
    ctl.run(() => repos.household.saveCategories(categories.map((c) => (c.major === major ? { ...c, ...patch } : c))));
  function addMinor(c: CategoryMajor) {
    const m = (minorDrafts[c.major] ?? '').trim();
    if (m === '') { ctl.fail('中項目を入力してください'); return; }
    if (c.minors.includes(m)) { ctl.fail('その中項目はすでにあります'); return; }
    void update(c.major, { minors: [...c.minors, m] }).then(() => setMinorDrafts((d) => ({ ...d, [c.major]: '' })));
  }
  return (
    <section>
      <h2>費目</h2>
      <label>既定の担当グループ{' '}
        <GroupSelect label="既定の担当グループ" value={defaultGroupId} groups={groups} disabled={ctl.busy}
          onChange={(v) => void ctl.run(() => repos.household.saveSettings({ defaultGroupId: v }))} />
      </label>
      <ul>
        {categories.map((c) => (
          <li key={c.major}>
            <strong>{c.major}</strong>{' '}
            <select aria-label={`${c.major}の担当グループ`} value={c.groupId} disabled={ctl.busy}
              onChange={(e) => void update(c.major, { groupId: val(e) })}>
              <option value="">{`既定（${defaultName}）`}</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
            <span> {c.minors.join('、')}</span>
            <input aria-label={`${c.major}の中項目`} value={minorDrafts[c.major] ?? ''} disabled={ctl.busy}
              onInput={(e) => setMinorDrafts({ ...minorDrafts, [c.major]: val(e) })} />
            <button type="button" disabled={ctl.busy} onClick={() => addMinor(c)}>中項目を追加</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function BudgetSection({ month0, groups, budgets, repos, ctl }: {
  month0: string; groups: Group[]; budgets: Budget[]; repos: SettingsProps['repos']; ctl: Ctl;
}) {
  const [month, setMonth] = useState(month0);
  const fromBudgets = () => Object.fromEntries(groups.map((g) => [
    g.id, String(budgets.find((b) => b.month === month && b.major === '' && b.groupId === g.id)?.amount ?? ''),
  ]));
  const [draft, setDraft] = useState<Record<string, string>>(fromBudgets);
  useEffect(() => setDraft(fromBudgets()), [month, budgets, groups]);
  const others = (m: string) => budgets.filter((b) => !(b.month === m && b.major === ''));

  function save() {
    const rows: Budget[] = [];
    for (const g of groups) {
      const t = (draft[g.id] ?? '').trim();
      if (t === '') continue;
      if (!/^\d+$/.test(t)) { ctl.fail(`${g.name}の予算は0以上の整数で入力してください`); return; }
      rows.push({ month, groupId: g.id, amount: Number(t), major: '' });
    }
    void ctl.run(() => repos.household.saveBudgets([...others(month), ...rows]));
  }
  function copyLast() {
    const prev = budgets.filter((b) => b.month === shiftMonth(month, -1) && b.major === '');
    if (prev.length === 0) { ctl.info('先月の予算がありません'); return; }
    void ctl.run(() => repos.household.saveBudgets([...others(month), ...prev.map((b) => ({ ...b, month }))]));
  }

  return (
    <section>
      <h2>予算</h2>
      <div>
        <button type="button" disabled={ctl.busy} onClick={() => setMonth(shiftMonth(month, -1))}>前の月</button>
        <strong>{month}</strong>
        <button type="button" disabled={ctl.busy} onClick={() => setMonth(shiftMonth(month, 1))}>次の月</button>
      </div>
      {groups.map((g) => (
        <label key={g.id}>{g.name}{' '}
          <input type="number" min="0" step="1" aria-label={`${g.name}の予算`} value={draft[g.id] ?? ''} disabled={ctl.busy}
            onInput={(e) => setDraft({ ...draft, [g.id]: val(e) })} />
        </label>
      ))}
      <button type="button" disabled={ctl.busy} onClick={save}>保存</button>
      <button type="button" disabled={ctl.busy} onClick={copyLast}>先月と同じ</button>
    </section>
  );
}

function RulesSection({ rules, categories, accounts, repos, ctl }: {
  rules: Rule[]; categories: CategoryMajor[]; accounts: Account[]; repos: SettingsProps['repos']; ctl: Ctl;
}) {
  const [keyword, setKeyword] = useState('');
  const [match, setMatch] = useState<Rule['match']>('contains');
  const [accountId, setAccountId] = useState('');
  const [cat, setCat] = useState({ major: categories[0]?.major ?? '未分類', minor: '' });
  const [kind, setKind] = useState<Kind | ''>('');
  const [exclude, setExclude] = useState(false);
  const sorted = rules.map((r, i) => ({ r, i })).sort((a, b) => a.r.priority - b.r.priority || a.i - b.i).map((x) => x.r);
  const accountName = (id: string) => (id === '' ? 'すべて' : accounts.find((a) => a.id === id)?.name ?? id);

  function move(idx: number, d: -1 | 1) {
    const j = idx + d;
    if (j < 0 || j >= sorted.length) return;
    let list = sorted;
    if (list[idx].priority === list[j].priority) list = list.map((r, k) => ({ ...r, priority: (k + 1) * 10 }));
    const a = list[idx], b = list[j];
    list = list.map((r, k) => (k === idx ? { ...r, priority: b.priority } : k === j ? { ...r, priority: a.priority } : r));
    void ctl.run(() => repos.household.saveRules(list));
  }
  function add() {
    if (keyword.trim() === '') { ctl.fail('キーワードを入力してください'); return; }
    const priority = rules.length === 0 ? 100 : Math.max(...rules.map((r) => r.priority)) + 10;
    const rule: Rule = {
      priority, match, keyword: keyword.trim(), accountId, major: cat.major, minor: cat.minor, kind, excludeFromHousehold: exclude,
    };
    void ctl.run(async () => {
      await repos.household.saveRules([...rules, rule]);
      setKeyword('');
    });
  }

  return (
    <section>
      <h2>分類ルール</h2>
      <ul>
        {sorted.map((r, i) => (
          <li key={`${r.priority}-${r.keyword}-${i}`}>
            {r.keyword}{r.match === 'contains' ? 'を含む' : 'と一致'} / {accountName(r.accountId)} / {r.major}{r.minor !== '' ? `（${r.minor}）` : ''}
            {r.kind !== '' && ` / ${KIND_LABELS[r.kind]}`}
            {r.excludeFromHousehold && ' / 家計に載せない'}{' '}
            <button type="button" disabled={ctl.busy || i === 0} onClick={() => move(i, -1)}>上へ</button>
            <button type="button" disabled={ctl.busy || i === sorted.length - 1} onClick={() => move(i, 1)}>下へ</button>
            <button type="button" disabled={ctl.busy}
              onClick={() => void ctl.run(() => repos.household.saveRules(sorted.filter((_, k) => k !== i)))}>削除</button>
          </li>
        ))}
      </ul>
      <label>キーワード <input value={keyword} disabled={ctl.busy} onInput={(e) => setKeyword(val(e))} /></label>
      <select aria-label="一致の方法" value={match} disabled={ctl.busy} onChange={(e) => setMatch(val(e) as Rule['match'])}>
        <option value="contains">を含む</option>
        <option value="equals">と一致</option>
      </select>
      <select aria-label="口座" value={accountId} disabled={ctl.busy} onChange={(e) => setAccountId(val(e))}>
        <option value="">すべて</option>
        {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
      <CategoryPicker categories={categories} value={cat} onChange={setCat} disabled={ctl.busy} immediate />
      <select aria-label="種別" value={kind} disabled={ctl.busy} onChange={(e) => setKind(val(e) as Kind | '')}>
        <option value="">変えない</option>
        {(Object.keys(KIND_LABELS) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
      </select>
      <label>
        <input type="checkbox" checked={exclude} disabled={ctl.busy} onChange={(e) => setExclude((e.target as HTMLInputElement).checked)} />
        家計に載せない
      </label>
      <button type="button" disabled={ctl.busy} onClick={add}>追加</button>
    </section>
  );
}

function DefinitionsSection({ personal, repos, ctl }: { personal: PersonalData; repos: SettingsProps['repos']; ctl: Ctl }) {
  const custom = personal.definitions.filter((d) => !d.builtin);
  function del(id: string) {
    if (personal.accounts.some((a) => a.definitionId === id)) { ctl.fail('この取込定義を使っている口座があります'); return; }
    void ctl.run(() => repos.personal.saveDefinitions(personal.definitions.filter((d) => d.id !== id)));
  }
  return (
    <section>
      <h2>独自の取込定義</h2>
      <ul>
        {custom.map((d) => (
          <li key={d.id}>
            {d.name}{' '}
            <button type="button" disabled={ctl.busy} onClick={() => del(d.id)}>削除</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
