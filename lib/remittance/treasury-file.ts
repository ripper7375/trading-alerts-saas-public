/**
 * Reading a treasury export for `POST /api/admin/remittance/treasury/import` (M3 API): a CSV with a
 * header row, or a JSON array, split into the batches the route takes. Nothing is guessed: an
 * unknown column or a row with a different number of cells is an error, and money-service
 * validates every value. Pure.
 *
 * @module lib/remittance/treasury-file
 */

/** The most rows one import request takes (money-service's `TREASURY_IMPORT_MAX_ROWS`). */
export const TREASURY_BATCH_ROWS = 200;

export const TREASURY_COLUMNS = [
  'direction',
  'rail',
  'network',
  'asset',
  'amount',
  'fee',
  'txHashOrRef',
  'valueThb',
  'valueUsd',
  'txDateUtc',
] as const;

export type TreasuryFileRow = Partial<
  Record<(typeof TREASURY_COLUMNS)[number], string>
>;

/** RFC 4180 cells: quotes, doubled quotes and line breaks inside quotes. */
function csvRecords(text: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      record.push(cell);
      cell = '';
    } else if (char === '\n') {
      record.push(cell.replace(/\r$/, ''));
      records.push(record);
      record = [];
      cell = '';
    } else cell += char;
  }
  if (quoted) throw new Error('A quote is never closed');
  if (cell !== '' || record.length > 0) {
    record.push(cell.replace(/\r$/, ''));
    records.push(record);
  }
  return records.filter((cells) => cells.some((value) => value.trim() !== ''));
}

/** An empty cell leaves its field out. */
function rowOf(entries: Array<[string, unknown]>): TreasuryFileRow {
  const row: Record<string, string> = {};
  for (const [name, value] of entries) {
    if (!(TREASURY_COLUMNS as readonly string[]).includes(name)) {
      throw new Error(`Unknown column: ${name}`);
    }
    const text = value === null || value === undefined ? '' : String(value);
    if (text.trim() !== '') row[name] = text.trim();
  }
  return row;
}

export function parseTreasuryFile(text: string): TreasuryFileRow[] {
  const body = text.replace(/^\uFEFF/, '').trim();
  if (body === '') return [];
  if (body.startsWith('[')) {
    const parsed = JSON.parse(body) as unknown;
    if (!Array.isArray(parsed)) throw new Error('JSON must be an array');
    return parsed.map((item) => {
      if (!item || typeof item !== 'object') {
        throw new Error('Every JSON entry must be an object');
      }
      return rowOf(Object.entries(item));
    });
  }
  const [header, ...records] = csvRecords(body);
  if (!header) return [];
  const names = header.map((name) => name.trim());
  return records.map((cells, index) => {
    if (cells.length !== names.length) {
      throw new Error(
        `Row ${index + 2} has ${cells.length} cells, the header has ${names.length}`
      );
    }
    return rowOf(names.map((name, i) => [name, cells[i]]));
  });
}

export function treasuryBatches(
  rows: TreasuryFileRow[],
  size: number = TREASURY_BATCH_ROWS
): TreasuryFileRow[][] {
  const batches: TreasuryFileRow[][] = [];
  for (let i = 0; i < rows.length; i += size) {
    batches.push(rows.slice(i, i + size));
  }
  return batches;
}
