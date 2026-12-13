import { describe, it, expect } from 'vitest';
import { classify } from '../../src/domain/classify';
import type { Rule, Transaction } from '../../src/domain/types';

const tx = (over: Partial<Transaction> = {}): Transaction => ({
  id: '1', date: '2026-12-01', month: '2026-12', amount: -500, accountId: 'a1', payerId: 'me',
  merchantRaw: 'セブンイレブン', merchant: 'セブンイレブン', major: '', minor: '',
  kind: 'expense', household: true, status: 'confirmed', classifiedBy: 'unclassified',
  source: 'card_x', sourceRef: 'f:2', dedupKey: 'k', memo: '', updatedAt: '', ...over,
});
const rule = (over: Partial<Rule> = {}): Rule => ({
  priority: 10, match: 'contains', keyword: 'セブン', accountId: '', major: '食費', minor: 'コンビニ',
  kind: '', excludeFromHousehold: false, ...over,
});

describe('classify', () => {
  it('leaves manual transactions unchanged', () => {
    const t = tx({ classifiedBy: 'manual', major: '趣味' });
    expect(classify(t, [rule()])).toEqual(t);
  });
  it('applies a contains rule', () => {
    const r = classify(tx(), [rule()]);
    expect(r).toMatchObject({ major: '食費', minor: 'コンビニ', classifiedBy: 'rule', kind: 'expense', household: true });
  });
  it('normalizes the keyword and supports equals', () => {
    expect(classify(tx({ merchant: 'SHOP A' }), [rule({ keyword: 'ｓｈｏｐ' })]).major).toBe('食費');
    expect(classify(tx(), [rule({ match: 'equals', keyword: 'セブン' })]).classifiedBy).toBe('unclassified');
    expect(classify(tx(), [rule({ match: 'equals', keyword: 'セブンイレブン' })]).classifiedBy).toBe('rule');
  });
  it('ignores rules with an empty or blank keyword', () => {
    for (const keyword of ['', '　 ']) {
      expect(classify(tx(), [rule({ keyword })]).classifiedBy).toBe('unclassified');
    }
    expect(classify(tx(), [rule({ keyword: '', match: 'equals' })]).classifiedBy).toBe('unclassified');
    expect(classify(tx({ merchant: '' }), [rule({ keyword: '', match: 'equals' })]).major).toBe('未分類');
  });
  it('respects accountId', () => {
    expect(classify(tx(), [rule({ accountId: 'other' })]).classifiedBy).toBe('unclassified');
    expect(classify(tx(), [rule({ accountId: 'a1' })]).classifiedBy).toBe('rule');
  });
  it('first match wins by priority', () => {
    const rules = [rule({ priority: 20, major: '日用品' }), rule({ priority: 10, major: '食費' })];
    expect(classify(tx(), rules).major).toBe('食費');
  });
  it('rule kind overrides and excludeFromHousehold applies', () => {
    expect(classify(tx(), [rule({ kind: 'income' })]).kind).toBe('income');
    expect(classify(tx(), [rule({ excludeFromHousehold: true })]).household).toBe(false);
  });
  it('rule kind transfer forces household false', () => {
    const r = classify(tx(), [rule({ kind: 'transfer' })]);
    expect(r.kind).toBe('transfer');
    expect(r.household).toBe(false);
  });
  it('transfer and income are never household, even without a rule match', () => {
    expect(classify(tx({ kind: 'transfer' }), []).household).toBe(false);
    expect(classify(tx({ kind: 'income' }), []).household).toBe(false);
  });
  it('no match and empty major becomes 未分類', () => {
    expect(classify(tx(), [])).toMatchObject({ major: '未分類', classifiedBy: 'unclassified' });
  });
  it('no match keeps an existing major from a non-MF source', () => {
    expect(classify(tx({ major: '食費' }), [])).toMatchObject({ major: '食費', classifiedBy: 'unclassified' });
  });
  it('mf row with a major is manual and not overwritten by rules', () => {
    const r = classify(tx({ source: 'mf_me', major: '食費' }), [rule({ major: '交通費' })]);
    expect(r).toMatchObject({ major: '食費', classifiedBy: 'manual' });
  });
  it('mf row with a major still gets household false when transfer', () => {
    const r = classify(tx({ source: 'mf_me', major: '食費', kind: 'transfer' }), []);
    expect(r).toMatchObject({ classifiedBy: 'manual', household: false });
  });
  it('mf row without a major is classified by rules', () => {
    expect(classify(tx({ source: 'mf_me' }), [rule()]).classifiedBy).toBe('rule');
  });
});
