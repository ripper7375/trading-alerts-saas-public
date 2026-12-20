/**
 * Parser of the two Binance TH `.xlsx` exports, "Crypto Deposit" and "Crypto Withdrawal"
 * (Milestone 6b). No dependency: a `.xlsx` is a ZIP of XML parts, read with the bounded `readZip`.
 *
 * Layout of both files: banner rows 1-4 (account holder, transaction type), the header on Excel
 * row 5, data rows, then blank and note rows. The two differ in one header only: a deposit says
 * "Receive amount", a withdrawal says "Amount".
 *
 * The file is untrusted input, so it is refused rather than guessed at:
 *  - at most 5 MB, bounded decompression, no ZIP64, no encrypted entries, one worksheet;
 *  - a formula cell anywhere refuses the file (nothing is evaluated, no cached result is used);
 *  - a header row that is not exactly one of the two layouts refuses the file;
 *  - a transaction row (one with a 64-hex TXID) whose date or amount cannot be read refuses the file.
 * A row without a 64-hex TXID is not imported; those that carry a coin and an amount are counted.
 *
 * Pure module: no database, no `server-only`.
 *
 * @module lib/reseller/binance-th-xlsx
 */

import { ZipLimitError, readZip } from './agreement-docx';
import { ICT_OFFSET_HOURS } from './cutoff';

export type LedgerDirection = 'DEPOSIT' | 'WITHDRAWAL';

export const LEDGER_MAX_FILE_BYTES = 5 * 1024 * 1024;
export const LEDGER_MAX_ROWS = 5_000;

const ZIP_LIMITS = {
  maxEntries: 100,
  maxEntryBytes: 20 * 1024 * 1024,
  maxTotalBytes: 30 * 1024 * 1024,
};

/** The header is Excel row 5 in both exports. */
const HEADER_ROW = 5;
/** Banner, header, blank and note rows on top of the data cap. */
const MAX_SHEET_ROWS = LEDGER_MAX_ROWS + 100;

const headersWith = (amountHeader: string): readonly string[] => [
  'Date(UTC+7)',
  'Coin',
  amountHeader,
  'TransactionFee',
  'Address',
  'TXID',
  'SourceAddress',
  'Status',
  'Receive amount-value in THB',
  'TransactionFee-value in THB',
];

const HEADERS: Record<LedgerDirection, readonly string[]> = {
  DEPOSIT: headersWith('Receive amount'),
  WITHDRAWAL: headersWith('Amount'),
};

export type LedgerFileErrorCode =
  | 'NOT_XLSX'
  | 'TOO_LARGE'
  | 'TOO_MANY_ROWS'
  | 'WRONG_HEADERS'
  | 'DIRECTION_MISMATCH'
  | 'FORMULA_REFUSED'
  | 'BAD_ROW';

export class LedgerFileError extends Error {
  constructor(
    readonly code: LedgerFileErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'LedgerFileError';
  }
}

export interface ParsedLedgerRow {
  excelRow: number;
  txDateUtc: Date;
  coin: string;
  /** Decimal strings, never floats: 8 places for coin figures, 2 for THB. */
  amount: string;
  transactionFee: string | null;
  address: string;
  /** 64 hex, lower case. */
  txid: string;
  sourceAddress: string | null;
  status: string;
  valueThb: string | null;
  feeValueThb: string | null;
}

export interface ParsedLedgerFile {
  direction: LedgerDirection;
  /** One per TXID, the first occurrence. */
  rows: ParsedLedgerRow[];
  /** Rows with a coin and an amount but no 64-hex TXID (internal transfers, other formats). */
  skippedRows: number;
  /** Rows that repeated a TXID already in this file. */
  duplicateRows: number;
  /** TXIDs that appear twice with different figures: only the first row was kept. */
  conflictingTxids: string[];
}

// ─── XML ────────────────────────────────────────────────────────────────────────────────────────

interface XmlTag {
  /** The local name (namespace prefix removed). */
  name: string;
  attributes: string;
  closing: boolean;
  selfClosing: boolean;
  /** The text between the previous tag and this one. */
  textBefore: string;
}

/** Walks the tags of a part in one linear pass. Comments, CDATA and DTDs are refused. */
function* xmlTags(xml: string): Generator<XmlTag> {
  if (xml.includes('<!')) {
    throw new LedgerFileError('NOT_XLSX', 'Unsupported XML in the workbook');
  }
  const pattern = /<([^<>]*)>/g;
  let end = 0;
  for (let m = pattern.exec(xml); m; m = pattern.exec(xml)) {
    const textBefore = xml.slice(end, m.index);
    end = pattern.lastIndex;
    let body = m[1] ?? '';
    if (body.startsWith('?')) continue;
    const closing = body.startsWith('/');
    if (closing) body = body.slice(1);
    const selfClosing = body.endsWith('/');
    if (selfClosing) body = body.slice(0, -1);
    const space = body.search(/\s/);
    const fullName = space === -1 ? body : body.slice(0, space);
    yield {
      name: fullName.slice(fullName.indexOf(':') + 1),
      attributes: space === -1 ? '' : body.slice(space),
      closing,
      selfClosing,
      textBefore,
    };
  }
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function decodeXml(text: string): string {
  return text.replace(
    /&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos);/g,
    (whole, entity: string) => {
      if (!entity.startsWith('#')) return ENTITIES[entity] ?? whole;
      const code =
        entity[1] === 'x'
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10);
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
  );
}

const attribute = (attributes: string, name: string): string | null =>
  new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes)?.[1] ?? null;

/** The shared strings table: every `<t>` of an `<si>`, phonetic guides left out. */
function sharedStrings(xml: string): string[] {
  const strings: string[] = [];
  let current = '';
  let phonetic = false;
  for (const tag of xmlTags(xml)) {
    if (tag.name === 'rPh') phonetic = !tag.closing && !tag.selfClosing;
    else if (tag.name === 't' && tag.closing && !phonetic) {
      current += decodeXml(tag.textBefore);
    } else if (tag.name === 'si') {
      if (tag.closing || tag.selfClosing) strings.push(current);
      current = '';
    }
  }
  return strings;
}

/** `B12` -> 1. */
function columnIndex(reference: string): number | null {
  const letters = /^[A-Z]{1,3}(?=\d)/.exec(reference)?.[0];
  if (!letters) return null;
  let index = 0;
  for (const letter of letters)
    index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

/** Row number -> column index -> the cell's text. Empty cells are absent. */
function readSheet(
  xml: string,
  shared: readonly string[]
): Map<number, Map<number, string>> {
  const rows = new Map<number, Map<number, string>>();
  let rowNumber = 0;
  let cells = new Map<number, string>();
  let column = -1;
  let type = 'n';
  let value = '';
  let phonetic = false;

  for (const tag of xmlTags(xml)) {
    switch (tag.name) {
      case 'row':
        if (tag.closing) break;
        rowNumber = Number(attribute(tag.attributes, 'r') ?? rowNumber + 1);
        cells = new Map();
        column = -1;
        if (rows.has(rowNumber) || !Number.isInteger(rowNumber)) {
          throw new LedgerFileError('NOT_XLSX', 'Corrupt worksheet rows');
        }
        rows.set(rowNumber, cells);
        if (rows.size > MAX_SHEET_ROWS) {
          throw new LedgerFileError(
            'TOO_MANY_ROWS',
            `The file has more than ${LEDGER_MAX_ROWS} rows`
          );
        }
        break;
      case 'f':
        throw new LedgerFileError(
          'FORMULA_REFUSED',
          `Row ${rowNumber} holds a formula: upload the file as Binance TH exported it`
        );
      case 'rPh':
        phonetic = !tag.closing && !tag.selfClosing;
        break;
      case 'c':
        if (!tag.closing) {
          column =
            columnIndex(attribute(tag.attributes, 'r') ?? '') ?? column + 1;
          type = attribute(tag.attributes, 't') ?? 'n';
          value = '';
        }
        if (tag.closing) {
          const text = type === 's' ? shared[Number(value)] : value;
          if (text === undefined) {
            throw new LedgerFileError('NOT_XLSX', 'Corrupt shared strings');
          }
          if (text.trim() !== '') cells.set(column, text.trim());
        }
        break;
      case 'v':
        if (tag.closing) value = decodeXml(tag.textBefore);
        break;
      case 't':
        if (tag.closing && !phonetic) value += decodeXml(tag.textBefore);
        break;
      default:
        break;
    }
  }
  return rows;
}

function readWorkbook(bytes: Uint8Array): Map<number, Map<number, string>> {
  if (bytes.byteLength > LEDGER_MAX_FILE_BYTES) {
    throw new LedgerFileError('TOO_LARGE', 'The file is larger than 5 MB');
  }
  let parts: Map<string, Buffer>;
  try {
    parts = new Map(
      readZip(Buffer.from(bytes), ZIP_LIMITS).map((e) => [e.name, e.data])
    );
  } catch (error) {
    const bomb =
      error instanceof ZipLimitError ||
      (error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE';
    throw bomb
      ? new LedgerFileError('TOO_LARGE', 'The workbook unpacks to too much')
      : new LedgerFileError(
          'NOT_XLSX',
          'Not a readable .xlsx file (password-protected files are not supported)'
        );
  }

  const sheets = [...parts.keys()].filter((name) =>
    /^xl\/worksheets\/[^/]+\.xml$/.test(name)
  );
  if (sheets.length !== 1) {
    throw new LedgerFileError(
      'NOT_XLSX',
      'The workbook must hold exactly one sheet'
    );
  }
  const shared = parts.get('xl/sharedStrings.xml');
  return readSheet(
    (parts.get(sheets[0] as string) as Buffer).toString('utf8'),
    shared ? sharedStrings(shared.toString('utf8')) : []
  );
}

// ─── values ─────────────────────────────────────────────────────────────────────────────────────

/** `YYYY-MM-DD HH:mm[:ss]` (also a 2-digit year) in UTC+7, as the UTC instant; null if not one. */
function utcFromBangkok(text: string): Date | null {
  const m =
    /^(\d{4}|\d{2})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(
      text
    );
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m
    .slice(1)
    .map((part) => Number(part ?? 0)) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const full = year < 100 ? 2000 + year : year;
  const wall = new Date(Date.UTC(full, month - 1, day, hour, minute, second));
  // Date.UTC rolls 30 February into March: refuse anything that moved
  if (
    wall.getUTCMonth() !== month - 1 ||
    wall.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null;
  }
  return new Date(wall.getTime() - ICT_OFFSET_HOURS * 3_600_000);
}

/**
 * A non-negative figure as a fixed-point string with `scale` places (half-up), or null when the
 * cell is empty or dashed. `undefined` means it cannot be read or does not fit the column.
 */
function decimal(
  text: string,
  scale: number,
  maxIntegerDigits: number
): string | null | undefined {
  let plain = text.replace(/,/g, '').trim();
  if (plain === '' || /^(-{1,2}|n\/a)$/i.test(plain)) return null;
  if (!/^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d{1,2})?$/.test(plain)) return undefined;
  if (/[eE]/.test(plain)) {
    const value = Number(plain);
    if (!(value < 1e15)) return undefined;
    plain = value.toFixed(scale + 2);
  }
  const [whole = '', fraction = ''] = plain.split('.');
  if (whole.replace(/^0+/, '').length > maxIntegerDigits) return undefined;
  let units = BigInt(
    `${whole || '0'}${fraction.slice(0, scale).padEnd(scale, '0')}`
  );
  if ((fraction[scale] ?? '0') >= '5') units += BigInt(1);
  const digits = units.toString().padStart(scale + 1, '0');
  const integer = digits.slice(0, -scale);
  if (integer.length > maxIntegerDigits) return undefined;
  return `${integer}.${digits.slice(-scale)}`;
}

const TXID_PATTERN = /^[0-9a-fA-F]{64}$/;
const COIN_MAX = 20;
const TEXT_MAX = 200;

function directionOf(rows: Map<number, Map<number, string>>): LedgerDirection {
  const header = rows.get(HEADER_ROW);
  const direction = (['DEPOSIT', 'WITHDRAWAL'] as const).find(
    (candidate) =>
      header?.size === HEADERS[candidate].length &&
      HEADERS[candidate].every((name, i) => header.get(i) === name)
  );
  if (!direction) {
    throw new LedgerFileError(
      'WRONG_HEADERS',
      `Row ${HEADER_ROW} is not the header of a Binance TH deposit or withdrawal export`
    );
  }
  let banner = '';
  for (let r = 1; r < HEADER_ROW; r += 1) {
    banner += ` ${[...(rows.get(r)?.values() ?? [])].join(' ')}`;
  }
  const stated = /Transaction Type\s*:?\s*Crypto\s+(Deposit|Withdrawal)/i.exec(
    banner
  )?.[1];
  if (stated && stated.toUpperCase() !== direction) {
    throw new LedgerFileError(
      'WRONG_HEADERS',
      `The file says "Crypto ${stated}" but its columns are a ${direction.toLowerCase()} export`
    );
  }
  return direction;
}

const sameFigures = (a: ParsedLedgerRow, b: ParsedLedgerRow): boolean =>
  a.coin === b.coin && a.amount === b.amount && a.address === b.address;

/**
 * Parses one export. `expected` is the direction the admin chose; a file of the other kind is
 * refused. Without it the direction comes from the header row and the banner.
 */
export function parseBinanceThXlsx(
  bytes: Uint8Array,
  expected?: LedgerDirection
): ParsedLedgerFile {
  const sheet = readWorkbook(bytes);
  const direction = directionOf(sheet);
  if (expected && expected !== direction) {
    throw new LedgerFileError(
      'DIRECTION_MISMATCH',
      `This is a ${direction.toLowerCase()} export, not a ${expected.toLowerCase()} one`
    );
  }

  const byTxid = new Map<string, ParsedLedgerRow>();
  const conflicting = new Set<string>();
  let skippedRows = 0;
  let duplicateRows = 0;
  let transactionRows = 0;

  const numbers = [...sheet.keys()]
    .filter((r) => r > HEADER_ROW)
    .sort((a, b) => a - b);
  for (const excelRow of numbers) {
    const cells = sheet.get(excelRow) as Map<number, string>;
    const cell = (i: number): string => cells.get(i) ?? '';
    const txidCell = cell(5);
    const isTransaction = TXID_PATTERN.test(txidCell);
    if (!isTransaction && !(cell(1) && cell(2))) continue; // blank or note row

    transactionRows += 1;
    if (transactionRows > LEDGER_MAX_ROWS) {
      throw new LedgerFileError(
        'TOO_MANY_ROWS',
        `The file has more than ${LEDGER_MAX_ROWS} rows`
      );
    }
    if (!isTransaction) {
      skippedRows += 1;
      continue;
    }

    const bad = (what: string): LedgerFileError =>
      new LedgerFileError(
        'BAD_ROW',
        `Cannot read the ${what} in row ${excelRow}`
      );
    const figure = (i: number, scale: number, what: string): string | null => {
      const value = decimal(cell(i), scale, 12);
      if (value === undefined) throw bad(what);
      return value;
    };

    const txDateUtc = utcFromBangkok(cell(0));
    if (!txDateUtc) throw bad('date');
    const coin = cell(1).toUpperCase();
    if (!coin || coin.length > COIN_MAX) throw bad('coin');
    const amount = figure(2, 8, 'amount');
    if (amount === null) throw bad('amount');
    const address = cell(4);
    const sourceAddress = cell(6) || null;
    const status = cell(7);
    if (
      [address, sourceAddress ?? '', status].some((t) => t.length > TEXT_MAX)
    ) {
      throw bad('text');
    }

    const parsed: ParsedLedgerRow = {
      excelRow,
      txDateUtc,
      coin,
      amount,
      transactionFee: figure(3, 8, 'transaction fee'),
      address,
      txid: txidCell.toLowerCase(),
      sourceAddress,
      status,
      valueThb: figure(8, 2, 'THB value'),
      feeValueThb: figure(9, 2, 'THB fee value'),
    };
    const earlier = byTxid.get(parsed.txid);
    if (!earlier) byTxid.set(parsed.txid, parsed);
    else {
      duplicateRows += 1;
      if (!sameFigures(earlier, parsed)) conflicting.add(parsed.txid);
    }
  }

  return {
    direction,
    rows: [...byTxid.values()],
    skippedRows,
    duplicateRows,
    conflictingTxids: [...conflicting],
  };
}
