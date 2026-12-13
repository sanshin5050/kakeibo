import { describe, it, expect } from 'vitest';
import { detectDefinition } from '../../src/import/detect';
import { MF_DEFINITION } from '../../src/import/builtin/mf';
import type { ImportDefinition } from '../../src/domain/types';

const mk = (id: string, h: string[]): ImportDefinition => ({
  ...MF_DEFINITION, id, detect: { headerIncludes: h },
});

describe('detectDefinition', () => {
  it('detects MF header', () => {
    const rows = [[...MF_DEFINITION.detect.headerIncludes, '余り']];
    expect(detectDefinition(rows, [MF_DEFINITION])).toBe(MF_DEFINITION);
  });
  it('returns null when nothing matches', () => {
    expect(detectDefinition([['a', 'b']], [MF_DEFINITION])).toBeNull();
  });
  it('looks only at the first 20 rows', () => {
    const rows = [...Array(20).fill(['x']), ['日付', '内容']];
    expect(detectDefinition(rows, [mk('a', ['日付', '内容'])])).toBeNull();
    expect(detectDefinition(rows.slice(1), [mk('a', ['日付', '内容'])])?.id).toBe('a');
  });
  it('prefers the definition with more headers', () => {
    const rows = [['日付', '内容', '金額']];
    expect(detectDefinition(rows, [mk('a', ['日付']), mk('b', ['日付', '内容', '金額'])])?.id).toBe('b');
  });
});
