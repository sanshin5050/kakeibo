// All updatedAt / "now" values MUST come from this function. The fixed
// format (always milliseconds + trailing Z) keeps lexicographic string
// comparison equivalent to chronological comparison.
export function nowIso(): string {
  return new Date().toISOString();
}
