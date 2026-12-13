import type { ImportDefinition } from '../../domain/types';

// The file starts with preamble lines (card name, payment date, billed total) before the header row.
export const TAKASHIMAYA_DEFINITION: ImportDefinition = {
  id: 'takashimaya',
  name: 'タカシマヤカード',
  accountType: 'card',
  builtin: true,
  detect: { headerIncludes: ['利用日', 'ご利用店名及び商品名', '本人・家族区分', '利用金額'] },
  columns: { date: '利用日', merchant: 'ご利用店名及び商品名', amount: '利用金額', memo: '備考' },
  amountSign: 'expense-positive',
  kindRules: [],
};
