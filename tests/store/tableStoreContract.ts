import { describe, expect, it } from 'vitest';
import type { TableStore } from '../../src/store/tableStore';

/** Behavioural contract every TableStore implementation must satisfy. */
export function runTableStoreContract(name: string, make: () => TableStore): void {
  describe(`${name} (TableStore contract)`, () => {
    it('lists sheets and reads the header', async () => {
      const s = make();
      await s.addSheet('明細', ['id', 'a']);
      await s.addSheet('b', ['x']);
      expect(await s.listSheets()).toEqual(['明細', 'b']);
      expect(await s.readHeader('明細')).toEqual(['id', 'a']);
      await s.setHeader('明細', ['id', 'a', 'c']);
      expect(await s.readHeader('明細')).toEqual(['id', 'a', 'c']);
    });

    it('append fills missing columns; updateById keeps columns not provided', async () => {
      const s = make();
      await s.addSheet('t', ['id', 'a', 'extra']);
      await s.append('t', [{ id: '1', a: 'x' }]);
      expect(await s.readAll('t')).toEqual([['1', 'x', '']]);
      await s.replaceAll('t', [['1', 'x', '人']]);
      await s.updateById('t', 'id', [{ id: '1', a: 'y' }]);
      expect(await s.readAll('t')).toEqual([['1', 'y', '人']]);
    });

    it('updateById throws on missing or duplicate id, and on unknown column', async () => {
      const s = make();
      await s.addSheet('t', ['id', 'a']);
      await s.append('t', [{ id: '1' }, { id: '1' }]);
      await expect(s.updateById('t', 'id', [{ id: '2', a: 'x' }])).rejects.toThrow(/not found/i);
      await expect(s.updateById('t', 'id', [{ id: '1', a: 'x' }])).rejects.toThrow(/duplicate/i);
      await expect(s.append('t', [{ id: '3', zzz: 'x' }])).rejects.toThrow(/zzz/);
      await expect(s.updateById('t', 'id', [{ id: '1', zzz: 'x' }])).rejects.toThrow(/zzz/);
    });

    it('deleteById removes rows and ignores unknown ids', async () => {
      const s = make();
      await s.addSheet('t', ['id', 'a']);
      await s.append('t', ['a', 'b', 'c', 'd'].map((id) => ({ id, a: id.toUpperCase() })));
      await s.deleteById('t', 'id', ['b', 'd', 'nope']);
      expect(await s.readAll('t')).toEqual([['a', 'A'], ['c', 'C']]);
    });

    it('replaceAll replaces rows and keeps the header', async () => {
      const s = make();
      await s.addSheet('t', ['id', 'a']);
      await s.append('t', [{ id: '1', a: 'x' }, { id: '2', a: 'y' }]);
      await s.replaceAll('t', [['9', 'z']]);
      expect(await s.readAll('t')).toEqual([['9', 'z']]);
      expect(await s.readHeader('t')).toEqual(['id', 'a']);
      await s.replaceAll('t', []);
      expect(await s.readAll('t')).toEqual([]);
    });

    it('keeps empty cells and blank rows in place', async () => {
      const s = make();
      await s.addSheet('t', ['id', 'a', 'b']);
      await s.replaceAll('t', [['1', '', ''], ['', '', ''], ['3', '', 'z']]);
      expect(await s.readAll('t')).toEqual([['1', '', ''], ['', '', ''], ['3', '', 'z']]);
      await s.updateById('t', 'id', [{ id: '3', a: 'q' }]);
      expect((await s.readAll('t'))[2]).toEqual(['3', 'q', 'z']);
    });
  });
}
