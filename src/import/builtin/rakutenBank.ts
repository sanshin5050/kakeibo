import type { ImportDefinition } from '../../domain/types';

// Matching runs on NFKC-normalized text, so halfwidth/fullwidth variants are equivalent. The bank also writes
// voiced marks as separate characters (e.g. ヘ゜), which stay as-is after NFKC, so those spellings are listed too.
export const RAKUTEN_BANK_DEFINITION: ImportDefinition = {
  id: 'rakuten_bank',
  name: '楽天銀行',
  accountType: 'bank',
  builtin: true,
  detect: { headerIncludes: ['取引日', '入出金(円)', '取引後残高(円)', '入出金内容'] },
  columns: { date: '取引日', merchant: '入出金内容', amount: '入出金(円)', balance: '取引後残高(円)' },
  amountSign: 'expense-negative',
  kindRules: [
    // Card payments
    { contains: 'ラクテンカード', kind: 'transfer' },
    { contains: 'アメツクス', kind: 'transfer' },
    { contains: 'アメックス', kind: 'transfer' },
    { contains: 'タカシマヤ', kind: 'transfer' },
    // Securities
    { contains: 'ショウケン', kind: 'transfer' },
    // PayPay charges
    { contains: 'ペイペイ', kind: 'transfer' },
    { contains: 'ヘ゜イヘ゜イ', kind: 'transfer' },
    { contains: 'PayPay', kind: 'transfer' },
  ],
};
