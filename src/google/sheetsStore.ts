import type { KeyedRow, TableStore } from '../store/tableStore';

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const API = 'https://sheets.googleapis.com/v4/spreadsheets';
const LAST_COL = 'ZZ';

/** 0 -> A, 25 -> Z, 26 -> AA, ... */
export function columnLetters(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

const quote = (sheet: string) => `'${sheet.replace(/'/g, "''")}'`;

export class SheetsTableStore implements TableStore {
  constructor(private readonly spreadsheetId: string, private readonly fetchFn: FetchFn) {}

  private get base(): string { return `${API}/${this.spreadsheetId}`; }

  private async call<T>(method: string, url: string, body?: unknown): Promise<T> {
    const init: RequestInit = { method };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers = { 'Content-Type': 'application/json' };
    }
    const res = await this.fetchFn(url, init);
    if (!res.ok) {
      let msg = '';
      try { msg = ((await res.json()) as { error?: { message?: string } }).error?.message ?? ''; } catch { /* not JSON */ }
      throw new Error(`Sheets API error ${res.status}: ${msg}`);
    }
    return (await res.json()) as T;
  }

  private valuesUrl(range: string, suffix = '', query = ''): string {
    return `${this.base}/values/${encodeURIComponent(range)}${suffix}${query}`;
  }

  private async getRows(range: string): Promise<string[][]> {
    const data = await this.call<{ values?: string[][] }>('GET', this.valuesUrl(range, '', '?majorDimension=ROWS'));
    return data.values ?? [];
  }

  async listSheets(): Promise<string[]> {
    const data = await this.call<{ sheets?: { properties: { title: string } }[] }>('GET', `${this.base}?fields=sheets.properties.title`);
    return (data.sheets ?? []).map((s) => s.properties.title);
  }

  async addSheet(name: string, header: string[]): Promise<void> {
    await this.call<unknown>('POST', `${this.base}:batchUpdate`, { requests: [{ addSheet: { properties: { title: name } } }] });
    await this.setHeader(name, header);
  }

  async readHeader(sheet: string): Promise<string[]> {
    const rows = await this.getRows(`${quote(sheet)}!A1:${LAST_COL}1`);
    return rows[0] ?? [];
  }

  async setHeader(sheet: string, header: string[]): Promise<void> {
    await this.call<unknown>('PUT', this.valuesUrl(`${quote(sheet)}!A1`, '', '?valueInputOption=RAW'), { values: [header] });
  }

  /** Header plus data rows, each padded to the header length (blank rows in the middle are kept). */
  private async readTable(sheet: string): Promise<{ header: string[]; rows: string[][] }> {
    const all = await this.getRows(`${quote(sheet)}!A1:${LAST_COL}`);
    const header = all[0] ?? [];
    const rows = all.slice(1).map((r) => header.map((_, i) => r[i] ?? ''));
    return { header, rows };
  }

  async readAll(sheet: string): Promise<string[][]> {
    return (await this.readTable(sheet)).rows;
  }

  private checkKeys(sheet: string, header: string[], row: KeyedRow): void {
    for (const k of Object.keys(row)) {
      if (!header.includes(k)) throw new Error(`Column not found: ${sheet}.${k}`);
    }
  }

  async append(sheet: string, rows: KeyedRow[]): Promise<void> {
    if (rows.length === 0) return;
    const header = await this.readHeader(sheet);
    for (const r of rows) this.checkKeys(sheet, header, r);
    const values = rows.map((r) => header.map((h) => r[h] ?? ''));
    await this.call<unknown>(
      'POST',
      this.valuesUrl(`${quote(sheet)}!A1`, ':append', '?valueInputOption=RAW&insertDataOption=INSERT_ROWS'),
      { values },
    );
  }

  async updateById(sheet: string, idColumn: string, rows: KeyedRow[]): Promise<void> {
    if (rows.length === 0) return;
    const { header, rows: data } = await this.readTable(sheet);
    const idIdx = header.indexOf(idColumn);
    if (idIdx < 0) throw new Error(`Column not found: ${sheet}.${idColumn}`);
    const updates: { range: string; values: string[][] }[] = [];
    for (const row of rows) {
      this.checkKeys(sheet, header, row);
      const id = row[idColumn];
      const hits: number[] = [];
      data.forEach((r, i) => { if (r[idIdx] === id) hits.push(i); });
      if (hits.length === 0) throw new Error(`Row not found: ${sheet}.${idColumn}=${id}`);
      if (hits.length > 1) throw new Error(`Duplicate id: ${sheet}.${idColumn}=${id}`);
      const sheetRow = hits[0] + 2;
      // One range per contiguous run of provided columns; other columns are never written.
      let c = 0;
      while (c < header.length) {
        if (!(header[c] in row)) { c++; continue; }
        const start = c;
        const vals: string[] = [];
        while (c < header.length && header[c] in row) vals.push(row[header[c++]]);
        const a = `${columnLetters(start)}${sheetRow}`;
        const range = vals.length === 1 ? a : `${a}:${columnLetters(c - 1)}${sheetRow}`;
        updates.push({ range: `${quote(sheet)}!${range}`, values: [vals] });
      }
    }
    if (updates.length === 0) return;
    await this.call<unknown>('POST', `${this.base}/values:batchUpdate`, { valueInputOption: 'RAW', data: updates });
  }

  async deleteById(sheet: string, idColumn: string, ids: string[]): Promise<void> {
    const { header, rows } = await this.readTable(sheet);
    const idIdx = header.indexOf(idColumn);
    if (idIdx < 0) throw new Error(`Column not found: ${sheet}.${idColumn}`);
    const set = new Set(ids);
    const targets: number[] = [];
    rows.forEach((r, i) => { if (set.has(r[idIdx])) targets.push(i + 1); }); // 0-based sheet row index
    if (targets.length === 0) return;
    const meta = await this.call<{ sheets?: { properties: { sheetId: number; title: string } }[] }>('GET', `${this.base}?fields=sheets.properties`);
    const found = (meta.sheets ?? [])
      .find((s) => s.properties.title === sheet);
    if (!found) throw new Error(`Sheet not found: ${sheet}`);
    const requests = targets.sort((a, b) => b - a).map((startIndex) => ({
      deleteDimension: { range: { sheetId: found.properties.sheetId, dimension: 'ROWS', startIndex, endIndex: startIndex + 1 } },
    }));
    await this.call<unknown>('POST', `${this.base}:batchUpdate`, { requests });
  }

  async replaceAll(sheet: string, rows: string[][]): Promise<void> {
    await this.call<unknown>('POST', this.valuesUrl(`${quote(sheet)}!A2:${LAST_COL}`, ':clear'), {});
    if (rows.length === 0) return;
    await this.call<unknown>('PUT', this.valuesUrl(`${quote(sheet)}!A2`, '', '?valueInputOption=RAW'), { values: rows });
  }
}
