/**
 * @jest-environment node
 */
/**
 * Reseller claim-on-redeem (Stage 1): the schema and the hand-written migration. No database: it
 * compares files.
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '..', '..', '..');
const read = (rel: string): string =>
  readFileSync(resolve(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

const schema = read('prisma/non-market-data/schema.prisma');
const migration = (): string =>
  read(
    'prisma/migrations/20261226000000_reseller_claim_on_redeem/migration.sql'
  );

/** The text of one `model X { ... }` block, comments removed. */
function model(name: string): string {
  const match = new RegExp(`\\nmodel ${name} \\{[\\s\\S]*?\\n\\}`).exec(schema);
  if (!match) throw new Error(`model ${name} not found`);
  return match[0].replace(/\/\/.*$/gm, '').replace(/[ \t]+/g, ' ');
}

describe('schema', () => {
  it('adds the claim columns and their index to ResellerCode', () => {
    const code = model('ResellerCode');
    for (const field of [
      'claimedByUserId String?',
      'claimedAt DateTime?',
      'claimedCountry String?',
      'claimBlockedNotifiedAt DateTime?',
      'claimClosedNotifiedAt DateTime?',
    ]) {
      expect(code).toContain(field);
    }
    expect(code).toContain('@@index([claimedByUserId])');
  });

  it('adds the raised ceiling to ResellerProfile', () => {
    expect(model('ResellerProfile')).toContain('raisedUnpaidCap Int?');
  });

  it('declares ResellerCodeReport', () => {
    const report = model('ResellerCodeReport');
    for (const field of [
      'reporterUserId String',
      'kind String',
      'enteredCode String?',
      'codeLast4 String?',
      'codeId String?',
      'resellerId String?',
      'handle String?',
      'sellerContact String',
      'channel String?',
      'note String?',
      'status String @default("OPEN")',
      'decidedBy String?',
      'decidedAt DateTime?',
      'createdAt DateTime @default(now())',
    ]) {
      expect(report).toContain(field);
    }
    expect(report).toContain('@@index([status, createdAt])');
    expect(report).toContain('@@index([resellerId])');
    expect(report).toContain('@@index([reporterUserId])');
  });
});

describe('migration', () => {
  it('creates the columns, the table and the named constraints', () => {
    const sql = migration();
    for (const name of [
      'claimedByUserId',
      'claimedAt',
      'claimedCountry',
      'claimBlockedNotifiedAt',
      'claimClosedNotifiedAt',
      'raisedUnpaidCap',
      'CREATE TABLE "ResellerCodeReport"',
      'ResellerCode_claim_pair_chk',
      'ResellerCode_claimant_redeems_chk',
      'ResellerCodeReport_kind_chk',
      'ResellerCodeReport_status_chk',
      'ResellerProfile_raised_cap_chk',
    ]) {
      expect(sql).toContain(name);
    }
  });

  it('is additive, unapplied, and grants nothing', () => {
    const sql = migration();
    const statements = sql.replace(/^--.*$/gm, ''); // the rollback lives in comments
    expect(statements).not.toMatch(/DROP (TABLE|COLUMN)/i);
    expect(statements).not.toMatch(/\bGRANT\b/i);
    expect(sql).toContain('NOT APPLIED');
  });
});
