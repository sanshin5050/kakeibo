import type { ImportDefinition } from '../../domain/types';

export const AMEX_DEFINITION: ImportDefinition = {
  id: 'amex',
  name: 'アメリカン・エキスプレス',
  accountType: 'card',
  builtin: true,
  detect: { headerIncludes: ['ご利用日', 'データ処理日', 'ご利用内容', 'カード会員様名', '金額'] },
  columns: { date: 'ご利用日', merchant: 'ご利用内容', amount: '金額' },
  amountSign: 'expense-positive',
  kindRules: [],
};
