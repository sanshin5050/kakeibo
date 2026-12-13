import type { CategoryMajor } from '../../domain/types';

export interface CategoryPickerProps {
  categories: CategoryMajor[];
  value: { major: string; minor: string };
  onChange: (v: { major: string; minor: string }) => void;
}

export function CategoryPicker({ categories, value, onChange }: CategoryPickerProps) {
  const minors = categories.find((c) => c.major === value.major)?.minors ?? [];
  const majors = categories.some((c) => c.major === value.major)
    ? categories.map((c) => c.major)
    : [value.major, ...categories.map((c) => c.major)];
  return (
    <span>
      <select aria-label="大項目" value={value.major}
        onChange={(e) => onChange({ major: (e.target as HTMLSelectElement).value, minor: '' })}>
        {majors.map((m) => <option key={m} value={m}>{m}</option>)}
      </select>
      <select aria-label="小項目" value={value.minor}
        onChange={(e) => onChange({ major: value.major, minor: (e.target as HTMLSelectElement).value })}>
        <option value="">（なし）</option>
        {value.minor !== '' && !minors.includes(value.minor) && <option value={value.minor}>{value.minor}</option>}
        {minors.map((m) => <option key={m} value={m}>{m}</option>)}
      </select>
    </span>
  );
}
