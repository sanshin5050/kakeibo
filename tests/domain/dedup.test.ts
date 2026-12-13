import { describe, it, expect } from 'vitest';
import { assignDedupKeys } from '../../src/domain/dedup';

describe('assignDedupKeys', () => {
  it('numbers identical combinations in order', () => {
    const k = assignDedupKeys('a1', [
      { date: '2026-12-01', amount: -500, merchant: 'X' },
      { date: '2026-12-01', amount: -500, merchant: 'X' },
      { date: '2026-12-02', amount: -500, merchant: 'X' },
    ]);
    expect(k).toEqual(['a1|2026-12-01|-500|X|1', 'a1|2026-12-01|-500|X|2', 'a1|2026-12-02|-500|X|1']);
  });
});
