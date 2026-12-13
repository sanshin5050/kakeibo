export function normalizeMerchant(raw: string): string {
  return raw.normalize('NFKC').toUpperCase().replace(/\s+/g, ' ').trim();
}
