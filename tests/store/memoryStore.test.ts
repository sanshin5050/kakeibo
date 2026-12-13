import { describe, expect, it } from 'vitest';
import { MemoryTableStore } from '../../src/store/memoryStore';

describe('MemoryTableStore', () => {
  it('append fills missing columns; updateById keeps columns not provided', async () => {
    const s = new MemoryTableStore();
    await s.addSheet('t', ['id', 'a', 'extra']);
    await s.append('t', [{ id: '1', a: 'x' }]);
    expect(await s.readAll('t')).toEqual([['1', 'x', '']]);
    await s.replaceAll('t', [['1', 'x', '人']]);
    await s.updateById('t', 'id', [{ id: '1', a: 'y' }]);
    expect(await s.readAll('t')).toEqual([['1', 'y', '人']]);
  });

  it('updateById throws on missing or duplicate id, and on unknown column', async () => {
    const s = new MemoryTableStore();
    await s.addSheet('t', ['id', 'a']);
    await s.append('t', [{ id: '1' }, { id: '1' }]);
    await expect(s.updateById('t', 'id', [{ id: '2', a: 'x' }])).rejects.toThrow(/not found/i);
    await expect(s.updateById('t', 'id', [{ id: '1', a: 'x' }])).rejects.toThrow(/duplicate/i);
    await expect(s.append('t', [{ id: '3', zzz: 'x' }])).rejects.toThrow(/zzz/);
  });
});
