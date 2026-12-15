import { describe, expect, it } from 'vitest';
import { parseCsv } from '../../src/import/csv';
import { SEC_CSV } from '../fixtures/rakutenSec';
import { dateFromFileName, detectRakutenSec, parseRakutenSec } from '../../src/import/rakutenSec';

const rows = (s: string) => parseCsv(s);

describe('detectRakutenSec', () => {
  it('matches the summary layout', () => {
    expect(detectRakutenSec(rows(SEC_CSV))).toBe(true);
  });
  it('does not match other files', () => {
    expect(detectRakutenSec(parseCsv('日付,摘要\n2026/12/01,A\n'))).toBe(false);
    expect(detectRakutenSec(parseCsv('"保有商品の評価額合計","1"\n"預り金合計","2"\n'))).toBe(false);
  });
});

describe('parseRakutenSec', () => {
  it('sums products and deposits, ignoring the 資産合計 row and zero parts', () => {
    const r = parseRakutenSec(rows(SEC_CSV));
    expect(r.total).toBe(1_234_567);
    expect(r.parts).toEqual([
      { name: '米国株式', amount: 200_000 },
      { name: '投資信託', amount: 1_000_000 },
      { name: '預り金', amount: 34_567 },
    ]);
  });
  it('finds the column by header name', () => {
    const csv = SEC_CSV.replace('"","時価評価額[円]"', '"","前日比[円]x","時価評価額[円]"')
      .replace(/^("(?:保有商品の評価額合計|預り金合計|米国株式|投資信託|預り金|国内株式|金・プラチナ|外貨預り金|資産合計)"),/gm, '$1,"9",');
    expect(parseRakutenSec(rows(csv)).total).toBe(1_234_567);
  });
  it('reads a leading plus and negative-free integers strictly', () => {
    const csv = SEC_CSV.replace('"1,200,000"', '"+1,200,000"');
    expect(parseRakutenSec(rows(csv)).total).toBe(1_234_567);
  });
  it('throws on unreadable amounts, never 0', () => {
    expect(() => parseRakutenSec(rows(SEC_CSV.replace('"1,200,000"', '"未取得"')))).toThrow('評価額');
    expect(() => parseRakutenSec(rows(SEC_CSV.replace('"1,200,000"', '"12.5"')))).toThrow();
    expect(() => parseRakutenSec(rows(SEC_CSV.replace('"34,567","0","0"\r\n"預り金"', '""\r\n"預り金"')))).toThrow();
  });
  it('throws when a required row is missing', () => {
    expect(() => parseRakutenSec(rows(SEC_CSV.replace('"預り金合計"', '"x"')))).toThrow();
  });
  it('throws when a part row is unreadable', () => {
    expect(() => parseRakutenSec(rows(SEC_CSV.replace('"200,000"', '"abc"')))).toThrow('米国株式');
  });
  it('only reads the first summary section', () => {
    const csv = SEC_CSV + '"預り金","999","0","0"\r\n';
    expect(parseRakutenSec(rows(csv)).total).toBe(1_234_567);
  });
});

describe('dateFromFileName', () => {
  it('reads _YYYYMMDD_HHMMSS', () => {
    expect(dateFromFileName('assetbalance(all)_20261215_110245.csv')).toBe('2026-12-15');
  });
  it('rejects impossible dates and missing stamps', () => {
    expect(dateFromFileName('assetbalance(all)_20261315_110245.csv')).toBe('');
    expect(dateFromFileName('assetbalance(all)_20260230_110245.csv')).toBe('');
    expect(dateFromFileName('foo.csv')).toBe('');
  });
});
