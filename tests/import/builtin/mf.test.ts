import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseCsv } from '../../../src/import/csv';
import { applyDefinition } from '../../../src/import/definition';
import { MF_DEFINITION } from '../../../src/import/builtin/mf';
import { BUILTIN_DEFINITIONS } from '../../../src/import/builtin';
import { detectDefinition } from '../../../src/import/detect';

const text = readFileSync('tests/fixtures/mf_web.csv', 'utf-8');
const { rows, skipped } = applyDefinition(parseCsv(text), MF_DEFINITION);

describe('MF definition', () => {
  it('is registered and detected', () => {
    expect(MF_DEFINITION.id).toBe('mf_me');
    expect(MF_DEFINITION.amountSign).toBe('expense-negative');
    expect(BUILTIN_DEFINITIONS).toContain(MF_DEFINITION);
    expect(detectDefinition(parseCsv(text), BUILTIN_DEFINITIONS)).toBe(MF_DEFINITION);
  });
  it('parses all rows', () => {
    expect(rows).toHaveLength(4);
    expect(skipped).toEqual([]);
  });
  it('calcTarget maps to household', () => {
    expect(rows[0].household).toBe(true);
    expect(rows[1].household).toBe(false);
  });
  it('kind: expense / transfer / income', () => {
    expect(rows[0].kind).toBe('expense');
    expect(rows[2].kind).toBe('transfer');
    expect(rows[3].kind).toBe('income');
  });
  it('maps columns', () => {
    expect(rows[0]).toMatchObject({
      date: '2026-12-03', amount: -1280, merchantRaw: 'ローソン', major: '食費', minor: 'コンビニ',
      memo: '夜食', institution: 'テスト楽天カード', externalId: 'id-001',
    });
  });
});
