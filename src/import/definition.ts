import type { ImportDefinition, Kind, ParsedRow } from '../domain/types';
import { normalizeMerchant } from '../domain/normalize';

/** Reads common date notations into `YYYY-MM-DD`; returns null when unreadable. */
export function parseDate(s: string): string | null {
  const t = s.trim();
  const m = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(t) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(t) ?? /^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(t);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1) return null;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  if (d > days) return null;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${y}-${p(mo)}-${p(d)}`;
}

function parseAmount(s: string): number | null {
  const t = s.normalize('NFKC').replace(/[−ー]/g, '-').replace(/[,円¥\s]/g, '');
  const m = /^([-+]?\d+)(?:\.0+)?$/.exec(t);
  if (!m) return null;
  return Number(m[1]) || 0;
}

/** For kindRules: also folds the bank-style spellings (－ for ー, separate ゛゜ marks) into plain kana. */
function foldForRules(raw: string): string {
  const composed = raw.replace(/\u309b/g, '\u3099').replace(/\u309c/g, '\u309a');
  return normalizeMerchant(composed).replace(/[-\u2010\u2011\u2013\u2014\u2212]/g, 'ー');
}

export function applyDefinition(
  rows: string[][],
  def: ImportDefinition,
): { rows: ParsedRow[]; skipped: number[] } {
  const out: { rows: ParsedRow[]; skipped: number[] } = { rows: [], skipped: [] };
  const headerAt = rows.findIndex((r) => {
    const cells = r.map((c) => c.trim());
    return def.detect.headerIncludes.every((h) => cells.includes(h));
  });
  if (headerAt < 0) return out;

  const names = rows[headerAt].map((c) => c.trim());
  const col = (name?: string) => (name ? names.indexOf(name) : -1);
  const c = def.columns;
  const idx = {
    date: col(c.date), merchant: col(c.merchant), amount: col(c.amount),
    outflow: col(c.outflow), inflow: col(c.inflow), user: col(c.user), balance: col(c.balance),
    major: col(c.major), minor: col(c.minor), memo: col(c.memo), transferFlag: col(c.transferFlag),
    calcTarget: col(c.calcTarget), institution: col(c.institution), externalId: col(c.externalId),
  };
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');

  for (let i = headerAt + 1; i < rows.length; i++) {
    const r = rows[i];
    const rowNumber = i + 1;
    const date = parseDate(cell(r, idx.date));
    let amount: number | null = null;
    if (idx.amount >= 0) {
      const v = parseAmount(cell(r, idx.amount));
      if (v !== null) amount = (def.amountSign === 'expense-positive' ? -v : v) || 0;
    } else {
      const oRaw = cell(r, idx.outflow);
      const nRaw = cell(r, idx.inflow);
      const o = parseAmount(oRaw);
      const n = parseAmount(nRaw);
      const bad = (raw: string, v: number | null) => raw !== '' && v === null;
      if ((o !== null || n !== null) && !bad(oRaw, o) && !bad(nRaw, n)) amount = (n ?? 0) - (o ?? 0) || 0;
    }
    if (date === null || amount === null) {
      out.skipped.push(rowNumber);
      continue;
    }
    const merchantRaw = cell(r, idx.merchant);
    const major = cell(r, idx.major);

    let kind: Kind | undefined;
    if (cell(r, idx.transferFlag) === '1') kind = 'transfer';
    if (!kind) {
      const m = foldForRules(merchantRaw);
      kind = def.kindRules.find((k) => {
        const needle = foldForRules(k.contains);
        return needle !== '' && m.includes(needle);
      })?.kind;
    }
    if (!kind && amount > 0 && major === '収入') kind = 'income';
    if (!kind && amount < 0) kind = 'expense';

    const row: ParsedRow = { rowNumber, date, amount, merchantRaw };
    if (kind) row.kind = kind;
    const calc = cell(r, idx.calcTarget);
    if (calc === '0') row.household = false;
    else if (calc === '1') row.household = true;
    if (idx.user >= 0) row.user = cell(r, idx.user);
    if (idx.balance >= 0) {
      const b = parseAmount(cell(r, idx.balance));
      if (b !== null) row.balance = b;
    }
    if (idx.major >= 0) row.major = major;
    if (idx.minor >= 0) row.minor = cell(r, idx.minor);
    if (idx.memo >= 0) row.memo = cell(r, idx.memo);
    if (idx.institution >= 0) row.institution = cell(r, idx.institution);
    if (idx.externalId >= 0) row.externalId = cell(r, idx.externalId);
    out.rows.push(row);
  }
  return out;
}
