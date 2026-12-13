import { describe, it, expect } from 'vitest';
import { decodeBytes } from '../../src/import/decode';

describe('decodeBytes', () => {
  it('decodes utf8 with bom', () => {
    const body = new TextEncoder().encode('利用日,金額');
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...body]);
    expect(decodeBytes(bytes)).toBe('利用日,金額');
  });
  it('decodes utf8 without bom', () => {
    expect(decodeBytes(new TextEncoder().encode('利用日'))).toBe('利用日');
  });
  it('decodes shift_jis', () => {
    expect(decodeBytes(new Uint8Array([0x97, 0x98, 0x97, 0x70, 0x93, 0xfa]))).toBe('利用日');
  });
});
