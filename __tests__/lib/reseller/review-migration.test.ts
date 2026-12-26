/**
 * @jest-environment node
 */
/**
 * Reseller ratings and reviews (Stage 2): the schema and the hand-written migration. No database:
 * it compares files.
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '..', '..', '..');
const read = (rel: string): string =>
  readFileSync(resolve(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

const schema = read('prisma/non-market-data/schema.prisma');
const migration = (): string =>
  read('prisma/migrations/20261227000000_reseller_reviews/migration.sql');

/** The text of one `model X { ... }` block, comments removed. */
function model(name: string): string {
  const match = new RegExp(`\\nmodel ${name} \\{[\\s\\S]*?\\n\\}`).exec(schema);
  if (!match) throw new Error(`model ${name} not found`);
  return match[0].replace(/\/\/.*$/gm, '').replace(/[ \t]+/g, ' ');
}

describe('schema', () => {
  it('declares ResellerReview', () => {
    const review = model('ResellerReview');
    for (const field of [
      'resellerId String',
      'authorUserId String',
      'codeId String',
      'rating Int',
      'body String?',
      'authorDisplay String?',
      'authorCountry String?',
      'status String',
      'basis String @default("BUYER")',
      'replyBody String?',
      'repliedAt DateTime?',
      'hiddenBy String?',
      'hiddenAt DateTime?',
      'hiddenReason String?',
      'hiddenNote String?',
      'reportedAt DateTime?',
      'reportReason String?',
      'reportNote String?',
      'createdAt DateTime @default(now())',
      'updatedAt DateTime @updatedAt',
    ]) {
      expect(review).toContain(field);
    }
    expect(review).toContain('@@unique([resellerId, authorUserId])');
    expect(review).toContain('@@index([resellerId, status, createdAt])');
    expect(review).toContain('@@index([status, createdAt])');
    expect(review).toContain('@@index([authorUserId])');
  });

  it('declares ResellerCodeAttempt', () => {
    const attempt = model('ResellerCodeAttempt');
    for (const field of [
      'userId String',
      'codeId String',
      'resellerId String',
      'answer String',
      'country String?',
      'createdAt DateTime @default(now())',
    ]) {
      expect(attempt).toContain(field);
    }
    expect(attempt).toContain('@@unique([userId, codeId])');
    expect(attempt).toContain('@@index([resellerId, userId])');
    expect(attempt).toContain('@@index([codeId])');
  });

  it('adds the rating totals to ResellerProfile', () => {
    const profile = model('ResellerProfile');
    for (const field of [
      'ratingCount Int @default(0)',
      'ratingSum Int @default(0)',
      'ratingRank Int @default(0)',
    ]) {
      expect(profile).toContain(field);
    }
  });
});

describe('migration', () => {
  it('creates the tables, the columns and the named constraints', () => {
    const sql = migration();
    for (const name of [
      'CREATE TABLE "ResellerReview"',
      'CREATE TABLE "ResellerCodeAttempt"',
      'ratingCount',
      'ratingSum',
      'ratingRank',
      'ResellerReview_rating_chk',
      'ResellerReview_status_chk',
      'ResellerReview_length_chk',
      'ResellerReview_hidden_chk',
      'ResellerReview_report_chk',
      'ResellerReview_basis_chk',
      'ResellerCodeAttempt_answer_chk',
      'ResellerProfile_rating_chk',
    ]) {
      expect(sql).toContain(name);
    }
  });

  it('limits the reasons a review can be hidden or reported for to four', () => {
    const sql = migration();
    const reasons = "('PERSONAL_DATA', 'ABUSE', 'OFF_TOPIC', 'FAKE')";
    expect(sql.split(reasons)).toHaveLength(3);
  });

  it('is additive, unapplied, and grants nothing', () => {
    const sql = migration();
    const statements = sql.replace(/^--.*$/gm, ''); // the rollback lives in comments
    expect(statements).not.toMatch(/DROP (TABLE|COLUMN)/i);
    expect(statements).not.toMatch(/\bGRANT\b/i);
    expect(sql).toContain('NOT APPLIED');
  });
});
