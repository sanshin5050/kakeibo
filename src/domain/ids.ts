export function newId(date: string, existing: Set<string>, prefix = ''): string {
  const day = date.replace(/-/g, '');
  for (let n = 1; ; n++) {
    const id = `${prefix}${day}-${String(n).padStart(4, '0')}`;
    if (!existing.has(id)) return id;
  }
}

export function randomId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return prefix + Array.from(bytes, (b) => (b % 36).toString(36)).join('');
}
