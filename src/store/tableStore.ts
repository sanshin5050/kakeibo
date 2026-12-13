/**
 * Storage abstraction over a spreadsheet-like set of tables. All cells are strings.
 *
 * Contract:
 * - Rows passed to append / updateById / replaceAll are laid out in the sheet's CURRENT header order.
 * - readAll excludes the header row.
 * - updateById replaces whole rows matched on `idColumn` (a header name) and throws if an id is not found.
 *   Cells of columns the app does not know (added by a person) are NOT merged by the store; callers
 *   (the repositories) must carry them over from the existing row.
 * - deleteById silently ignores ids that do not exist.
 * - replaceAll replaces all data rows and keeps the header.
 */
export interface TableStore {
  listSheets(): Promise<string[]>;
  addSheet(name: string, header: string[]): Promise<void>;
  readHeader(sheet: string): Promise<string[]>;
  setHeader(sheet: string, header: string[]): Promise<void>;
  readAll(sheet: string): Promise<string[][]>;
  append(sheet: string, rows: string[][]): Promise<void>;
  updateById(sheet: string, idColumn: string, rows: string[][]): Promise<void>;
  deleteById(sheet: string, idColumn: string, ids: string[]): Promise<void>;
  replaceAll(sheet: string, rows: string[][]): Promise<void>;
}
