/**
 * WP-B6: sales that never produce a Stripe invoice are counted from `Payment`.
 * Bank transfers are such sales, like dLocal's. The queries are raw SQL and no
 * database runs here, so the text is what is checked.
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';

const read = (file: string): string =>
  readFileSync(resolve(__dirname, '../../../..', file), 'utf8').replace(
    /\r\n/g,
    '\n'
  );

describe.each([
  ['lib/admin/analytics/revenue.ts', 2],
  ['lib/admin/analytics/threshold-sales.ts', 1],
  ['lib/admin/analytics/users.ts', 2],
])('%s', (file, queries) => {
  const source = read(file);

  it('counts bank transfers and remittance payments beside dLocal', () => {
    expect(
      source.match(
        /"provider" IN \('DLOCAL', 'BANK_TRANSFER', 'REMITTANCE_AGENT'\)/g
      )
    ).toHaveLength(queries);
    expect(source).not.toMatch(/"provider" = 'DLOCAL'/);
  });

  it('dates a sale by when the money arrived, where that is known', () => {
    expect(
      source.match(/COALESCE\("paidAt", "createdAt"\)/g)!.length
    ).toBeGreaterThanOrEqual(queries);
  });
});
