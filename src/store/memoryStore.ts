import type { TableStore } from './tableStore';

interface Sheet { header: string[]; rows: string[][] }

export class MemoryTableStore implements TableStore {
  private sheets = new Map<string, Sheet>();

  private get(name: string): Sheet {
    const s = this.sheets.get(name);
    if (!s) throw new Error(`Sheet not found: ${name}`);
    return s;
  }

  private idIndex(s: Sheet, sheet: string, idColumn: string): number {
    const i = s.header.indexOf(idColumn);
    if (i < 0) throw new Error(`Column not found: ${sheet}.${idColumn}`);
    return i;
  }

  async listSheets(): Promise<string[]> { return [...this.sheets.keys()]; }

  async addSheet(name: string, header: string[]): Promise<void> {
    if (this.sheets.has(name)) throw new Error(`Sheet already exists: ${name}`);
    this.sheets.set(name, { header: [...header], rows: [] });
  }

  async readHeader(sheet: string): Promise<string[]> { return [...this.get(sheet).header]; }

  async setHeader(sheet: string, header: string[]): Promise<void> { this.get(sheet).header = [...header]; }

  async readAll(sheet: string): Promise<string[][]> { return this.get(sheet).rows.map((r) => [...r]); }

  async append(sheet: string, rows: string[][]): Promise<void> {
    this.get(sheet).rows.push(...rows.map((r) => [...r]));
  }

  async updateById(sheet: string, idColumn: string, rows: string[][]): Promise<void> {
    const s = this.get(sheet);
    const i = this.idIndex(s, sheet, idColumn);
    for (const row of rows) {
      const at = s.rows.findIndex((r) => r[i] === row[i]);
      if (at < 0) throw new Error(`Row not found: ${sheet}.${idColumn}=${row[i]}`);
      s.rows[at] = [...row];
    }
  }

  async deleteById(sheet: string, idColumn: string, ids: string[]): Promise<void> {
    const s = this.get(sheet);
    const i = this.idIndex(s, sheet, idColumn);
    const set = new Set(ids);
    s.rows = s.rows.filter((r) => !set.has(r[i]));
  }

  async replaceAll(sheet: string, rows: string[][]): Promise<void> {
    this.get(sheet).rows = rows.map((r) => [...r]);
  }
}
