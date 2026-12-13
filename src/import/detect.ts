import type { ImportDefinition } from '../domain/types';

/** Picks the definition whose headers all appear in one of the first 20 rows; most headers wins. */
export function detectDefinition(
  rows: string[][],
  defs: ImportDefinition[],
): ImportDefinition | null {
  const head = rows.slice(0, 20).map((r) => r.map((c) => c.trim()));
  let best: ImportDefinition | null = null;
  for (const d of defs) {
    const need = d.detect.headerIncludes;
    if (need.length === 0 || !head.some((r) => need.every((h) => r.includes(h)))) continue;
    if (!best || need.length > best.detect.headerIncludes.length) best = d;
  }
  return best;
}
