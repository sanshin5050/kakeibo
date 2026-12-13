/* eslint-disable @typescript-eslint/no-explicit-any -- inspecting loosely-typed request bodies */
import { describe, expect, it } from 'vitest';
import { SheetsTableStore, columnLetters } from '../../src/google/sheetsStore';
import { runTableStoreContract } from '../store/tableStoreContract';
import { makeFakeSheets } from './fakeSheets';

runTableStoreContract('SheetsTableStore', () => new SheetsTableStore('SS', makeFakeSheets().fetchFn));

async function setup(header: string[]) {
  const fake = makeFakeSheets();
  const s = new SheetsTableStore('SS', fake.fetchFn);
  await s.addSheet('明細', header);
  fake.calls.length = 0;
  return { fake, s };
}

describe('SheetsTableStore requests', () => {
  it('append uses RAW', async () => {
    const { fake, s } = await setup(['id', 'a']);
    await s.append('明細', [{ id: '1', a: 'x' }]);
    const post = fake.calls.find((c) => c.method === 'POST')!;
    expect(post.url).toContain('valueInputOption=RAW');
    expect(post.url).toContain('insertDataOption=INSERT_ROWS');
  });

  it('deleteById deletes from bottom', async () => {
    const { fake, s } = await setup(['id']);
    await s.append('明細', ['a', 'b', 'c', 'd'].map((id) => ({ id })));
    fake.calls.length = 0;
    await s.deleteById('明細', 'id', ['b', 'd']);
    const batches = fake.calls.filter((c) => c.method === 'POST' && c.url.endsWith(':batchUpdate'));
    expect(batches).toHaveLength(1);
    const starts = batches[0].body.requests.map((r: any) => r.deleteDimension.range.startIndex);
    expect(starts).toEqual([4, 2]); // 0-based indexes (header is row 0): d then b
    expect(batches[0].body.requests[0].deleteDimension.range.dimension).toBe('ROWS');
    expect(await s.readAll('明細')).toEqual([['a'], ['c']]);
  });

  it('string beginning with = is stored as text', async () => {
    const { fake, s } = await setup(['id', 'name']);
    await s.append('明細', [{ id: '1', name: '=HYPERLINK("http://x","y")' }]);
    const post = fake.calls.find((c) => c.method === 'POST')!;
    expect(post.body.values[0][1]).toBe('=HYPERLINK("http://x","y")');
    expect(post.url).toContain('valueInputOption=RAW');
    expect((await s.readAll('明細'))[0][1]).toBe('=HYPERLINK("http://x","y")');
  });

  it('updateById writes only provided columns, with RAW', async () => {
    const { fake, s } = await setup(['id', 'a', 'b', 'c']);
    await s.append('明細', [{ id: '1', a: 'x', b: 'y', c: 'z' }]);
    fake.calls.length = 0;
    await s.updateById('明細', 'id', [{ id: '1', a: 'Q', c: 'W' }]);
    const post = fake.calls.find((c) => c.method === 'POST')!;
    expect(post.body.valueInputOption).toBe('RAW');
    expect(post.body.data.map((d: any) => d.range)).toEqual(["'明細'!A2:B2", "'明細'!D2"]);
  });

  it('quotes sheet names containing an apostrophe', async () => {
    const fake = makeFakeSheets();
    const s = new SheetsTableStore('SS', fake.fetchFn);
    await s.addSheet("it's", ['id']);
    await s.append("it's", [{ id: '1' }]);
    expect(await s.readAll("it's")).toEqual([['1']]);
  });

  it('throws with status and API message on non-2xx', async () => {
    const fake = makeFakeSheets();
    const s = new SheetsTableStore('SS', fake.fetchFn);
    fake.fail({ status: 403, message: 'quota exceeded' });
    await expect(s.listSheets()).rejects.toThrow(/403.*quota exceeded/);
  });

  it('columnLetters goes beyond Z', () => {
    expect([0, 25, 26, 27, 51, 52, 701, 702].map(columnLetters)).toEqual(['A', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA']);
  });

  it('loads every sheet with one spreadsheets.get and one values:batchGet, then serves reads from memory', async () => {
    const fake = makeFakeSheets();
    const w = new SheetsTableStore('SS', fake.fetchFn);
    await w.addSheet('a', ['id', 'x']);
    await w.addSheet('b', ['id', 'y']);
    await w.append('a', [{ id: '1', x: 'p' }]);
    const s = new SheetsTableStore('SS', fake.fetchFn); // a fresh instance has an empty cache
    fake.calls.length = 0;
    expect(await s.listSheets()).toEqual(['a', 'b']);
    expect(await s.readHeader('b')).toEqual(['id', 'y']);
    expect(await s.readAll('a')).toEqual([['1', 'p']]);
    expect(await s.readAll('b')).toEqual([]);
    expect(fake.calls.map((c) => c.method)).toEqual(['GET', 'GET']);
    expect(fake.calls[1].url).toContain('values:batchGet');
  });

  it('keeps the cache consistent across its own writes', async () => {
    const fake = makeFakeSheets();
    const s = new SheetsTableStore('SS', fake.fetchFn);
    await s.addSheet('a', ['id', 'x']);
    await s.listSheets();
    await s.append('a', [{ id: '1', x: 'p' }]);
    await s.append('a', [{ id: '2', x: 'q' }]);
    expect(await s.readAll('a')).toEqual([['1', 'p'], ['2', 'q']]);
    await s.updateById('a', 'id', [{ id: '1', x: 'z' }]);
    expect(await s.readAll('a')).toEqual([['1', 'z'], ['2', 'q']]);
    await s.deleteById('a', 'id', ['1']);
    expect(await s.readAll('a')).toEqual([['2', 'q']]);
    await s.setHeader('a', ['id', 'x', 'w']);
    expect(await s.readHeader('a')).toEqual(['id', 'x', 'w']);
  });

  it('replaceAll is one PUT that blanks leftover rows in the same request', async () => {
    const { fake, s } = await setup(['id', 'a']);
    await s.append('明細', ['1', '2', '3'].map((id) => ({ id, a: id })));
    fake.calls.length = 0;
    await s.replaceAll('明細', [['9', 'z']]);
    const writes = fake.calls.filter((c) => c.method !== 'GET');
    expect(writes).toHaveLength(1);
    expect(writes[0].method).toBe('PUT');
    expect(decodeURIComponent(writes[0].url)).toContain("'明細'!A2:ZZ4");
    expect(writes[0].body.values).toEqual([['9', 'z'], ['', ''], ['', '']]);
    expect(await new SheetsTableStore('SS', fake.fetchFn).readAll('明細')).toEqual([['9', 'z']]);
  });

  it('a failing replaceAll leaves the old rows untouched', async () => {
    const { fake, s } = await setup(['id', 'a']);
    await s.append('明細', [{ id: '1', a: 'x' }, { id: '2', a: 'y' }]);
    fake.failNth(2, { status: 500, message: 'boom' }); // 1st call re-reads the sheet, 2nd is the write
    await expect(s.replaceAll('明細', [['9', 'z']])).rejects.toThrow(/500/);
    expect(await new SheetsTableStore('SS', fake.fetchFn).readAll('明細')).toEqual([['1', 'x'], ['2', 'y']]);
  });
});
