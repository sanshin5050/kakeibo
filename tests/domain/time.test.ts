import { afterEach, describe, expect, it } from 'vitest';
import { localDate } from '../../src/domain/time';

const orig = process.env.TZ;
afterEach(() => { if (orig === undefined) delete process.env.TZ; else process.env.TZ = orig; });

describe('localDate', () => {
  it('formats the device-local date', () => {
    const iso = '2026-12-31T20:30:00.000Z';
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, '0');
    expect(localDate(iso)).toBe(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  });
  it('rolls over to the next day in JST', () => {
    process.env.TZ = 'Asia/Tokyo';
    expect(localDate('2026-12-31T20:30:00.000Z')).toBe('2027-01-01');
    expect(localDate('2026-12-13T00:00:00.000Z')).toBe('2026-12-13');
  });
});
