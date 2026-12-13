/** Tiny in-memory emulation of the Sheets v4 REST endpoints used by SheetsTableStore. */
/* eslint-disable @typescript-eslint/no-explicit-any -- test double parses loosely-typed JSON */
export interface Call { method: string; url: string; body: any }

function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

interface Rng { sheet: string; r0: number; c0: number; r1: number; c1: number }

function parseRange(raw: string): Rng {
  const m = /^'((?:[^']|'')*)'!(?:([A-Z]+)(\d*)(?::([A-Z]+)(\d*))?|(\d+):(\d+))$/.exec(raw);
  if (!m) throw new Error(`bad range ${raw}`);
  const sheet = m[1].replace(/''/g, "'");
  if (m[6]) return { sheet, r0: +m[6] - 1, c0: 0, r1: +m[7] - 1, c1: 1e9 };
  const c0 = colIndex(m[2]);
  const r0 = m[3] ? +m[3] - 1 : 0;
  const c1 = m[4] ? colIndex(m[4]) : c0;
  const r1 = m[5] ? +m[5] - 1 : m[4] ? 1e9 : r0;
  return { sheet, r0, c0, r1, c1 };
}

export function makeFakeSheets(spreadsheetId = 'SS') {
  const sheets: { id: number; title: string; grid: string[][] }[] = [];
  const calls: Call[] = [];
  let nextId = 1;
  let failWith: { status: number; message: string } | null = null;
  let failOnCall: { n: number; f: { status: number; message: string } } | null = null;

  const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status });
  const find = (title: string) => {
    const s = sheets.find((x) => x.title === title);
    if (!s) throw new Error(`no sheet ${title}`);
    return s;
  };
  const write = (r: Rng, values: string[][]) => {
    const s = find(r.sheet);
    values.forEach((row, i) => {
      const grid = (s.grid[r.r0 + i] ??= []);
      row.forEach((v, j) => {
        while (grid.length < r.c0 + j) grid.push('');
        grid[r.c0 + j] = v;
      });
    });
  };
  const trimmed = (rows: string[][]) => {
    const out = rows.map((r) => {
      const c = [...r];
      while (c.length && c[c.length - 1] === '') c.pop();
      return c;
    });
    while (out.length && out[out.length - 1].length === 0) out.pop();
    return out;
  };

  const fetchFn = async (url: string, init?: RequestInit): Promise<Response> => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(init.body as string) : undefined;
    calls.push({ method, url, body });
    if (failOnCall && calls.length === failOnCall.n) return json(failOnCall.f.status, { error: { message: failOnCall.f.message } });
    if (failWith) return json(failWith.status, { error: { message: failWith.message } });
    const u = new URL(url);
    const base = `/v4/spreadsheets/${spreadsheetId}`;
    const path = u.pathname;

    if (path === `${base}:batchUpdate`) {
      const replies: unknown[] = [];
      for (const req of body.requests) {
        if (req.addSheet) {
          const title = req.addSheet.properties.title;
          if (sheets.some((s) => s.title === title)) return json(400, { error: { message: 'already exists' } });
          const id = nextId++;
          sheets.push({ id, title, grid: [] });
          replies.push({ addSheet: { properties: { sheetId: id, title } } });
        } else if (req.deleteDimension) {
          const d = req.deleteDimension.range;
          const s = sheets.find((x) => x.id === d.sheetId)!;
          s.grid.splice(d.startIndex, d.endIndex - d.startIndex);
          replies.push({});
        }
      }
      return json(200, { replies });
    }
    if (path === base) {
      return json(200, { sheets: sheets.map((s) => ({ properties: { sheetId: s.id, title: s.title } })) });
    }
    if (path === `${base}/values:batchGet`) {
      const valueRanges = u.searchParams.getAll('ranges').map((raw) => {
        const r = parseRange(raw);
        const sh = find(r.sheet);
        const slice = sh.grid.slice(r.r0, r.r1 + 1).map((row) => (row ?? []).slice(r.c0, r.c1 + 1));
        const values = trimmed(slice);
        return values.length ? { range: raw, values } : { range: raw };
      });
      return json(200, { valueRanges });
    }
    if (path === `${base}/values:batchUpdate`) {
      for (const d of body.data) write(parseRange(d.range), d.values);
      return json(200, {});
    }
    const vm = /^\/v4\/spreadsheets\/[^/]+\/values\/(.+?)(:append|:clear)?$/.exec(path);
    if (vm) {
      const r = parseRange(decodeURIComponent(vm[1]));
      const s = find(r.sheet);
      if (vm[2] === ':clear') {
        s.grid.splice(r.r0, s.grid.length);
        return json(200, {});
      }
      if (vm[2] === ':append') {
        const start = trimmed(s.grid).length;
        write({ ...r, r0: start }, body.values);
        return json(200, {});
      }
      if (method === 'PUT') { write(r, body.values); return json(200, {}); }
      const slice = s.grid.slice(r.r0, r.r1 + 1).map((row) => (row ?? []).slice(r.c0, r.c1 + 1));
      const values = trimmed(slice);
      return json(200, values.length ? { values } : {});
    }
    return json(404, { error: { message: `unhandled ${method} ${url}` } });
  };

  return {
    fetchFn, calls,
    fail: (f: { status: number; message: string } | null) => { failWith = f; },
    /** Fail only the n-th request counted from now (1 = the next one). */
    failNth: (n: number, f: { status: number; message: string }) => { failOnCall = { n: calls.length + n, f }; },
  };
}
