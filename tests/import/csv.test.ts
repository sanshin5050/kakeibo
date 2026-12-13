import { describe, it, expect } from 'vitest';
import { parseCsv } from '../../src/import/csv';

describe('parseCsv', () => {
  it('parses quoted fields with commas and newlines', () => {
    expect(parseCsv('a,"b,c","d\ne"\r\n1,2,3')).toEqual([
      ['a', 'b,c', 'd\ne'],
      ['1', '2', '3'],
    ]);
  });
  it('parses escaped quotes', () => {
    expect(parseCsv('"say ""hi"""')).toEqual([['say "hi"']]);
  });
  it('drops trailing empty line', () => {
    expect(parseCsv('a,b\n1,2\n')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a,b\r\n1,2\r\n')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('parseCsv edge cases', () => {
  it('throws when input ends inside an open quote', () => {
    expect(() => parseCsv('a,"b\nc')).toThrow('CSVの引用符が閉じていません');
  });
  it('yields [""] for a blank mid-file line', () => {
    expect(parseCsv('a\n\nb')).toEqual([['a'], [''], ['b']]);
  });
});
