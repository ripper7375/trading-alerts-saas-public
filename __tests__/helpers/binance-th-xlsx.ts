/**
 * Synthetic Binance TH export fixtures (Milestone 6b), built in memory in the layout of the real
 * files: four banner rows, the header on Excel row 5, data rows, a blank row and a note footer.
 * Strings are written inline (`t="inlineStr"`) or through `sharedStrings.xml`. Nothing here comes
 * from a real export: the wallet strings are test values (two are shared with the M6a specs).
 */

import { writeZip, type ZipEntry } from '@/lib/reseller/agreement-docx';

import { makeTronAddress } from './tron-address';

export const DEPOSIT_HEADERS = [
  'Date(UTC+7)',
  'Coin',
  'Receive amount',
  'TransactionFee',
  'Address',
  'TXID',
  'SourceAddress',
  'Status',
  'Receive amount-value in THB',
  'TransactionFee-value in THB',
];

export const WITHDRAWAL_HEADERS = DEPOSIT_HEADERS.map((header) =>
  header === 'Receive amount' ? 'Amount' : header
);

/** A valid Base58Check address (the checksum is checked now), generated for this test only. */
export const COMPANY_WALLET = makeTronAddress('company-receiving-wallet');
export const RESELLER_WALLET = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
export const PAYOUT_WALLET = 'TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj';
export const STRANGER_WALLET = 'TVj7RNVHy6thbM7BWdSe9G6gXwKhjhdNZS';

/** A 64-hex TXID made of one repeated character (or a short seed). */
export const txid = (seed: string): string => seed.repeat(64).slice(0, 64);

export interface RowInput {
  date?: string;
  coin?: string;
  amount?: string;
  fee?: string;
  address?: string;
  txid?: string;
  source?: string;
  status?: string;
  valueThb?: string;
  feeThb?: string;
}

export function row(input: RowInput): string[] {
  return [
    input.date ?? '2026-12-18 14:30:05',
    input.coin ?? 'USDT',
    input.amount ?? '100',
    input.fee ?? '0',
    input.address ?? COMPANY_WALLET,
    input.txid ?? txid('a'),
    input.source ?? RESELLER_WALLET,
    input.status ?? 'Completed',
    input.valueThb ?? '3450.50',
    input.feeThb ?? '0',
  ];
}

export interface FixtureOptions {
  type: 'Deposit' | 'Withdrawal';
  rows: string[][];
  strings?: 'inline' | 'shared';
  headers?: string[];
  /** The "Transaction Type" banner text; `null` leaves the banner row out. */
  banner?: string | null;
  /** Excel row of the header (the real files use 5). */
  headerRow?: number;
  /** Applied to the worksheet XML, for hostile variants. */
  mutateSheet?: (xml: string) => string;
  extraEntries?: ZipEntry[];
}

const escapeXml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const column = (index: number): string => String.fromCharCode(65 + index);

export function buildBinanceXlsx(options: FixtureOptions): Buffer {
  const shared: string[] = [];
  const mode = options.strings ?? 'inline';
  const headerRow = options.headerRow ?? 5;
  const headers =
    options.headers ??
    (options.type === 'Deposit' ? DEPOSIT_HEADERS : WITHDRAWAL_HEADERS);
  const banner =
    options.banner === undefined
      ? `Transaction Type: Crypto ${options.type}`
      : options.banner;

  const cellXml = (ref: string, value: string): string => {
    if (value === '') return `<c r="${ref}"/>`;
    if (mode === 'shared') {
      let index = shared.indexOf(value);
      if (index === -1) index = shared.push(value) - 1;
      return `<c r="${ref}" t="s"><v>${index}</v></c>`;
    }
    return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(value)}</t></is></c>`;
  };
  const rowXml = (number: number, values: string[]): string =>
    `<row r="${number}">${values
      .map((value, i) => cellXml(`${column(i)}${number}`, value))
      .join('')}</row>`;

  const rows = [
    rowXml(1, ['Name: Test Person']),
    rowXml(2, ['Email: person@example.test']),
    ...(banner === null ? [] : [rowXml(3, [banner])]),
    rowXml(4, ['Period: 2026-01-01 to 2026-12-20']),
    rowXml(headerRow, headers),
    ...options.rows.map((values, i) => rowXml(headerRow + 1 + i, values)),
    `<row r="${headerRow + options.rows.length + 1}"/>`,
    rowXml(headerRow + options.rows.length + 2, [
      'Note: this statement is for reference only.',
    ]),
  ];
  let sheet =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<sheetData>${rows.join('')}</sheetData></worksheet>`;
  if (options.mutateSheet) sheet = options.mutateSheet(sheet);

  const entries: ZipEntry[] = [
    {
      name: '[Content_Types].xml',
      data: Buffer.from('<?xml version="1.0"?><Types/>'),
    },
    { name: 'xl/worksheets/sheet1.xml', data: Buffer.from(sheet, 'utf8') },
  ];
  if (mode === 'shared') {
    entries.push({
      name: 'xl/sharedStrings.xml',
      data: Buffer.from(
        `<?xml version="1.0"?><sst>${shared
          .map((s) => `<si><t>${escapeXml(s)}</t></si>`)
          .join('')}</sst>`,
        'utf8'
      ),
    });
  }
  entries.push(...(options.extraEntries ?? []));
  return writeZip(entries);
}
