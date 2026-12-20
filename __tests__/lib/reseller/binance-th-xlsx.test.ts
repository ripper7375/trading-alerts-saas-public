/**
 * @jest-environment node
 */

/**
 * Milestone 6b: the dependency-free parser of the two Binance TH `.xlsx` exports, against synthetic
 * fixtures in the layout of the real files. No database.
 */

import { deflateRawSync } from 'zlib';

import { readZip, writeZip } from '@/lib/reseller/agreement-docx';
import {
  LEDGER_MAX_FILE_BYTES,
  LEDGER_MAX_ROWS,
  LedgerFileError,
  parseBinanceThXlsx,
} from '@/lib/reseller/binance-th-xlsx';

import {
  DEPOSIT_HEADERS,
  buildBinanceXlsx,
  row,
  txid,
} from '../../helpers/binance-th-xlsx';

/** The refusal code of a file that must not parse. */
function refusal(bytes: Buffer, direction?: 'DEPOSIT' | 'WITHDRAWAL'): string {
  try {
    parseBinanceThXlsx(bytes, direction);
  } catch (error) {
    if (error instanceof LedgerFileError) return error.code;
    throw error;
  }
  throw new Error('the file parsed');
}

const deposit = (rows = [row({})]) =>
  buildBinanceXlsx({ type: 'Deposit', rows });

describe('the two export layouts', () => {
  it('reads a deposit file with inline strings, converting UTC+7 to UTC', () => {
    const parsed = parseBinanceThXlsx(
      deposit([
        row({
          date: '2026-12-19 03:15:42',
          amount: '1,250.5',
          fee: '0.8',
          valueThb: '43,100.125',
          feeThb: '27.6',
          txid: txid('A1'),
        }),
      ])
    );
    expect(parsed.direction).toBe('DEPOSIT');
    expect(parsed.rows).toEqual([
      {
        excelRow: 6,
        txDateUtc: new Date('2026-12-18T20:15:42.000Z'),
        coin: 'USDT',
        amount: '1250.50000000',
        transactionFee: '0.80000000',
        address: 'TCompanyReceivingWa11etTestxxxxxxx',
        txid: txid('a1'),
        sourceAddress: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
        status: 'Completed',
        valueThb: '43100.13',
        feeValueThb: '27.60',
      },
    ]);
    expect(parsed.skippedRows).toBe(0);
  });

  it('reads a withdrawal file with shared strings and its "Amount" column', () => {
    const bytes = buildBinanceXlsx({
      type: 'Withdrawal',
      strings: 'shared',
      rows: [row({ amount: '75.25', source: '', txid: txid('b') })],
    });
    const parsed = parseBinanceThXlsx(bytes, 'WITHDRAWAL');
    expect(parsed.direction).toBe('WITHDRAWAL');
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toMatchObject({
      amount: '75.25000000',
      sourceAddress: null,
      txid: txid('b'),
    });
  });

  it('detects the direction from the header row when the banner is absent', () => {
    const bytes = buildBinanceXlsx({
      type: 'Withdrawal',
      banner: null,
      rows: [row({})],
    });
    expect(parseBinanceThXlsx(bytes).direction).toBe('WITHDRAWAL');
  });

  it('decodes XML entities and joins rich-text runs', () => {
    const bytes = buildBinanceXlsx({
      type: 'Deposit',
      rows: [row({ status: 'Completed & <ok>' })],
      mutateSheet: (xml) =>
        xml.replace(
          '<t>USDT</t>',
          '<r><t>US</t></r><r><t>&#68;&#x54;</t></r><rPh><t>x</t></rPh>'
        ),
    });
    expect(parseBinanceThXlsx(bytes).rows[0]).toMatchObject({
      coin: 'USDT',
      status: 'Completed & <ok>',
    });
  });

  it('accepts numeric cells and scientific notation without float noise', () => {
    const bytes = buildBinanceXlsx({
      type: 'Deposit',
      rows: [row({ amount: '777', fee: '888' })],
      mutateSheet: (xml) =>
        xml
          .replace(
            '<c r="C6" t="inlineStr"><is><t>777</t></is></c>',
            '<c r="C6"><v>0.10000000000000001</v></c>'
          )
          .replace(
            '<c r="D6" t="inlineStr"><is><t>888</t></is></c>',
            '<c r="D6"><v>1E-7</v></c>'
          ),
    });
    expect(parseBinanceThXlsx(bytes).rows[0]).toMatchObject({
      amount: '0.10000000',
      transactionFee: '0.00000010',
    });
  });

  it('treats an empty or dashed fee and THB value as not given', () => {
    const parsed = parseBinanceThXlsx(
      deposit([row({ fee: '', valueThb: '--', feeThb: '-' })])
    );
    expect(parsed.rows[0]).toMatchObject({
      transactionFee: null,
      valueThb: null,
      feeValueThb: null,
    });
  });
});

describe('rows that are not transactions', () => {
  it('ignores blank and note rows, and counts transaction rows without a 64-hex TXID', () => {
    const parsed = parseBinanceThXlsx(
      deposit([
        row({ txid: txid('c') }),
        row({ txid: 'Off-chain transfer 123456' }),
        row({ txid: `0x${txid('d')}` }),
        row({ txid: '' }),
      ])
    );
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.skippedRows).toBe(3);
  });

  it('keeps one row per TXID and reports a repeat that disagrees', () => {
    const parsed = parseBinanceThXlsx(
      deposit([
        row({ txid: txid('e'), amount: '10' }),
        row({ txid: txid('E'), amount: '10' }),
        row({ txid: txid('f'), amount: '10' }),
        row({ txid: txid('f'), amount: '12' }),
      ])
    );
    expect(parsed.rows.map((r) => r.txid)).toEqual([txid('e'), txid('f')]);
    expect(parsed.duplicateRows).toBe(2);
    expect(parsed.conflictingTxids).toEqual([txid('f')]);
  });
});

describe('refusals', () => {
  it('refuses wrong, reordered, extra or misplaced headers', () => {
    const renamed = DEPOSIT_HEADERS.map((h) => (h === 'Coin' ? 'Asset' : h));
    for (const headers of [
      renamed,
      [...DEPOSIT_HEADERS].reverse(),
      [...DEPOSIT_HEADERS, 'Extra'],
      DEPOSIT_HEADERS.slice(0, 9),
    ]) {
      expect(
        refusal(buildBinanceXlsx({ type: 'Deposit', headers, rows: [row({})] }))
      ).toBe('WRONG_HEADERS');
    }
    expect(
      refusal(
        buildBinanceXlsx({ type: 'Deposit', headerRow: 7, rows: [row({})] })
      )
    ).toBe('WRONG_HEADERS');
  });

  it('refuses a banner that contradicts the headers, or the chosen direction', () => {
    expect(
      refusal(
        buildBinanceXlsx({
          type: 'Deposit',
          banner: 'Transaction Type: Crypto Withdrawal',
          rows: [row({})],
        })
      )
    ).toBe('WRONG_HEADERS');
    expect(refusal(deposit(), 'WITHDRAWAL')).toBe('DIRECTION_MISMATCH');
  });

  it('refuses any formula cell, never using its cached value', () => {
    for (const formula of [
      '<c r="C6"><f>1+1</f><v>2</v></c>',
      '<c r="C6"><f t="shared" si="0"/><v>2</v></c>',
    ]) {
      const bytes = buildBinanceXlsx({
        type: 'Deposit',
        rows: [row({ amount: '777' })],
        mutateSheet: (xml) =>
          xml.replace(
            '<c r="C6" t="inlineStr"><is><t>777</t></is></c>',
            formula
          ),
      });
      expect(refusal(bytes)).toBe('FORMULA_REFUSED');
    }
  });

  it('refuses a bad date or amount on a transaction row, naming the row', () => {
    for (const bad of [
      row({ date: '18/12/2026 10:00' }),
      row({ date: '2026-02-30 10:00:00' }),
      row({ amount: '-5' }),
      row({ amount: 'lots' }),
      row({ amount: '' }),
      row({ coin: '' }),
      row({ amount: '1000000000000' }),
    ]) {
      expect(refusal(deposit([bad]))).toBe('BAD_ROW');
    }
    expect(() =>
      parseBinanceThXlsx(deposit([row({}), row({ date: 'x' })]))
    ).toThrow(/row 7/);
  });

  it('refuses a file over the row cap', () => {
    const rows = Array.from({ length: LEDGER_MAX_ROWS + 1 }, (_, i) =>
      row({ txid: i.toString(16).padStart(64, '0') })
    );
    expect(refusal(deposit(rows))).toBe('TOO_MANY_ROWS');
  });

  it('refuses a decompression bomb, whether the size is declared or lied about', () => {
    const huge = Buffer.alloc(25 * 1024 * 1024, 0x20);
    const honest = writeZip([{ name: 'xl/worksheets/sheet1.xml', data: huge }]);
    expect(honest.length).toBeLessThan(LEDGER_MAX_FILE_BYTES);
    expect(refusal(honest)).toBe('TOO_LARGE');

    // the same entry, but its headers claim 10 bytes
    const lying = Buffer.from(honest);
    const central = lying.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    lying.writeUInt32LE(10, 22);
    lying.writeUInt32LE(10, central + 24);
    expect(deflateRawSync(huge).length).toBeLessThan(lying.length);
    expect(refusal(lying)).toBe('TOO_LARGE');
  });

  it('refuses ZIP64, encrypted, oversized and non-ZIP files', () => {
    const good = deposit();
    const eocd = good.length - 22;

    const zip64 = Buffer.from(good);
    zip64.writeUInt32LE(0xffffffff, eocd + 16);
    expect(refusal(zip64)).toBe('NOT_XLSX');

    const encrypted = Buffer.from(good);
    const central = encrypted.readUInt32LE(eocd + 16);
    encrypted.writeUInt16LE(0x0801, central + 8);
    // the worksheet is the second entry: flag every central record
    let at = central;
    while (at < eocd) {
      encrypted.writeUInt16LE(0x0801, at + 8);
      at +=
        46 +
        encrypted.readUInt16LE(at + 28) +
        encrypted.readUInt16LE(at + 30) +
        encrypted.readUInt16LE(at + 32);
    }
    expect(refusal(encrypted)).toBe('NOT_XLSX');

    expect(refusal(Buffer.alloc(LEDGER_MAX_FILE_BYTES + 1))).toBe('TOO_LARGE');
    expect(refusal(Buffer.from('Date(UTC+7),Coin\n'))).toBe('NOT_XLSX');
    expect(refusal(Buffer.alloc(0))).toBe('NOT_XLSX');
  });

  it('refuses a workbook with several sheets, or with a DOCTYPE', () => {
    expect(
      refusal(
        buildBinanceXlsx({
          type: 'Deposit',
          rows: [row({})],
          extraEntries: [
            {
              name: 'xl/worksheets/sheet2.xml',
              data: Buffer.from('<worksheet/>'),
            },
          ],
        })
      )
    ).toBe('NOT_XLSX');
    expect(
      refusal(
        buildBinanceXlsx({
          type: 'Deposit',
          rows: [row({})],
          mutateSheet: (xml) =>
            xml.replace(
              '<worksheet',
              '<!DOCTYPE x [<!ENTITY a "b">]><worksheet'
            ),
        })
      )
    ).toBe('NOT_XLSX');
  });
});

describe('readZip without limits', () => {
  it('still reads what writeZip wrote (the agreement templates path)', () => {
    const entries = [{ name: 'a.xml', data: Buffer.from('<a/>') }];
    expect(readZip(writeZip(entries))).toEqual(entries);
  });
});
