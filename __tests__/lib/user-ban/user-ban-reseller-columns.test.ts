/**
 * @jest-environment node
 */

/**
 * User-ban system (UB-2b): operation-service declares no Reseller model, so it reads and writes
 * `ResellerProfile` with raw statements (two for a ban, and one of the free sample review that
 * reads `userId`). Nothing else checks those names against the schema in CI, and a ban of a
 * reseller would fail on a renamed column.
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '..', '..', '..');
const read = (path: string): string =>
  readFileSync(resolve(ROOT, path), 'utf8').replace(/\r\n/g, '\n');

const schema = read('prisma/non-market-data/schema.prisma');
const store = read('operation-service/src/user-ban/reseller-profile.store.ts');

const model = /^model ResellerProfile \{\n([\s\S]*?)\n\}/m.exec(schema)?.[1];
const statements = store.match(/`(SELECT|UPDATE) [^`]*`/g) ?? [];
/** Every quoted identifier in the raw statements, except the table itself. */
const columns = [
  ...new Set(
    statements
      .flatMap((sql) => sql.match(/"[A-Za-z]+"/g) ?? [])
      .map((quoted) => quoted.slice(1, -1))
      .filter((name) => name !== 'ResellerProfile')
  ),
];

describe('the raw ResellerProfile statements and the schema', () => {
  it('finds the model, every statement and their columns', () => {
    expect(model).toBeDefined();
    expect(statements).toHaveLength(3);
    expect(columns.sort()).toEqual([
      'status',
      'suspendedAt',
      'suspensionReason',
      'updatedAt',
      'userId',
    ]);
  });

  it.each([
    ['userId', 'String'],
    ['status', 'String'],
    ['suspendedAt', 'DateTime?'],
    ['suspensionReason', 'String?'],
    ['updatedAt', 'DateTime'],
  ])('declares %s as %s, under its own column name', (name, type) => {
    const line = new RegExp(`^\\s*${name}\\s+(\\S+)(.*)$`, 'm').exec(
      model ?? ''
    );

    expect(line?.[1]).toBe(type);
    expect(line?.[2]).not.toContain('@map(');
  });

  it('keeps the table name the statements use', () => {
    expect(model).not.toContain('@@map(');
  });
});
