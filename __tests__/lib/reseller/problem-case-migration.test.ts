/**
 * @jest-environment node
 */
/**
 * Reseller problem cases (steps 4.5 and 6.5): the schema and the hand-written migration. No
 * database: it compares files.
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '..', '..', '..');
const read = (rel: string): string =>
  readFileSync(resolve(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

const schema = read('prisma/non-market-data/schema.prisma');
const migration = (): string =>
  read('prisma/migrations/20261231000000_reseller_problem_cases/migration.sql');
/** The SQL that runs: the rollback lives in comments. */
const statements = (): string => migration().replace(/^--.*$/gm, '');

/** The text of one `model X { ... }` block, comments removed. */
function model(name: string): string {
  const match = new RegExp(`\\nmodel ${name} \\{[\\s\\S]*?\\n\\}`).exec(schema);
  if (!match) throw new Error(`model ${name} not found`);
  return match[0].replace(/\/\/.*$/gm, '').replace(/[ \t]+/g, ' ');
}

describe('schema', () => {
  it('declares ResellerProblemCase', () => {
    const block = model('ResellerProblemCase');
    for (const field of [
      'buyerUserId String',
      'resellerId String?',
      'kind String',
      'codeId String?',
      'codeLast4 String?',
      'handle String?',
      'status String @default("OPEN")',
      'openedAt DateTime @default(now())',
      'appealFrom DateTime',
      'resolvedAt DateTime?',
      'resolvedByCodeId String?',
      'reopenedAt DateTime?',
      'slipKey String?',
      'slipSha256 String?',
      'slipUploadedAt DateTime?',
      'slipPurgedAt DateTime?',
      'appealMessage String?',
      'appealedAt DateTime?',
      'decidedBy String?',
      'decidedAt DateTime?',
      'decisionReason String?',
      'replacementCode String? @unique',
      'replacementDays Int?',
      'replacementRedeemedAt DateTime?',
      'debtUsd Decimal? @db.Decimal(10, 2)',
      'debtSettledAt DateTime?',
      'debtSettledBy String?',
      'updatedAt DateTime @updatedAt',
    ]) {
      expect(block).toContain(field);
    }
    for (const index of [
      '@@index([buyerUserId, status])',
      '@@index([resellerId, status])',
      '@@index([status, appealedAt])',
    ]) {
      expect(block).toContain(index);
    }
  });
});

describe('migration', () => {
  it('creates only the new table: no existing table is altered or dropped', () => {
    const sql = statements();
    expect(sql).toContain('CREATE TABLE "ResellerProblemCase"');
    expect(sql).not.toMatch(/DROP (TABLE|COLUMN|CONSTRAINT|INDEX)/i);
    expect(sql).not.toMatch(/\bGRANT\b/i);
    const altered = [...sql.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]);
    expect(altered.filter((t) => t !== 'ResellerProblemCase')).toEqual([]);
  });

  it('allows one open case per buyer and reseller', () => {
    expect(statements().replace(/\s+/g, ' ')).toMatch(
      /CREATE UNIQUE INDEX "ResellerProblemCase_one_open_key" ON "ResellerProblemCase"\("buyerUserId", "resellerId"\) WHERE "status" IN \('OPEN', 'APPEALED'\)/
    );
  });

  it('keeps the code and the debt to accepted cases', () => {
    const sql = statements().replace(/\s+/g, ' ');
    expect(sql).toContain(
      `CHECK (("status" = 'GRANTED') = ("replacementCode" IS NOT NULL))`
    );
    expect(sql).toContain(
      `CHECK ("debtUsd" IS NULL OR ("status" = 'GRANTED' AND "resellerId" IS NOT NULL))`
    );
    expect(sql).toContain('ResellerProblemCase_kind_chk');
    expect(sql).toContain('ResellerProblemCase_status_chk');
  });

  it('is marked as not applied', () => {
    expect(migration()).toContain('NOT APPLIED');
  });
});
