import { describe, it, expect } from 'vitest';
import { normalizeMerchant } from '../../src/domain/normalize';
import { DEFAULT_MAJORS } from '../../src/domain/categories';

describe('normalizeMerchant', () => {
  it('folds full-width characters', () => {
    expect(normalizeMerchant('ＳＥＶＥＮ－ＥＬＥＶＥＮ　渋谷店')).toBe('SEVEN-ELEVEN 渋谷店');
  });
  it('trims and upper-cases', () => {
    expect(normalizeMerchant('  amazon.co.jp  ')).toBe('AMAZON.CO.JP');
  });
  it('converts half-width kana', () => {
    expect(normalizeMerchant('ｾﾌﾞﾝｲﾚﾌﾞﾝ')).toBe('セブンイレブン');
  });
  it('collapses whitespace', () => {
    expect(normalizeMerchant('a   b \t c')).toBe('A B C');
  });
});

describe('DEFAULT_MAJORS', () => {
  it('lists all 18 majors in order', () => {
    expect(DEFAULT_MAJORS).toEqual([
      '食費', '日用品', '趣味・娯楽', '交際費', '交通費', '衣服・美容',
      '健康・医療', '自動車', '教養・教育', '特別な支出', '現金・カード',
      '水道・光熱費', '通信費', '住宅', '税・社会保障', '保険', '収入', '未分類',
    ]);
  });
});
