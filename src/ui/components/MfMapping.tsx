import type { Account, AccountType } from '../../domain/types';

export const NEW_ACCOUNT = '__new__';
const TYPE_LABELS: Record<AccountType, string> = {
  card: 'カード', bank: '銀行', emoney: '電子マネー', securities: '証券', cash: '現金',
};

export function TypeSelect({ value, onChange, label }: { value: AccountType; onChange: (t: AccountType) => void; label: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange((e.target as HTMLSelectElement).value as AccountType)}>
      {(Object.keys(TYPE_LABELS) as AccountType[]).map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
    </select>
  );
}

export interface MfMappingProps {
  institutions: string[];
  accounts: Account[];
  choiceFor: (inst: string) => string;
  typeFor: (inst: string) => AccountType;
  onChoose: (inst: string, value: string) => void;
  onType: (inst: string, type: AccountType) => void;
  fromMonth: string;
  onMonth: (m: string) => void;
}

export function MfMapping(p: MfMappingProps) {
  return (
    <div>
      <table class="stack">
        <thead><tr><th>保有金融機関</th><th>口座</th></tr></thead>
        <tbody>
          {p.institutions.map((inst) => (
            <tr key={inst}>
              <td>{inst || '（不明）'}</td>
              <td>
                <select aria-label={`${inst}の口座`} value={p.choiceFor(inst)}
                  onChange={(e) => p.onChoose(inst, (e.target as HTMLSelectElement).value)}>
                  {p.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  <option value={NEW_ACCOUNT}>新しい口座として追加</option>
                </select>
                {p.choiceFor(inst) === NEW_ACCOUNT && (
                  <TypeSelect label={`${inst}の種類`} value={p.typeFor(inst)} onChange={(t) => p.onType(inst, t)} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <label>家計に載せる開始月
        <input type="month" value={p.fromMonth} onInput={(e) => p.onMonth((e.target as HTMLInputElement).value)} />
      </label>
    </div>
  );
}
