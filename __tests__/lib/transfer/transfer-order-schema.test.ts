/**
 * @jest-environment node
 */

/**
 * WP-B2: the `TransferOrder` table. Root schema only: the monolith owns order
 * creation and slip upload; money-service gets a mirror when its jobs (order
 * expiry, reminders) need one. The migration is NOT applied by the Executor.
 */

import { readdirSync, readFileSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '..', '..', '..');
const read = (path: string): string =>
  readFileSync(resolve(ROOT, path), 'utf8').replace(/\r\n/g, '\n');

const MIGRATION = 'prisma/migrations/20261212000000_add_transfer_order';

function model(name: string): { fields: Map<string, string>; attrs: string[] } {
  const match = new RegExp(`\\nmodel ${name} \\{\\n([\\s\\S]*?)\\n\\}`).exec(
    read('prisma/non-market-data/schema.prisma')
  );
  if (match === null) throw new Error(`no model ${name}`);
  const fields = new Map<string, string>();
  const attrs: string[] = [];
  for (const raw of match[1]!.split('\n')) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (line === '') continue;
    if (line.startsWith('@@')) attrs.push(line);
    else {
      const [field, ...rest] = line.split(/\s+/);
      fields.set(field!, rest.join(' '));
    }
  }
  return { fields, attrs };
}

describe('TransferOrder', () => {
  const { fields, attrs } = model('TransferOrder');

  it('has the columns of the plan, with the right nullability', () => {
    expect(Object.fromEntries(fields)).toEqual({
      id: 'String @id @default(cuid())',
      reference: 'String @unique',
      userId: 'String',
      planType: 'String',
      priceUsd: 'Float',
      amountThb: 'Int',
      fxRate: 'Float',
      fxAsOf: 'DateTime',
      expiresAt: 'DateTime',
      status: 'String @default("AWAITING_SLIP")',
      country: 'String?',
      payeeNameShown: 'String',
      slipKey: 'String?',
      slipSha256: 'String? @unique',
      slipConsentAt: 'DateTime?',
      submittedAt: 'DateTime?',
      bankReference: 'String? @unique',
      amountReceivedThb: 'Int?',
      transferredAt: 'DateTime?',
      approvedAt: 'DateTime?',
      approvedBy: 'String?',
      rejectReason: 'String?',
      bonusMonths: 'Int @default(0)',
      offerId: 'String?',
      refundedAt: 'DateTime?',
      createdAt: 'DateTime @default(now())',
      updatedAt: 'DateTime @updatedAt',
    });
  });

  it('makes a slip and a bank reference each usable once', () => {
    expect(fields.get('slipSha256')).toContain('@unique');
    expect(fields.get('bankReference')).toContain('@unique');
  });

  it('is indexed for the owner list, the expiry job and the review queue', () => {
    expect(attrs).toEqual([
      '@@index([userId, status])',
      '@@index([status, expiresAt])',
      '@@index([submittedAt])',
    ]);
  });

  it("has no relation to User or Payment, by this schema's convention", () => {
    expect([...fields.values()].join(' ')).not.toContain('@relation');
  });
});

describe('the money-service mirror (WP-B3: its jobs read orders)', () => {
  const rows = (path: string): string[] => {
    const match = /\nmodel TransferOrder \{\n([\s\S]*?)\n\}/.exec(read(path));
    return match![1]!
      .split('\n')
      .map((line) =>
        line
          .replace(/\/\/.*$/, '')
          .trim()
          .replace(/\s+/g, ' ')
      )
      .filter((line) => line !== '');
  };

  it('declares every field and index exactly as the root does', () => {
    expect(rows('money-service/prisma/schema.prisma')).toEqual(
      rows('prisma/non-market-data/schema.prisma')
    );
  });
});

describe('the migration', () => {
  const sql = read(`${MIGRATION}/migration.sql`);
  const statements = sql
    .split('\n')
    .filter((line) => !line.startsWith('--'))
    .join('\n');

  it('only creates the table and its indexes', () => {
    expect(statements.match(/CREATE TABLE "(\w+)"/g)).toEqual([
      'CREATE TABLE "TransferOrder"',
    ]);
    expect(statements).not.toMatch(
      /\b(DROP|UPDATE|DELETE|ALTER TABLE|REFERENCES|FOREIGN KEY)\b/i
    );
    for (const index of [
      'CREATE UNIQUE INDEX "TransferOrder_reference_key" ON "TransferOrder"("reference")',
      'CREATE UNIQUE INDEX "TransferOrder_slipSha256_key" ON "TransferOrder"("slipSha256")',
      'CREATE UNIQUE INDEX "TransferOrder_bankReference_key" ON "TransferOrder"("bankReference")',
    ]) {
      expect(statements).toContain(index);
    }
  });

  it('sorts after the migration that came before it, so Prisma applies it after that one', () => {
    const names = readdirSync(resolve(ROOT, 'prisma/migrations'));
    const previous = '20261211000000_add_trial_grant_and_identity';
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
