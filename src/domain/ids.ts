export function newId(date: string, existing: Set<string>): string {
  const prefix = date.replace(/-/g, '');
  for (let n = 1; ; n++) {
    const id = `${prefix}-${String(n).padStart(4, '0')}`;
    if (!existing.has(id)) return id;
  }
}
