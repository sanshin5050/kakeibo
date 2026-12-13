import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseCsv } from '../../../src/import/csv';
import { decodeBytes } from '../../../src/import/decode';
import { applyDefinition } from '../../../src/import/definition';
import { detectDefinition } from '../../../src/import/detect';
import {
  AMEX_DEFINITION, BUILTIN_DEFINITIONS, RAKUTEN_BANK_DEFINITION, RAKUTEN_CARD_DEFINITION, TAKASHIMAYA_DEFINITION,
} from '../../../src/import/builtin';

const load = (name: string) => parseCsv(decodeBytes(new Uint8Array(readFileSync(`tests/fixtures/${name}`))));

describe('amex', () => {
  const rows = load('amex.csv');
  const r = applyDefinition(rows, AMEX_DEFINITION);
  it('is detected', () => expect(detectDefinition(rows, BUILTIN_DEFINITIONS)).toBe(AMEX_DEFINITION));
  it('reads every row; charges are negative and refunds positive', () => {
    expect(r.skipped).toEqual([]);
    expect(r.rows).toHaveLength(4);
    expect(r.rows[0]).toMatchObject({ date: '2026-12-02', amount: -1280, kind: 'expense' });
    expect(r.rows[0].merchantRaw).toContain('テストベーカリー');
    expect(r.rows[2]).toMatchObject({ amount: 3500 });
    expect(r.rows[2].kind).toBeUndefined();
  });
});

describe('rakuten card', () => {
  const rows = load('rakuten_card.csv');
  const r = applyDefinition(rows, RAKUTEN_CARD_DEFINITION);
  it('is detected', () => expect(detectDefinition(rows, BUILTIN_DEFINITIONS)).toBe(RAKUTEN_CARD_DEFINITION));
  it('reads charges and skips the overseas note line (no date)', () => {
    expect(r.rows).toHaveLength(4);
    expect(r.skipped).toEqual([5]);
    expect(r.rows[0]).toMatchObject({ date: '2026-12-01', amount: -980, kind: 'expense' });
    expect(r.rows[3]).toMatchObject({ amount: -8500 });
  });
});

describe('takashimaya', () => {
  const rows = load('takashimaya.csv');
  const r = applyDefinition(rows, TAKASHIMAYA_DEFINITION);
  it('is detected despite the preamble lines', () => {
    expect(rows[0][0]).toBe('カード名称');
    expect(detectDefinition(rows, BUILTIN_DEFINITIONS)).toBe(TAKASHIMAYA_DEFINITION);
  });
  it('preamble and blank lines never become transactions', () => {
    expect(r.rows).toHaveLength(3);
    expect(r.skipped).toEqual([]);
    expect(r.rows[0]).toMatchObject({ date: '2026-12-01', amount: -1980, kind: 'expense' });
    expect(r.rows[1].merchantRaw).toBe('Ｔｅｓｔ　Ｍａｌｌ　テスト');
    expect(r.rows[2].amount).toBe(-850);
  });
});

describe('rakuten bank', () => {
  const rows = load('rakuten_bank.csv');
  const r = applyDefinition(rows, RAKUTEN_BANK_DEFINITION);
  it('is detected', () => expect(detectDefinition(rows, BUILTIN_DEFINITIONS)).toBe(RAKUTEN_BANK_DEFINITION));
  it('reads signed amounts and the balance', () => {
    expect(r.skipped).toEqual([]);
    expect(r.rows).toHaveLength(6);
    expect(r.rows[0]).toMatchObject({ date: '2026-12-01', amount: -12000, balance: 500000 });
    expect(r.rows[4].amount).toBe(300000);
  });
  it('card payments, securities and PayPay charges are transfers; the rest follows the sign', () => {
    expect(r.rows.map((x) => x.kind)).toEqual(['transfer', 'transfer', 'transfer', 'transfer', undefined, 'expense']);
  });
});
