/**
 * @jest-environment node
 */

/**
 * Milestone 6b: the ledger table's schema and migration, compared as files (the migration runs on a
 * real PostgreSQL in crypto-ledger.pg.spec.ts). The table is the admin console's alone.
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '..', '..', '..');
const read = (rel: string): string =>
  readFileSync(resolve(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

const sql = read(
  'prisma/migrations/20261220010000_binance_th_crypto_ledger/migration.sql'
);
const statements = sql.replace(/^\s*--.*$/gm, '');

describe('the Binance TH ledger migration', () => {
  it('states NOT APPLIED and only creates and constrains its own table', () => {
    expect(sql).toContain('NOT APPLIED');
    const touched = [...statements.matchAll(/(?:TABLE|ON) "(\w+)"/g)].map(
      (m) => m[1]
    );
    expect(new Set(touched)).toEqual(new Set(['BinanceThLedgerEntry']));
    expect(statements).not.toMatch(/\b(GRANT|DROP|UPDATE|DELETE|INSERT)\b/);
  });

  it('has the named CHECKs and the unique (direction, txid)', () => {
    for (const name of ['direction', 'matchStatus', 'txid']) {
      expect(statements).toContain(
        `CONSTRAINT "BinanceThLedgerEntry_${name}_chk"`
      );
    }
    expect(statements).toContain(
      'CREATE UNIQUE INDEX "BinanceThLedgerEntry_direction_txid_key" ON "BinanceThLedgerEntry"("direction", "txid")'
    );
  });

  it('is granted to and mirrored by no other service', () => {
    for (const file of [
      'prisma/roles/roles.sql',
      'money-service/prisma/schema.prisma',
      'operation-service/prisma/schema.prisma',
    ]) {
      expect(read(file)).not.toContain('BinanceThLedgerEntry');
    }
  });
});
