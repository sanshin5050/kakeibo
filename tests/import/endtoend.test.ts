import { describe, it, expect } from 'vitest';
import { decodeBytes } from '../../src/import/decode';
import { parseCsv } from '../../src/import/csv';
import { applyDefinition } from '../../src/import/definition';
import type { ImportDefinition } from '../../src/domain/types';

const def: ImportDefinition = {
  id: 't', name: 't', accountType: 'card', builtin: false,
  detect: { headerIncludes: ['日付', '内容'] },
  columns: { date: '日付', merchant: '内容', amount: '金額' },
  amountSign: 'expense-positive', kindRules: [],
};

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
// Shift_JIS bytes for the few Japanese words used here
const SJIS = {
  日付: [0x93, 0xfa, 0x95, 0x74],
  内容: [0x93, 0xe0, 0x97, 0x65],
  金額: [0x8b, 0xe0, 0x8a, 0x7a],
  ローソン: [0x83, 0x8d, 0x81, 0x5b, 0x83, 0x5c, 0x83, 0x93],
  スーパー: [0x83, 0x58, 0x81, 0x5b, 0x83, 0x70, 0x81, 0x5b],
  合計: [0x8d, 0x87, 0x8c, 0x76],
};
const comma = ascii(',');
const crlf = ascii('\r\n');
const join = (...parts: number[][]) => parts.flat();

const sjisBytes = new Uint8Array(join(
  SJIS.日付, comma, SJIS.内容, comma, SJIS.金額, crlf,
  ascii('2026/12/01,'), SJIS.ローソン, ascii(',1280'), crlf,
  ascii('2026/12/02,'), SJIS.スーパー, ascii(',"3,000"'), crlf,
  SJIS.合計, ascii(',,"4,280"'), crlf,
));

describe('decode + parse + apply end to end', () => {
  it('Shift_JIS with CRLF', () => {
    const r = applyDefinition(parseCsv(decodeBytes(sjisBytes)), def);
    expect(r.rows.map((x) => x.merchantRaw)).toEqual(['ローソン', 'スーパー']);
    expect(r.rows.map((x) => x.amount)).toEqual([-1280, -3000]);
    expect(r.skipped).toEqual([4]);
  });
  it('UTF-8 with BOM', () => {
    const text = '\uFEFF日付,内容,金額\r\n2026/12/01,ローソン,1280\r\n2026/12/02,スーパー,"3,000"\r\n合計,,"4,280"\r\n';
    const r = applyDefinition(parseCsv(decodeBytes(new TextEncoder().encode(text))), def);
    expect(r.rows.map((x) => x.merchantRaw)).toEqual(['ローソン', 'スーパー']);
    expect(r.skipped).toEqual([4]);
  });
});
