import { describe, it, expect } from 'vitest';
import { newId } from '../../src/domain/ids';

describe('newId', () => {
  it('starts at 0001', () => {
    expect(newId('2026-12-13', new Set())).toBe('20261213-0001');
  });
  it('skips existing ids', () => {
    expect(newId('2026-12-13', new Set(['20261213-0001']))).toBe('20261213-0002');
  });
  it('puts the prefix first and skips only ids with that prefix', () => {
    expect(newId('2026-12-13', new Set(['20261213-0001']), 'm_1-')).toBe('m_1-20261213-0001');
    expect(newId('2026-12-13', new Set(['m_1-20261213-0001']), 'm_1-')).toBe('m_1-20261213-0002');
  });
});
