// Rakuten Securities 資産残高 CSV (summary section only). Pure; no storage.
export const RAKUTEN_SEC_ID = 'rakuten_sec';
export const RAKUTEN_SEC_NAME = '楽天証券（資産残高）';

export interface SecParts { name: string; amount: number }
export interface SecBalance { total: number; parts: SecParts[] }

const VALUE_HEADER = '時価評価額[円]';
const PRODUCTS_TOTAL = '保有商品の評価額合計';
const DEPOSITS_TOTAL = '預り金合計';
const DEPOSIT_ROWS = ['預り金', '外貨預り金'];

const isBlank = (r: string[]) => r.every((x) => x.trim() === '');
const headerAt = (rows: string[][]) => rows.findIndex((r) => r.some((x) => x.trim() === VALUE_HEADER));

export function detectRakutenSec(rows: string[][]): boolean {
  const h = headerAt(rows);
  if (h < 0) return false;
  const after = rows.slice(h + 1);
  return after.some((r) => r[0]?.trim() === PRODUCTS_TOTAL) && after.some((r) => r[0]?.trim() === DEPOSITS_TOTAL);
}

function toInt(cell: string | undefined, label: string): number {
  const s = (cell ?? '').trim().replace(/,/g, '').replace(/^\+/, '');
  if (!/^\d+$/.test(s)) throw new Error(`「${label}」の金額を読めませんでした`);
  const n = Number(s);
  if (!Number.isSafeInteger(n)) throw new Error(`「${label}」の金額を読めませんでした`);
  return n;
}

/** Throws a Japanese message when the figures cannot be read; never returns 0 for a missing value. */
export function parseRakutenSec(rows: string[][]): SecBalance {
  const h = headerAt(rows);
  if (h < 0) throw new Error('楽天証券の資産残高CSVではありません');
  const col = rows[h].findIndex((x) => x.trim() === VALUE_HEADER);
  // First summary section only: stop at the first "■" row after the header.
  const end = rows.findIndex((r, i) => i > h && (r[0] ?? '').trim().startsWith('■'));
  const sec = rows.slice(h + 1, end < 0 ? rows.length : end);
  const find = (name: string) => sec.find((r) => (r[0] ?? '').trim() === name);

  const productsRow = find(PRODUCTS_TOTAL);
  const depositsRow = find(DEPOSITS_TOTAL);
  if (!productsRow) throw new Error(`「${PRODUCTS_TOTAL}」の行が見つかりません`);
  if (!depositsRow) throw new Error(`「${DEPOSITS_TOTAL}」の行が見つかりません`);
  const total = toInt(productsRow[col], PRODUCTS_TOTAL) + toInt(depositsRow[col], DEPOSITS_TOTAL);

  const parts: SecParts[] = [];
  const pi = sec.indexOf(productsRow);
  const di = sec.indexOf(depositsRow);
  for (const [i, r] of sec.entries()) {
    const name = (r[0] ?? '').trim();
    if (isBlank(r) || name === '' || r === productsRow || r === depositsRow) continue;
    // Product rows sit between the products total and the next blank; deposit rows after the deposits total.
    const inProducts = i > pi && sec.slice(pi + 1, i).every((x) => !isBlank(x));
    const inDeposits = i > di && DEPOSIT_ROWS.includes(name) && sec.slice(di + 1, i).every((x) => !isBlank(x));
    if (!inProducts && !inDeposits) continue;
    const amount = toInt(r[col], name);
    if (amount !== 0) parts.push({ name, amount });
  }
  return { total, parts };
}

/** 'xxx_YYYYMMDD_HHMMSS.csv' -> 'YYYY-MM-DD', or '' when absent or not a real date. */
export function dateFromFileName(fileName: string): string {
  const m = /_(\d{4})(\d{2})(\d{2})_\d{6}/.exec(fileName);
  if (!m) return '';
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return '';
  return `${m[1]}-${m[2]}-${m[3]}`;
}
