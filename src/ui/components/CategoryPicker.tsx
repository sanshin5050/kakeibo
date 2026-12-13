import { useEffect, useState } from 'preact/hooks';
import type { CategoryMajor } from '../../domain/types';

export interface CategoryPickerProps {
  categories: CategoryMajor[];
  value: { major: string; minor: string };
  onChange: (v: { major: string; minor: string }) => void;
  disabled?: boolean;
}

export function CategoryPicker({ categories, value, onChange, disabled }: CategoryPickerProps) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value.major, value.minor]);
  const minors = categories.find((c) => c.major === draft.major)?.minors ?? [];
  const majors = categories.some((c) => c.major === draft.major)
    ? categories.map((c) => c.major)
    : [draft.major, ...categories.map((c) => c.major)];
  const unchanged = draft.major === value.major && draft.minor === value.minor;
  return (
    <span>
      <select aria-label="大項目" value={draft.major} disabled={disabled}
        onChange={(e) => setDraft({ major: (e.target as HTMLSelectElement).value, minor: '' })}>
        {majors.map((m) => <option key={m} value={m}>{m}</option>)}
      </select>
      <select aria-label="小項目" value={draft.minor} disabled={disabled}
        onChange={(e) => setDraft({ major: draft.major, minor: (e.target as HTMLSelectElement).value })}>
        <option value="">（なし）</option>
        {draft.minor !== '' && !minors.includes(draft.minor) && <option value={draft.minor}>{draft.minor}</option>}
        {minors.map((m) => <option key={m} value={m}>{m}</option>)}
      </select>
      <button type="button" disabled={disabled || unchanged} onClick={() => onChange(draft)}>この費目にする</button>
    </span>
  );
}
