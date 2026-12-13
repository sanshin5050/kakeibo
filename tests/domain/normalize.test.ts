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
  it('has 18 entries ending with 収入, 未分類', () => {
    expect(DEFAULT_MAJORS).toHaveLength(18);
    expect(DEFAULT_MAJORS.slice(-2)).toEqual(['収入', '未分類']);
    expect(DEFAULT_MAJORS[0]).toBe('食費');
  });
});
