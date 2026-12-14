import { describe, expect, it } from 'vitest';
import { DEFAULT_MAJORS } from '../../src/domain/categories';
import { MemoryTableStore } from '../../src/store/memoryStore';
import { ensureSchema } from '../../src/store/ensureSchema';
import { HOUSEHOLD_SHEETS, PERSONAL_SHEETS, SCHEMA_VERSION } from '../../src/store/schema';

describe('ensureSchema', () => {
  it('creates all personal sheets and schemaVersion', async () => {
    const s = new MemoryTableStore();
    await ensureSchema(s, PERSONAL_SHEETS);
    expect((await s.listSheets()).sort()).toEqual(Object.keys(PERSONAL_SHEETS).sort());
    expect(await s.readHeader('明細')).toEqual(PERSONAL_SHEETS['明細']);
    expect(await s.readAll('設定')).toEqual([['schemaVersion', String(SCHEMA_VERSION)]]);
  });

  it('seeds household 費目 and is idempotent', async () => {
    const s = new MemoryTableStore();
    await ensureSchema(s, HOUSEHOLD_SHEETS);
    await ensureSchema(s, HOUSEHOLD_SHEETS);
    const rows = await s.readAll('費目');
    expect(rows.map((r) => r[0])).toEqual([...DEFAULT_MAJORS]);
    expect(rows[0]).toEqual(['食費', '[]', '']);
    expect(await s.readAll('設定')).toHaveLength(1);
  });

  it('adds missing sheet and appends missing column without losing data', async () => {
    const s = new MemoryTableStore();
    await s.addSheet('口座', ['口座ID', '名前']);
    await s.append('口座', [{ 口座ID: 'a1', 名前: 'カード' }]);
    await s.addSheet('設定', ['キー', '値']);
    await s.append('設定', [{ キー: 'schemaVersion', 値: '0' }, { キー: 'householdId', 値: 'h' }]);
    await ensureSchema(s, PERSONAL_SHEETS);
    expect(await s.readHeader('口座')).toEqual(PERSONAL_SHEETS['口座']);
    expect((await s.readAll('口座'))[0].slice(0, 2)).toEqual(['a1', 'カード']);
    expect(await s.listSheets()).toContain('残高');
    expect(await s.readAll('設定')).toEqual([['schemaVersion', '0'], ['householdId', 'h']]);
  });

  it('keeps a person-added column in place', async () => {
    const s = new MemoryTableStore();
    await s.addSheet('メンバー', ['メンバーID', '独自', '表示名']);
    await ensureSchema(s, HOUSEHOLD_SHEETS);
    expect(await s.readHeader('メンバー')).toEqual(['メンバーID', '独自', '表示名', 'メール', '担当グループ', '参加日時']);
  });
});
