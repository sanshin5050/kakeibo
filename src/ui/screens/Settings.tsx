import { useEffect, useState } from 'preact/hooks';
import { randomId } from '../../domain/ids';
import { localDate } from '../../domain/time';
import type { Account, AccountType, Budget, CategoryMajor, Group, Kind, Member, Rule } from '../../domain/types';
import { effectiveBudgets } from '../../domain/budget';
import { BUILTIN_DEFINITIONS } from '../../import/builtin';
import { RAKUTEN_SEC_ID, RAKUTEN_SEC_NAME } from '../../import/rakutenSec';
import { parseSharedIds } from '../../store/assetShare';
import type { HouseholdData, HouseholdRepo, PersonalData, PersonalRepo } from '../../store/repo';
import { CategoryPicker } from '../components/CategoryPicker';
import { TypeSelect } from '../components/MfMapping';
import { yen } from '../components/TxList';
import { inviteText } from '../invite';

export interface SettingsProps {
  me: Member;
  personal: PersonalData;
  household: HouseholdData;
  repos: { personal: PersonalRepo; household: HouseholdRepo };
  share: (email: string) => Promise<void>;
  /** Resolves false when the person had no permission to remove. */
  revoke: (email: string) => Promise<boolean>;
  inviteUrl: string;
  now: () => string;
  /** Resolves false when the reload failed; undefined counts as success. */
  onDone: () => Promise<boolean | void>;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+$/;
const KIND_LABELS: Record<Kind, string> = { expense: '支出', income: '収入', transfer: '振替' };

function shiftMonth(m: string, d: number): string {
  const idx = Number(m.slice(0, 4)) * 12 + (Number(m.slice(5, 7)) - 1) + d;
  return `${String(Math.floor(idx / 12)).padStart(4, '0')}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

const val = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value;

interface Ctl { busy: boolean; run: (fn: () => Promise<void>) => Promise<void>; fail: (msg: string) => void; info: (msg: string) => void }

export function Settings({ me, personal, household, repos, share, revoke, inviteUrl, now, onDone }: SettingsProps) {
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
      {note !== null && <p role="status">{note}</p>}
      <AccountsSection me={me} personal={personal} members={members} repos={repos} ctl={ctl} />
      <AssetShareSection me={me} personal={personal} members={members} repos={repos} ctl={ctl} />
      <MembersSection me={me} members={members} groups={groups} isRep={isRep} repos={repos} share={share} revoke={revoke} inviteUrl={inviteUrl}
        householdName={household.settings.householdName ?? ''} ctl={ctl} />
      <GroupsSection groups={groups} repos={repos} ctl={ctl} />
      <CategoriesSection household={household} repos={repos} ctl={ctl} />
      <BudgetSection month0={localDate(now()).slice(0, 7)} groups={groups} categories={categories}
        defaultGroupId={household.settings.defaultGroupId ?? ''} budgets={budgets} repos={repos} ctl={ctl} />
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
    const fields = { name: f.name.trim(), type: f.type, definitionId: f.definitionId, cutoverDate: f.cutoverDate };
    const holder = (ownerId: string) => (f.type === 'card' ? f.primaryHolderId : ownerId);
    void ctl.run(async () => {
      const fresh = (await repos.personal.load()).accounts;
      const next: Account[] = editing === null
        ? [...fresh, { id: randomId('a_'), ownerId: me.id, mfAliases: [], primaryHolderId: holder(me.id), ...fields }]
        : fresh.map((a) => (a.id === editing ? { ...a, ...fields, primaryHolderId: holder(a.ownerId) } : a));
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
          {/* Formats without a definition (securities balance) must survive an edit. */}
          {f.definitionId !== '' && !defs.some((d) => d.id === f.definitionId) && (
            <option value={f.definitionId}>{f.definitionId === RAKUTEN_SEC_ID ? RAKUTEN_SEC_NAME : f.definitionId}</option>
          )}
        </select>
      </label>
      {f.type === 'card' && (
        <label>本会員{' '}
          <select value={f.primaryHolderId} disabled={ctl.busy} onChange={(e) => setF({ ...f, primaryHolderId: val(e) })}>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
      )}
      <label>切替日 <input type="date" value={f.cutoverDate} disabled={ctl.busy} onInput={(e) => setF({ ...f, cutoverDate: val(e) })} /></label>
      <button type="button" disabled={ctl.busy} class="primary" onClick={submit}>{editing === null ? '追加' : '保存'}</button>
      {editing !== null && (
        <button type="button" disabled={ctl.busy} onClick={() => { setEditing(null); setF(blank); }}>やめる</button>
      )}
    </section>
  );
}

function AssetShareSection({ me, personal, members, repos, ctl }: {
  me: Member; personal: PersonalData; members: Member[]; repos: SettingsProps['repos']; ctl: Ctl;
}) {
  const own = personal.accounts.filter((a) => a.ownerId === me.id);
  const shared = new Set(parseSharedIds(personal.settings));
  const others = members.filter((m) => m.id !== me.id).map((m) => m.name);
  function toggle(id: string, on: boolean) {
    void ctl.run(async () => {
      // Read the list fresh: the one on screen may be older than the file.
      const ids = new Set(parseSharedIds((await repos.personal.load()).settings));
      if (on) ids.add(id); else ids.delete(id);
      await repos.personal.saveSettings({ sharedAccountIds: JSON.stringify([...ids]) });
      // The reload after this (ctl.run) copies or removes the balances in the household file.
    });
  }
  return (
    <section>
      <h2>資産の共有</h2>
      <p>
        オンにした口座の残高と、これまでの推移が、この家計の全員{others.length > 0 ? `（${others.join('、')}）` : ''}に見えます。
        収入や明細は見えません。初期設定はすべてオフです。
      </p>
      <p class="muted">オフにすると共有用の写しは消えますが、Google スプレッドシートの変更履歴には、前の内容が残る可能性があります。</p>
      {own.length === 0 && <p class="muted">共有できる口座がありません</p>}
      <ul>
        {own.map((a) => (
          <li key={a.id}>
            <label>
              <input type="checkbox" checked={shared.has(a.id)} disabled={ctl.busy}
                onChange={(e) => toggle(a.id, (e.target as HTMLInputElement).checked)} />
              {' '}{a.name}
            </label>
          </li>
        ))}
      </ul>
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

function MembersSection({ me, members, groups, isRep, repos, share, revoke, inviteUrl, householdName, ctl }: {
  me: Member; members: Member[]; groups: Group[]; isRep: boolean; repos: SettingsProps['repos'];
  share: SettingsProps['share']; revoke: SettingsProps['revoke']; inviteUrl: string; householdName: string; ctl: Ctl;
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
      // Both loads below come from the last reload (the store's read cache), so the guards are only as fresh as that.
      const before = (await repos.household.load()).members;
      if (before.some((m) => m.email.toLowerCase() === addr.toLowerCase())) throw new Error('このメールアドレスはすでにメンバーです');
      await share(addr);
      const fresh = (await repos.household.load()).members;
      await repos.household.saveMembers([...fresh, { id: randomId('m_'), name: name.trim(), email: addr, groupId, joinedAt: '' }]);
      setName('');
      setEmail('');
    });
  }
  function saveEdit(m: Member) {
    const d = draftOf(m);
    if (d.name.trim() === '') { ctl.fail('表示名を入力してください'); return; }
    void ctl.run(async () => {
      const fresh = (await repos.household.load()).members;
      await repos.household.saveMembers(fresh.map((x) => (x.id === m.id ? { ...x, name: d.name.trim(), groupId: d.groupId } : x)));
    });
  }
  function remove(m: Member) {
    void ctl.run(async () => {
      const fresh = (await repos.household.load()).members;
      if (fresh.length <= 1) throw new Error('最後のメンバーは外せません');
      await repos.household.saveMembers(fresh.filter((x) => x.id !== m.id));
      setConfirming(null);
      const notes: string[] = [];
      // Their shared balances go too. If this fails the removal still stands; say so.
      try {
        const h = await repos.household.load();
        await repos.household.deleteSharedBalances(h.sharedBalances.filter((b) => b.ownerId === m.id).map((b) => b.id));
        await repos.household.deleteSharedAccounts(h.sharedAccounts.filter((a) => a.ownerId === m.id).map((a) => a.id));
      } catch {
        notes.push(`メンバーから外しましたが、${m.name}さんが共有していた残高を家計ファイルから消せませんでした。Google スプレッドシートの「共有残高」「共有口座」シートから ${m.name}さんの行を消してください`);
      }
      try {
        if (!(await revoke(m.email))) {
          notes.push(`メンバーから外しました。ファイルの共有が見つからなかったので、Google ドライブで共有に ${m.email} の人が残っていないか確認してください`);
        }
      } catch {
        notes.push(`メンバーから外しましたが、ファイルの共有を解除できませんでした。Google ドライブで、このファイルの共有から ${m.email} を外してください`);
      }
      if (notes.length > 0) ctl.fail(notes.join('\n'));
    });
  }
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const textFor = (m: Member) => inviteText(householdName, m.email, inviteUrl);
  async function copyInvite(m: Member) {
    try {
      await navigator.clipboard.writeText(textFor(m));
      ctl.info('コピーしました');
    } catch {
      ctl.fail('コピーできませんでした');
    }
  }
  async function sendInvite(m: Member) {
    try {
      await navigator.share({ text: textFor(m) });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) ctl.fail('送れませんでした。招待文をコピーして送ってください');
    }
  }
  function reshare(m: Member) {
    void ctl.run(async () => {
      await share(m.email);
      ctl.info('共有し直しました');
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
                <MemberBadge m={m} />
                <input aria-label={`${m.name}の表示名`} value={draftOf(m).name} disabled={ctl.busy}
                  onInput={(e) => setDrafts({ ...drafts, [m.id]: { ...draftOf(m), name: val(e) } })} />
                <span>{m.email}</span>
                <GroupSelect label={`${m.name}の担当グループ`} value={draftOf(m).groupId} groups={groups} disabled={ctl.busy}
                  onChange={(v) => setDrafts({ ...drafts, [m.id]: { ...draftOf(m), groupId: v } })} />
                <button type="button" disabled={ctl.busy} onClick={() => saveEdit(m)}>保存</button>
                <button type="button" disabled={ctl.busy || m.id === me.id || members.length <= 1}
                  onClick={() => setConfirming(m.id)}>外す</button>
                {confirming === m.id && (
                  <button type="button" disabled={ctl.busy} class="danger" onClick={() => remove(m)}>本当に外す</button>
                )}
              </>
            ) : (
              <>
                <MemberBadge m={m} />
                <span>{m.name} {m.email} {groupName(m.groupId)}</span>
              </>
            )}
            {isRep && m.joinedAt === '' && (
              <div class="row">
                <button type="button" disabled={ctl.busy} onClick={() => void copyInvite(m)}>招待文をコピー</button>
                {canShare && <button type="button" disabled={ctl.busy} onClick={() => void sendInvite(m)}>送る</button>}
                <button type="button" disabled={ctl.busy} onClick={() => reshare(m)}>共有し直す</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {isRep ? (
        <div>
          <label>表示名 <input value={name} disabled={ctl.busy} onInput={(e) => setName(val(e))} /></label>
          <label>メールアドレス <input type="email" value={email} disabled={ctl.busy} onInput={(e) => setEmail(val(e))} /></label>
          <label>担当グループ <GroupSelect label="担当グループ" value={groupId} groups={groups} disabled={ctl.busy} onChange={setGroupId} /></label>
          <p class="muted">追加した人の Google アカウントを、Google Cloud のテストユーザーにも登録してください。登録していないとログインできません。</p>
          <button type="button" class="primary" disabled={ctl.busy} onClick={add}>追加</button>
        </div>
      ) : (
        <p>メンバーの変更は家計の代表だけができます</p>
      )}
    </section>
  );
}

function MemberBadge({ m }: { m: Member }) {
  return m.joinedAt === ''
    ? <span class="badge invited">招待中</span>
    : <span class="badge joined">参加済み</span>;
}

function GroupsSection({ groups, repos, ctl }: { groups: Group[]; repos: SettingsProps['repos']; ctl: Ctl }) {
  const [name, setName] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  function rename(g: Group) {
    const n = (drafts[g.id] ?? g.name).trim();
    if (n === '') { ctl.fail('名前を入力してください'); return; }
    void ctl.run(async () => {
      const fresh = (await repos.household.load()).groups;
      await repos.household.saveGroups(fresh.map((x) => (x.id === g.id ? { ...x, name: n } : x)));
    });
  }
  function add() {
    if (name.trim() === '') { ctl.fail('名前を入力してください'); return; }
    void ctl.run(async () => {
      const fresh = (await repos.household.load()).groups;
      await repos.household.saveGroups([...fresh, { id: randomId('g_'), name: name.trim() }]);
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
      <button type="button" class="primary" disabled={ctl.busy} onClick={add}>追加</button>
    </section>
  );
}

function CategoriesSection({ household, repos, ctl }: { household: HouseholdData; repos: SettingsProps['repos']; ctl: Ctl }) {
  const { groups, categories } = household;
  const defaultGroupId = household.settings.defaultGroupId ?? '';
  const defaultName = groups.find((g) => g.id === defaultGroupId)?.name ?? '';
  const [minorDrafts, setMinorDrafts] = useState<Record<string, string>>({});
  const update = (major: string, patch: (c: CategoryMajor) => Partial<CategoryMajor>) =>
    ctl.run(async () => {
      const fresh = (await repos.household.load()).categories;
      await repos.household.saveCategories(fresh.map((c) => (c.major === major ? { ...c, ...patch(c) } : c)));
    });
  function addMinor(c: CategoryMajor) {
    const m = (minorDrafts[c.major] ?? '').trim();
    if (m === '') { ctl.fail('中項目を入力してください'); return; }
    if (c.minors.includes(m)) { ctl.fail('その中項目はすでにあります'); return; }
    void update(c.major, (x) => ({ minors: x.minors.includes(m) ? x.minors : [...x.minors, m] })).then(() => setMinorDrafts((d) => ({ ...d, [c.major]: '' })));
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
              onChange={(e) => void update(c.major, () => ({ groupId: val(e) }))}>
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

function BudgetSection({ month0, groups, categories, defaultGroupId, budgets, repos, ctl }: {
  month0: string; groups: Group[]; categories: CategoryMajor[]; defaultGroupId: string; budgets: Budget[];
  repos: SettingsProps['repos']; ctl: Ctl;
}) {
  const [month, setMonth] = useState(month0);
  const budgeted = categories.filter((c) => c.major !== '未分類' && c.major !== '収入');
  const ownerOf = (c: CategoryMajor) => c.groupId || defaultGroupId;
  const groupKey = (id: string) => `g:${id}`;
  const majorKey = (m: string) => `m:${m}`;
  // Budgets that still apply to a 大項目 which is no longer in the category list: listed so they can be set to 0.
  const known = new Set(categories.map((c) => c.major));
  // Also keep unknown majors that have their own row this month (even a 0 row), so saving the month keeps the stop.
  const orphans = [...new Set([
    ...effectiveBudgets(budgets, month).majors.keys(),
    ...budgets.filter((b) => b.month === month && b.major !== '').map((b) => b.major),
  ])].filter((m) => !known.has(m));
  // What this month's own rows say ('' = no row). Duplicate rows of the same key are summed, like the 家計 screen does.
  const own = (match: (b: Budget) => boolean) => {
    const rs = budgets.filter((b) => b.month === month && match(b));
    return rs.length === 0 ? '' : String(rs.reduce((a, b) => a + b.amount, 0));
  };
  const fromBudgets = () => {
    const d: Record<string, string> = {};
    for (const g of groups) d[groupKey(g.id)] = own((b) => b.major === '' && b.groupId === g.id);
    for (const c of budgeted) d[majorKey(c.major)] = own((b) => b.major === c.major);
    for (const m of orphans) d[majorKey(m)] = own((b) => b.major === m);
    return d;
  };
  const [draft, setDraft] = useState<Record<string, string>>(fromBudgets);
  useEffect(() => setDraft(fromBudgets()), [month, budgets, groups, categories]);
  // What carries in from earlier months (shown as the placeholder).
  const carried = effectiveBudgets(budgets, shiftMonth(month, -1));
  const placeholder = (n: number | undefined) => (n === undefined ? '' : `${yen(n)}（前月から）`);
  const applied = (key: string, carry: number | undefined) => {
    const t = (draft[key] ?? '').trim();
    return t === '' ? (carry ?? 0) : /^\d+$/.test(t) ? Number(t) : 0;
  };

  function save() {
    const rows: Budget[] = [];
    for (const g of groups) {
      const t = (draft[groupKey(g.id)] ?? '').trim();
      if (t === '') continue;
      if (!/^\d+$/.test(t)) { ctl.fail(`${g.name}の予算は0以上の整数で入力してください`); return; }
      rows.push({ month, groupId: g.id, amount: Number(t), major: '' });
    }
    for (const c of budgeted) {
      const t = (draft[majorKey(c.major)] ?? '').trim();
      if (t === '') continue;
      if (!/^\d+$/.test(t)) { ctl.fail(`${c.major}の予算は0以上の整数で入力してください`); return; }
      rows.push({ month, groupId: ownerOf(c), amount: Number(t), major: c.major });
    }
    for (const m of orphans) {
      const t = (draft[majorKey(m)] ?? '').trim();
      if (t === '') continue;
      if (!/^\d+$/.test(t)) { ctl.fail(`${m}の予算は0以上の整数で入力してください`); return; }
      const groupId = budgets.filter((b) => b.major === m).sort((x, y) => (x.month < y.month ? 1 : -1))[0]?.groupId ?? defaultGroupId;
      rows.push({ month, groupId, amount: Number(t), major: m });
    }
    void ctl.run(async () => {
      const fresh = (await repos.household.load()).budgets;
      await repos.household.saveBudgets([...fresh.filter((b) => b.month !== month), ...rows]);
    });
  }

  return (
    <section>
      <h2>予算</h2>
      <div class="row month-row">
        <button type="button" disabled={ctl.busy} onClick={() => setMonth(shiftMonth(month, -1))}>前の月</button>
        <strong>{month}</strong>
        <button type="button" disabled={ctl.busy} onClick={() => setMonth(shiftMonth(month, 1))}>次の月</button>
      </div>
      <p class="meter-sub">空欄は前の月の予算がそのまま続きます。やめるときは 0 を入れてください。</p>
      <h3>担当グループの予算</h3>
      {groups.map((g) => (
        <label key={g.id}>{g.name}{' '}
          <input type="number" min="0" step="1" aria-label={`${g.name}の予算`} value={draft[groupKey(g.id)] ?? ''}
            placeholder={placeholder(carried.groups.get(g.id))} disabled={ctl.busy}
            onInput={(e) => setDraft({ ...draft, [groupKey(g.id)]: val(e) })} />
        </label>
      ))}
      <h3>費目ごとの予算</h3>
      {groups.map((g) => {
        const cats = budgeted.filter((c) => ownerOf(c) === g.id);
        if (cats.length === 0) return null;
        const sum = cats.reduce((a, c) => a + applied(majorKey(c.major), carried.majors.get(c.major)), 0);
        const gb = applied(groupKey(g.id), carried.groups.get(g.id));
        return (
          <div key={g.id} class="budget-group">
            <h4>{g.name}</h4>
            {cats.map((c) => (
              <label key={c.major}>{c.major}{' '}
                <input type="number" min="0" step="1" aria-label={`${c.major}の予算`} value={draft[majorKey(c.major)] ?? ''}
                  placeholder={placeholder(carried.majors.get(c.major))} disabled={ctl.busy}
                  onInput={(e) => setDraft({ ...draft, [majorKey(c.major)]: val(e) })} />
              </label>
            ))}
            <p class="meter-sub">費目の予算の合計 {yen(sum)} / 担当の予算 {gb > 0 ? yen(gb) : 'なし'}</p>
            {gb > 0 && sum > gb && <p class="meter-sub warn">費目の予算の合計が担当の予算を超えています</p>}
          </div>
        );
      })}
      {orphans.length > 0 && (
        <div class="budget-group">
          <h4>削除された費目</h4>
          <p class="meter-sub">費目の一覧にない費目の予算です。やめるときは 0 を入れてください。</p>
          {orphans.map((m) => (
            <label key={m}>{m}{' '}
              <input type="number" min="0" step="1" aria-label={`${m}の予算`} value={draft[majorKey(m)] ?? ''}
                placeholder={placeholder(carried.majors.get(m))} disabled={ctl.busy}
                onInput={(e) => setDraft({ ...draft, [majorKey(m)]: val(e) })} />
            </label>
          ))}
        </div>
      )}
      <button type="button" class="primary" disabled={ctl.busy} onClick={save}>保存</button>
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

  const sameRule = (x: Rule, y: Rule) =>
    x.match === y.match && x.keyword === y.keyword && x.accountId === y.accountId && x.priority === y.priority;
  const changed = () => new Error('ほかの人が変更しました。再読み込みしてやり直してください');
  const sortStable = (list: Rule[]) => list.map((r, i) => ({ r, i })).sort((a, b) => a.r.priority - b.r.priority || a.i - b.i).map((x) => x.r);

  function move(idx: number, d: -1 | 1) {
    const j = idx + d;
    if (j < 0 || j >= sorted.length) return;
    const a = sorted[idx], b = sorted[j];
    void ctl.run(async () => {
      let list = sortStable((await repos.household.load()).rules);
      const ia = list.findIndex((r) => sameRule(r, a));
      const ib = list.findIndex((r, k) => k !== ia && sameRule(r, b));
      if (ia < 0 || ib < 0) throw changed();
      if (list[ia].priority === list[ib].priority) list = list.map((r, k) => ({ ...r, priority: (k + 1) * 10 }));
      const pa = list[ia].priority, pb = list[ib].priority;
      list = list.map((r, k) => (k === ia ? { ...r, priority: pb } : k === ib ? { ...r, priority: pa } : r));
      await repos.household.saveRules(list);
    });
  }
  function remove(r: Rule) {
    void ctl.run(async () => {
      const fresh = sortStable((await repos.household.load()).rules);
      const at = fresh.findIndex((x) => sameRule(x, r));
      if (at < 0) throw changed();
      await repos.household.saveRules(fresh.filter((_, k) => k !== at));
    });
  }
  function add() {
    if (keyword.trim() === '') { ctl.fail('キーワードを入力してください'); return; }
    void ctl.run(async () => {
      const fresh = (await repos.household.load()).rules;
      const priority = fresh.length === 0 ? 100 : Math.max(...fresh.map((r) => r.priority)) + 10;
      const rule: Rule = {
        priority, match, keyword: keyword.trim(), accountId, major: cat.major, minor: cat.minor, kind, excludeFromHousehold: exclude,
      };
      await repos.household.saveRules([...fresh, rule]);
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
            <button type="button" disabled={ctl.busy} class="danger" onClick={() => remove(r)}>削除</button>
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
      <button type="button" class="primary" disabled={ctl.busy} onClick={add}>追加</button>
    </section>
  );
}

function DefinitionsSection({ personal, repos, ctl }: { personal: PersonalData; repos: SettingsProps['repos']; ctl: Ctl }) {
  const custom = personal.definitions.filter((d) => !d.builtin);
  function del(id: string) {
    void ctl.run(async () => {
      const fresh = await repos.personal.load();
      if (fresh.accounts.some((a) => a.definitionId === id)) throw new Error('この取込定義を使っている口座があります');
      await repos.personal.saveDefinitions(fresh.definitions.filter((d) => d.id !== id));
    });
  }
  return (
    <section>
      <h2>独自の取込定義</h2>
      <ul>
        {custom.map((d) => (
          <li key={d.id}>
            {d.name}{' '}
            <button type="button" disabled={ctl.busy} class="danger" onClick={() => del(d.id)}>削除</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
