import type { ImportDefinition } from '../../domain/types';

// The "N月支払金額" / "N月繰越残高" headers change every month, so detection avoids them.
export const RAKUTEN_CARD_DEFINITION: ImportDefinition = {
  id: 'rakuten_card',
  name: '楽天カード',
  accountType: 'card',
  builtin: true,
  detect: { headerIncludes: ['利用日', '利用店名・商品名', '利用者', '支払方法', '利用金額', '新規サイン'] },
  columns: { date: '利用日', merchant: '利用店名・商品名', amount: '利用金額' },
  amountSign: 'expense-positive',
  kindRules: [],
};
