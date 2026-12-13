import type { ImportDefinition } from '../../domain/types';

// kindRules matching folds the bank's spellings (halfwidth/fullwidth, － for ー, separate ゛゜ marks), so one
// spelling per company is enough.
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
    { contains: 'PayPay', kind: 'transfer' },
  ],
};
