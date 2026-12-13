/** A row keyed by header name. */
export type KeyedRow = Record<string, string>;

/**
 * Storage abstraction over a spreadsheet-like set of tables. All cells are strings.
 *
 * Contract:
 * - readAll returns string[][] in the sheet's current header order, excluding the header row.
 * - append takes keyed rows: only the given columns are written, missing columns become ''.
 * - updateById takes keyed rows: only the given columns are overwritten; columns NOT in the record
 *   (e.g. columns a person added to the sheet) keep their current cell. It throws if an id is not
 *   found, or if the id occurs more than once in the sheet.
 * - Keys that are not in the sheet's header make append / updateById throw.
 * - deleteById silently ignores ids that do not exist.
 * - replaceAll replaces all data rows (string[][] in current header order) and keeps the header.
 */
export interface TableStore {
  listSheets(): Promise<string[]>;
  addSheet(name: string, header: string[]): Promise<void>;
  readHeader(sheet: string): Promise<string[]>;
  setHeader(sheet: string, header: string[]): Promise<void>;
  readAll(sheet: string): Promise<string[][]>;
  append(sheet: string, rows: KeyedRow[]): Promise<void>;
  updateById(sheet: string, idColumn: string, rows: KeyedRow[]): Promise<void>;
  deleteById(sheet: string, idColumn: string, ids: string[]): Promise<void>;
  replaceAll(sheet: string, rows: string[][]): Promise<void>;
}
