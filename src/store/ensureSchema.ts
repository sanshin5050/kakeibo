import { DEFAULT_MAJORS } from '../domain/categories';
import type { TableStore } from './tableStore';
import { CATEGORIES, SCHEMA_VERSION, SETTINGS, toRow } from './schema';

/**
 * Creates missing sheets (with headers), appends missing columns to the end of existing headers
 * without touching data, seeds 費目 with DEFAULT_MAJORS when it is created, and writes
 * settings.schemaVersion if that key is missing.
 */
export async function ensureSchema(store: TableStore, sheets: Record<string, string[]>): Promise<void> {
  // Read everything first (one cached read for a Sheets store), then write.
  const existing = new Set(await store.listSheets());
  const current = new Map<string, string[]>();
  for (const name of Object.keys(sheets)) if (existing.has(name)) current.set(name, await store.readHeader(name));
  const settingsRows = SETTINGS.name in sheets && existing.has(SETTINGS.name) ? await store.readAll(SETTINGS.name) : [];

  const finalHeaders = new Map<string, string[]>();
  for (const [name, header] of Object.entries(sheets)) {
    const have = current.get(name);
    if (!have) {
      finalHeaders.set(name, header);
      await store.addSheet(name, header);
      if (name === CATEGORIES.name) {
        const rows = DEFAULT_MAJORS.map((major) => toRow(CATEGORIES, { major, minors: [], groupId: '' }));
        await store.append(name, rows);
      }
      continue;
    }
    const missing = header.filter((h) => !have.includes(h));
    finalHeaders.set(name, [...have, ...missing]);
    if (missing.length > 0) await store.setHeader(name, [...have, ...missing]);
  }
  if (SETTINGS.name in sheets) {
    const k = (finalHeaders.get(SETTINGS.name) as string[]).indexOf('キー');
    if (!settingsRows.some((r) => r[k] === 'schemaVersion')) {
      await store.append(SETTINGS.name, [{ キー: 'schemaVersion', 値: String(SCHEMA_VERSION) }]);
    }
  }
}
