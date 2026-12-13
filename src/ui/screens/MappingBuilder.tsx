import { useMemo, useState } from 'preact/hooks';
import type { AccountType, ImportDefinition } from '../../domain/types';
import { applyDefinition } from '../../import/definition';
import { TypeSelect } from '../components/MfMapping';

export interface MappingBuilderProps {
  rows: string[][];
  existing: ImportDefinition[];
  onSaved: (def: ImportDefinition) => void;
  onCancel: () => void;
}

const ROLES = ['利用日', '利用先', '金額', '出金', '入金', '利用者', '残高'] as const;
type Role = (typeof ROLES)[number];
const NONE = '使わない';
const SAMPLE_ROWS = 10;
const PREVIEW_ROWS = 5;

function newDefinitionId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return 'custom_' + Array.from(bytes, (b) => (b % 36).toString(36)).join('');
}

export function MappingBuilder({ rows, existing, onSaved, onCancel }: MappingBuilderProps) {
  const [headerAt, setHeaderAt] = useState(() => {
    const i = rows.findIndex((r) => r.filter((c) => c.trim() !== '').length >= 2);
    return i < 0 ? 0 : i;
  });
  const [roles, setRoles] = useState<Record<number, Role>>({});
  const [sign, setSign] = useState<ImportDefinition['amountSign']>('expense-negative');
  const [name, setName] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('card');

  const header = (rows[headerAt] ?? []).map((c) => c.trim());
  const width = Math.max(0, ...rows.slice(0, SAMPLE_ROWS).map((r) => r.length), header.length);
  const sample = rows.slice(0, SAMPLE_ROWS);

  const setRole = (col: number, v: string) => {
    const next = { ...roles };
    if (v === NONE) delete next[col]; else next[col] = v as Role;
    setRoles(next);
  };

  const chosen = Object.entries(roles).map(([c, r]) => [Number(c), r] as const).filter(([c]) => c < width);
  const colOf = (role: Role) => chosen.find(([, r]) => r === role)?.[0];
  const dup = ROLES.find((r) => chosen.filter(([, x]) => x === r).length > 1);
  const emptyHeader = chosen.some(([c]) => (header[c] ?? '') === '');
  const dupHeader = chosen.some(([c]) => header.filter((h) => h === header[c]).length > 1);
  const hasAmount = colOf('金額') !== undefined || colOf('出金') !== undefined || colOf('入金') !== undefined;
  const requiredOk = colOf('利用日') !== undefined && colOf('利用先') !== undefined && hasAmount;

  const draft = useMemo<ImportDefinition>(() => {
    const h = (role: Role) => { const c = colOf(role); return c === undefined ? undefined : header[c]; };
    const columns: ImportDefinition['columns'] = { date: h('利用日') ?? '', merchant: h('利用先') ?? '' };
    const set = (key: 'amount' | 'outflow' | 'inflow' | 'user' | 'balance', role: Role) => {
      const v = h(role);
      if (v !== undefined) columns[key] = v;
    };
    if (colOf('金額') !== undefined) set('amount', '金額');
    else { set('outflow', '出金'); set('inflow', '入金'); }
    set('user', '利用者');
    set('balance', '残高');
    return {
      id: '', name: name.trim(), accountType, builtin: false,
      detect: { headerIncludes: chosen.map(([c]) => header[c]) },
      columns, amountSign: sign, kindRules: [],
    };
  }, [roles, headerAt, rows, sign, name, accountType]);

  const valid = requiredOk && dup === undefined && !emptyHeader && !dupHeader;
  const dataRows = rows.slice(headerAt + 1).filter((r) => r.some((c) => c.trim() !== ''));
  const parsed = useMemo(
    () => (valid ? applyDefinition(rows.slice(headerAt), draft).rows : []),
    [valid, rows, headerAt, draft],
  );
  const readable = valid && dataRows.length > 0 && parsed.length * 2 > dataRows.length;
  const nameTaken = existing.some((d) => d.name === name.trim());
  const canSave = readable && name.trim() !== '';

  return (
    <div>
      <h3>列を自分で対応付ける</h3>
      <p>見出しの行をタップして選び、列ごとの役割を選んでください。</p>
      <table>
        <thead>
          <tr>
            <th />
            {Array.from({ length: width }, (_, c) => (
              <th key={c}>
                <select aria-label={`列${c + 1}の役割`} value={roles[c] ?? NONE}
                  onChange={(e) => setRole(c, (e.target as HTMLSelectElement).value)}>
                  <option value={NONE}>{NONE}</option>
                  {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sample.map((r, i) => (
            <tr key={i} style={i === headerAt ? 'font-weight:bold' : undefined}>
              <td>
                <button type="button" aria-pressed={i === headerAt} onClick={() => setHeaderAt(i)}>
                  {`${i + 1}行目を見出しにする`}
                </button>
              </td>
              {Array.from({ length: width }, (_, c) => <td key={c}>{r[c] ?? ''}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {dup !== undefined && <p role="alert">{`「${dup}」は1つの列にだけ選べます。`}</p>}
      {emptyHeader && <p role="alert">見出しが空の列は使えません。</p>}
      {dupHeader && !emptyHeader && <p role="alert">同じ見出しの列が複数あります。別の行を見出しにするか、その列を「使わない」にしてください</p>}
      {colOf('金額') !== undefined && (
        <fieldset>
          <label><input type="radio" name="sign" checked={sign === 'expense-positive'}
            onChange={() => setSign('expense-positive')} />支出がプラスで書かれている</label>
          <label><input type="radio" name="sign" checked={sign === 'expense-negative'}
            onChange={() => setSign('expense-negative')} />支出がマイナスで書かれている</label>
        </fieldset>
      )}
      <label>名前 <input value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label>
      <label>口座の種類 <TypeSelect label="口座の種類" value={accountType} onChange={setAccountType} /></label>
      {nameTaken && <p>同じ名前の形式があります。</p>}
      {!requiredOk && <p>利用日・利用先と、金額（または出金・入金）の列を選んでください。</p>}
      {valid && (
        <div>
          <table>
            <thead><tr><th>日付</th><th>利用先</th><th>金額</th></tr></thead>
            <tbody>
              {parsed.slice(0, PREVIEW_ROWS).map((p) => (
                <tr key={p.rowNumber}><td>{p.date}</td><td>{p.merchantRaw}</td><td>{p.amount}</td></tr>
              ))}
            </tbody>
          </table>
          {!readable && <p role="alert">日付や金額を読めない行が半分以上あります。列の選び方を見直してください。</p>}
        </div>
      )}
      <button type="button" disabled={!canSave}
        onClick={() => onSaved({ ...draft, id: newDefinitionId() })}>保存</button>
      <button type="button" onClick={onCancel}>やめる</button>
    </div>
  );
}
