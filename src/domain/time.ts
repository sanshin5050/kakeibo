// All updatedAt / "now" values MUST come from this function. The fixed
// format (always milliseconds + trailing Z) keeps lexicographic string
// comparison equivalent to chronological comparison.
export function nowIso(): string {
  return new Date().toISOString();
}

/** YYYY-MM-DD of an ISO instant in the device's local time zone. */
export function localDate(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
