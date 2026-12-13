/** `accountId|date|amount|merchant|n`, n = 1-based occurrence of the same combination within the file. */
export function assignDedupKeys(
  accountId: string,
  rows: { date: string; amount: number; merchant: string }[],
): string[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const base = `${accountId}|${r.date}|${r.amount}|${r.merchant}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return `${base}|${n}`;
  });
}
