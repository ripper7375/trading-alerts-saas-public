/**
 * @jest-environment node
 */

/**
 * WP-B1: the two tables behind the single-use trial.
 *
 *   TrialGrant        one row per user who ever started a trial, by either path
 *                     (`card`, `no_card`), so "has this account had a trial" no
 *                     longer depends on a Subscription row. `excluded` marks
 *                     staff and testers out of the ad-test counts.
 *   VerifiedIdentity  a keyed HMAC of a LINE subject, unique, so one LINE
 *                     account cannot start a second no-card trial on another
 *                     DavinTrade account. `userId` is nullable: the row must
 *                     outlive the account it was created for.
 *
 * The migration is NOT applied by the Executor; Davin applies it.
 */

import { readdirSync, readFileSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '..', '..', '..');
const read = (path: string): string =>
  readFileSync(resolve(ROOT, path), 'utf8').replace(/\r\n/g, '\n');

const MIGRATION =
  'prisma/migrations/20261211000000_add_trial_grant_and_identity';

function modelFields(schema: string, model: string): Map<string, string> {
  const match = new RegExp(`\\nmodel ${model} \\{\\n([\\s\\S]*?)\\n\\}`).exec(
    schema
  );
  if (match === null) throw new Error(`no model ${model}`);
  const fields = new Map<string, string>();
  for (const raw of match[1]!.split('\n')) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (line === '' || line.startsWith('@@')) continue;
    const [name, ...rest] = line.split(/\s+/);
    fields.set(name!, rest.join(' '));
  }
  return fields;
}

function modelAttributes(schema: string, model: string): string[] {
  const match = new RegExp(`\\nmodel ${model} \\{\\n([\\s\\S]*?)\\n\\}`).exec(
    schema
  );
  if (match === null) throw new Error(`no model ${model}`);
  return match[1]!
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('@@'));
}

const rootSchema = read('prisma/non-market-data/schema.prisma');
const moneySchema = read('money-service/prisma/schema.prisma');

describe('TrialGrant', () => {
  const root = modelFields(rootSchema, 'TrialGrant');

  it('has the columns the plan names', () => {
    expect(Object.fromEntries(root)).toEqual({
      id: 'String @id @default(cuid())',
      userId: 'String @unique',
      path: 'String',
      startedAt: 'DateTime',
      endsAt: 'DateTime',
      excluded: 'String?',
      country: 'String?',
      createdAt: 'DateTime @default(now())',
      updatedAt: 'DateTime @updatedAt',
    });
  });

  it('is indexed for the expiry job and the ad-test counts', () => {
    expect(modelAttributes(rootSchema, 'TrialGrant')).toEqual([
      '@@index([path, endsAt])',
      '@@index([startedAt])',
    ]);
  });

  it('is mirrored in money-service exactly (its webhook and expiry job use it)', () => {
    const money = modelFields(moneySchema, 'TrialGrant');
    expect(Object.fromEntries(money)).toEqual(Object.fromEntries(root));
    expect(modelAttributes(moneySchema, 'TrialGrant')).toEqual(
      modelAttributes(rootSchema, 'TrialGrant')
    );
  });
});

describe('VerifiedIdentity', () => {
  const root = modelFields(rootSchema, 'VerifiedIdentity');

  it('keeps only a keyed hash, unique, and a userId that may be empty', () => {
    expect(Object.fromEntries(root)).toEqual({
      id: 'String @id @default(cuid())',
      provider: 'String',
      subjectHash: 'String @unique',
      userId: 'String?',
      createdAt: 'DateTime @default(now())',
    });
  });

  it('has no relation to User, so deleting an account cannot cascade into it', () => {
    expect(rootSchema).not.toMatch(/model VerifiedIdentity \{[^}]*@relation/);
  });

  it('is not mirrored in money-service (only the monolith writes it)', () => {
    expect(moneySchema).not.toMatch(/model VerifiedIdentity \{/);
  });
});

describe('the migration', () => {
  const sql = read(`${MIGRATION}/migration.sql`);
  const statements = sql
    .split('\n')
    .filter((line) => !line.startsWith('--'))
    .join('\n');

  it('only creates the two tables and their indexes', () => {
    expect(statements.match(/CREATE TABLE "(\w+)"/g)).toEqual([
      'CREATE TABLE "TrialGrant"',
      'CREATE TABLE "VerifiedIdentity"',
    ]);
    expect(statements).not.toMatch(
      /\b(DROP|UPDATE|DELETE|ALTER TABLE|REFERENCES|FOREIGN KEY)\b/i
    );
    expect(statements).toContain(
      'CREATE UNIQUE INDEX "TrialGrant_userId_key" ON "TrialGrant"("userId")'
    );
    expect(statements).toContain(
      'CREATE UNIQUE INDEX "VerifiedIdentity_subjectHash_key" ON "VerifiedIdentity"("subjectHash")'
    );
  });

  it('sorts after the migration that came before it, so Prisma applies it after that one', () => {
    const names = readdirSync(resolve(ROOT, 'prisma/migrations'));
    const previous = '20261210000000_add_prepaid_provider_fields';
    expect(names).toContain(MIGRATION.split('/').pop());
    expect(names).toContain(previous);
    expect(MIGRATION.split('/').pop()! > previous).toBe(true);
  });

  it('states the rollout order, a rollback and the pre-check in its header', () => {
    expect(sql).toMatch(/NOT APPLIED by the Executor/);
    expect(sql).toMatch(/Rollout order: apply this migration FIRST/);
    expect(sql).toMatch(/Rollback/);
    expect(sql).toMatch(/expect ZERO rows/);
  });
});
