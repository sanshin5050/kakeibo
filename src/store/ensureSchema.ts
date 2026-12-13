import { DEFAULT_MAJORS } from '../domain/categories';
import type { TableStore } from './tableStore';
import { CATEGORIES, SCHEMA_VERSION, SETTINGS, toRow } from './schema';

/**
 * Creates missing sheets (with headers), appends missing columns to the end of existing headers
 * without touching data, seeds 費目 with DEFAULT_MAJORS when it is created, and writes
 * settings.schemaVersion if that key is missing.
 */
export async function ensureSchema(store: TableStore, sheets: Record<string, string[]>): Promise<void> {
  const existing = new Set(await store.listSheets());
  for (const [name, header] of Object.entries(sheets)) {
    if (!existing.has(name)) {
      await store.addSheet(name, header);
      if (name === CATEGORIES.name) {
        const rows = DEFAULT_MAJORS.map((major) => toRow(CATEGORIES, { major, minors: [], groupId: '' }));
        await store.append(name, rows);
      }
      continue;
    }
    const current = await store.readHeader(name);
    const missing = header.filter((h) => !current.includes(h));
    if (missing.length > 0) await store.setHeader(name, [...current, ...missing]);
  }
  if (SETTINGS.name in sheets) {
    const header = await store.readHeader(SETTINGS.name);
    const k = header.indexOf('キー');
    const v = header.indexOf('値');
    const rows = await store.readAll(SETTINGS.name);
    if (!rows.some((r) => r[k] === 'schemaVersion')) {
      const row = header.map(() => '');
      row[k] = 'schemaVersion';
      row[v] = String(SCHEMA_VERSION);
      await store.append(SETTINGS.name, [row]);
    }
  }
}
