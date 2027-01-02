/**
 * @jest-environment node
 */
/**
 * The web app keeps its own copy of the few money-service rules it runs itself: the wallet ledger,
 * the lock order and retry, ending an unpaid order, operating hours and the proof-ticket contract. Each SHARED block must be
 * byte-identical (line endings aside), and only the imports may differ.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../../..');

const read = (file: string): string =>
  fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');

function sharedBlock(file: string): string {
  const text = read(file);
  const start = text.indexOf('// SHARED-BEGIN');
  const end = text.indexOf('// SHARED-END');
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end);
}

describe.each(['ledger', 'tx', 'release', 'hours', 'proof-contract'])(
  'twin: %s',
  (name) => {
    const web = `lib/remittance/${name}.ts`;
    const money = `money-service/src/remittance/remittance-${name}.ts`;

    it('has a byte-identical shared block', () => {
      expect(sharedBlock(web)).toBe(sharedBlock(money));
    });

    it('reads the Prisma types of its own client', () => {
      if (name === 'hours' || name === 'proof-contract') return;
      expect(read(web)).toContain("from '.prisma/non-market-client'");
      expect(read(money)).toContain("from '@prisma/client'");
    });
  }
);
