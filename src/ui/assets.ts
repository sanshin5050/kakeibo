// View-only helpers for the 資産管理 screen. Balances come from the personal file only.
import type { Account } from '../domain/types';
import type { BalanceEntry } from '../store/repo';

/** Latest balance of an account dated on or before `onOrBefore` (YYYY-MM-DD); later rows win ties. */
export function latestBalance(
  balances: BalanceEntry[], accountId: string, onOrBefore: string,
): { balance: number; date: string } | null {
  let best: { balance: number; date: string } | null = null;
  for (const b of balances) {
    if (b.accountId !== accountId || b.date > onOrBefore) continue;
    if (best === null || b.date >= best.date) best = { balance: b.balance, date: b.date };
  }
  return best;
}

/** Month-end totals. Accounts without a balance yet add nothing; a month with no balance at all is null (a gap). */
export function assetSeries(
  accounts: Account[], balances: BalanceEntry[], months: string[],
): { month: string; total: number | null }[] {
  return months.map((month) => {
    const end = `${month}-31`; // any date in the month compares <= this
    let total = 0;
    let any = false;
    for (const a of accounts) {
      const b = latestBalance(balances, a.id, end);
      if (b) { total += b.balance; any = true; }
    }
    return { month, total: any ? total : null };
  });
}

/** 'YYYY-MM-DD' -> 'YYYY年M月D日' */
export function dateLabel(date: string): string {
  return `${Number(date.slice(0, 4))}年${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`;
}

export function accountTypeLabel(type: Account['type']): string {
  return type === 'bank' ? '銀行' : type === 'card' ? 'カード' : type === 'cash' ? '現金'
    : type === 'securities' ? '証券' : type === 'emoney' ? '電子マネー' : 'その他';
}

/** 'YYYY-MM-DD' -> 'M月D日時点' */
export function asOfLabel(date: string): string {
  return `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日時点`;
}
