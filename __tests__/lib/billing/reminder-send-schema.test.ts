/**
 * @jest-environment node
 */

/**
 * WP-B4: the `ReminderSend` table, the record that stops a payment reminder
 * being sent twice. The migration is NOT applied by the Executor.
 */

import { readdirSync, readFileSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '..', '..', '..');
const read = (path: string): string =>
  readFileSync(resolve(ROOT, path), 'utf8').replace(/\r\n/g, '\n');

const MIGRATION = 'prisma/migrations/20261213000000_add_reminder_send';

const rows = (path: string): string[] => {
  const match = /\nmodel ReminderSend \{\n([\s\S]*?)\n\}/.exec(read(path));
  if (match === null) throw new Error(`no model ReminderSend in ${path}`);
  return match[1]!
    .split('\n')
    .map((line) =>
      line
        .replace(/\/\/.*$/, '')
        .trim()
        .replace(/\s+/g, ' ')
    )
    .filter((line) => line !== '');
};

describe('ReminderSend', () => {
  const root = rows('prisma/non-market-data/schema.prisma');

  it('records who, what and about which period, once', () => {
    expect(root).toEqual([
      'id String @id @default(cuid())',
      'userId String',
      'kind String',
      'periodEndsAt DateTime',
      'createdAt DateTime @default(now())',
      '@@unique([userId, kind, periodEndsAt])',
    ]);
  });

  it('is declared the same way in money-service, which writes it', () => {
    expect(rows('money-service/prisma/schema.prisma')).toEqual(root);
  });
});

describe('the migration', () => {
  const sql = read(`${MIGRATION}/migration.sql`);
  const statements = sql
    .split('\n')
    .filter((line) => !line.startsWith('--'))
    .join('\n');

  it('only creates the table and its unique index', () => {
    expect(statements.match(/CREATE TABLE "(\w+)"/g)).toEqual([
      'CREATE TABLE "ReminderSend"',
    ]);
    expect(statements).not.toMatch(
      /\b(DROP|UPDATE|DELETE|ALTER TABLE|REFERENCES|FOREIGN KEY)\b/i
    );
    expect(statements).toContain(
      'CREATE UNIQUE INDEX "ReminderSend_userId_kind_periodEndsAt_key" ON "ReminderSend"("userId", "kind", "periodEndsAt")'
    );
  });

  it('sorts after the migration that came before it', () => {
    const names = readdirSync(resolve(ROOT, 'prisma/migrations'));
    const previous = '20261212000000_add_transfer_order';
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
