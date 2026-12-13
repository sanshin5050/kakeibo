/** RFC 4180 CSV parser. Accepts CRLF/LF; a trailing newline does not create an empty row.
 * A blank mid-file line yields `['']`. Throws if input ends inside an open quote. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let pending = false; // true when the current row has any content

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
      pending = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
      pending = true;
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      pending = false;
    } else {
      field += c;
      pending = true;
    }
  }
  if (inQuotes) throw new Error('CSVの引用符が閉じていません');
  if (pending) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}
