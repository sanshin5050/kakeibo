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

interface Table { header: string[]; rows: string[][] }

function toTable(all: string[][]): Table {
  return { header: all[0] ?? [], rows: all.slice(1) };
}

/** Header plus data rows, each padded to the header length (blank rows in the middle are kept). */
function padded(t: Table): Table {
  return { header: t.header, rows: t.rows.map((r) => t.header.map((_, i) => r[i] ?? '')) };
}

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

  // Read cache. Sheets allows only ~60 reads/min/user, so a file is loaded with one
  // spreadsheets.get plus one values:batchGet and then served from memory. Writes keep the
  // cache in step (addSheet/setHeader/append) or drop the affected sheet (everything that
  // needs fresh row positions re-reads that single sheet anyway).
  private sheetIds: Map<string, number> | null = null;
  private tables = new Map<string, Table>();

  private async loadAll(): Promise<void> {
    const meta = await this.call<{ sheets?: { properties: { sheetId: number; title: string } }[] }>(
      'GET', `${this.base}?fields=sheets.properties`);
    const titles = (meta.sheets ?? []).map((s) => s.properties);
    this.sheetIds = new Map(titles.map((p) => [p.title, p.sheetId]));
    this.tables = new Map();
    if (titles.length === 0) return;
    const query = titles.map((p) => `ranges=${encodeURIComponent(`${quote(p.title)}!A1:${LAST_COL}`)}`).join('&');
    const data = await this.call<{ valueRanges?: { values?: string[][] }[] }>(
      'GET', `${this.base}/values:batchGet?majorDimension=ROWS&${query}`);
    titles.forEach((p, i) => this.tables.set(p.title, toTable(data.valueRanges?.[i]?.values ?? [])));
  }

  private async fetchTable(sheet: string): Promise<Table> {
    const t = toTable(await this.getRows(`${quote(sheet)}!A1:${LAST_COL}`));
    this.tables.set(sheet, t);
    return t;
  }

  private async table(sheet: string): Promise<Table> {
    if (this.sheetIds === null) await this.loadAll();
    return this.tables.get(sheet) ?? (await this.fetchTable(sheet));
  }

  async listSheets(): Promise<string[]> {
    if (this.sheetIds === null) await this.loadAll();
    return [...(this.sheetIds as Map<string, number>).keys()];
  }

  async addSheet(name: string, header: string[]): Promise<void> {
    const res = await this.call<{ replies?: { addSheet?: { properties?: { sheetId?: number } } }[] }>(
      'POST', `${this.base}:batchUpdate`, { requests: [{ addSheet: { properties: { title: name } } }] });
    const sheetId = res.replies?.[0]?.addSheet?.properties?.sheetId;
    if (this.sheetIds !== null && sheetId !== undefined) this.sheetIds.set(name, sheetId);
    else this.sheetIds = null; // unknown id: reload on the next read
    await this.setHeader(name, header);
    this.tables.set(name, { header: [...header], rows: [] });
  }

  async readHeader(sheet: string): Promise<string[]> {
    return [...(await this.table(sheet)).header];
  }

  async setHeader(sheet: string, header: string[]): Promise<void> {
    await this.call<unknown>('PUT', this.valuesUrl(`${quote(sheet)}!A1`, '', '?valueInputOption=RAW'), { values: [header] });
    const t = this.tables.get(sheet);
    if (t) t.header = [...header];
  }

  async readAll(sheet: string): Promise<string[][]> {
    const t = await this.table(sheet);
    return t.rows.map((r) => t.header.map((_, i) => r[i] ?? ''));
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
    this.tables.get(sheet)?.rows.push(...values);
  }

  async updateById(sheet: string, idColumn: string, rows: KeyedRow[]): Promise<void> {
    if (rows.length === 0) return;
    const { header, rows: data } = padded(await this.fetchTable(sheet));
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
    this.tables.delete(sheet);
  }

  async deleteById(sheet: string, idColumn: string, ids: string[]): Promise<void> {
    const { header, rows } = padded(await this.fetchTable(sheet));
    const idIdx = header.indexOf(idColumn);
    if (idIdx < 0) throw new Error(`Column not found: ${sheet}.${idColumn}`);
    const set = new Set(ids);
    const targets: number[] = [];
    rows.forEach((r, i) => { if (set.has(r[idIdx])) targets.push(i + 1); }); // 0-based sheet row index
    if (targets.length === 0) return;
    if (this.sheetIds === null) await this.loadAll();
    const sheetId = this.sheetIds?.get(sheet);
    if (sheetId === undefined) throw new Error(`Sheet not found: ${sheet}`);
    const requests = targets.sort((a, b) => b - a).map((startIndex) => ({
      deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex, endIndex: startIndex + 1 } },
    }));
    await this.call<unknown>('POST', `${this.base}:batchUpdate`, { requests });
    this.tables.delete(sheet);
  }

  /**
   * One values.update PUT over A2:ZZ{n}: new rows followed by blank rows up to the previous row count,
   * so a failure leaves the old content intact and success never leaves leftovers.
   */
  async replaceAll(sheet: string, rows: string[][]): Promise<void> {
    const { header, rows: old } = padded(await this.fetchTable(sheet));
    const total = Math.max(old.length, rows.length);
    if (total === 0) return;
    const width = Math.max(header.length, 1);
    const values = Array.from({ length: total }, (_, i) =>
      Array.from({ length: Math.max(width, rows[i]?.length ?? 0) }, (_, c) => rows[i]?.[c] ?? ''));
    await this.call<unknown>('PUT', this.valuesUrl(`${quote(sheet)}!A2:${LAST_COL}${total + 1}`, '', '?valueInputOption=RAW'), { values });
    this.tables.delete(sheet);
  }
}
