import {
  parseTreasuryFile,
  TREASURY_BATCH_ROWS,
  treasuryBatches,
} from '@/lib/remittance/treasury-file';

const HEADER =
  'direction,rail,network,asset,amount,fee,txHashOrRef,valueThb,valueUsd,txDateUtc';

it('reads a CSV with quotes, CRLF, a byte-order mark and empty cells', () => {
  const rows = parseTreasuryFile(
    `\uFEFF${HEADER}\r\nWISE_IN,WISE_BUSINESS,,USD,100.50,,"ref, ""A""",,100.50,2027-01-02T10:00:00Z\r\n\r\n`
  );

  expect(rows).toEqual([
    {
      direction: 'WISE_IN',
      rail: 'WISE_BUSINESS',
      asset: 'USD',
      amount: '100.50',
      txHashOrRef: 'ref, "A"',
      valueUsd: '100.50',
      txDateUtc: '2027-01-02T10:00:00Z',
    },
  ]);
});

it('reads a JSON array and turns numbers into text', () => {
  expect(
    parseTreasuryFile('[{"asset":"USDT","amount":12.5,"fee":null}]')
  ).toEqual([{ asset: 'USDT', amount: '12.5' }]);
});

it.each([
  ['an unknown column', 'asset,secret\nUSDT,x', /Unknown column: secret/],
  ['a short row', 'asset,amount\nUSDT', /Row 2 has 1 cells/],
  ['an open quote', 'asset\n"USDT', /never closed/],
  ['JSON that is not a list of objects', '[1]', /must be an object/],
])('refuses %s', (_l, text, message) => {
  expect(() => parseTreasuryFile(text)).toThrow(message);
});

it('splits into batches the import route takes', () => {
  const rows = Array.from({ length: 450 }, (_, i) => ({ amount: String(i) }));

  const batches = treasuryBatches(rows);

  expect(TREASURY_BATCH_ROWS).toBe(200);
  expect(batches.map((batch) => batch.length)).toEqual([200, 200, 50]);
  expect(batches.flat()).toEqual(rows);
});
