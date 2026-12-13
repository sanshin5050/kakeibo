import type { ImportDefinition } from '../../domain/types';

export const MF_DEFINITION: ImportDefinition = {
  id: 'mf_me',
  name: 'マネーフォワードME',
  accountType: 'bank',
  builtin: true,
  detect: { headerIncludes: ['計算対象', '日付', '内容', '金額（円）', '保有金融機関', '大項目', '中項目'] },
  columns: {
    date: '日付', merchant: '内容', amount: '金額（円）',
    major: '大項目', minor: '中項目', memo: 'メモ',
    transferFlag: '振替', calcTarget: '計算対象', institution: '保有金融機関', externalId: 'ID',
  },
  amountSign: 'expense-negative',
  kindRules: [],
};
