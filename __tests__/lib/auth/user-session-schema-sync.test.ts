/**
 * @jest-environment node
 */

/**
 * WS-12b: money-service reads `user_sessions` to refuse a revoked device. It mirrors three columns
 * of the root model by hand, and its database role needs SELECT on the table: one grant in a
 * guarded migration (which Davin applies) and the same grant in `prisma/roles/roles.sql`.
 */

import { readdirSync, readFileSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '..', '..', '..');
const read = (path: string): string =>
  readFileSync(resolve(ROOT, path), 'utf8').replace(/\r\n/g, '\n');

const GRANT = 'GRANT SELECT ON TABLE "user_sessions" TO money_svc;';

function model(schema: string): { fields: Map<string, string>; map: string[] } {
  const match = /\nmodel UserSession \{\n([\s\S]*?)\n\}/.exec(schema);
  if (match === null) throw new Error('no model UserSession');
  const fields = new Map<string, string>();
  const map: string[] = [];
  for (const raw of match[1]!.split('\n')) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (line === '') continue;
    if (line.startsWith('@@')) {
      if (line.startsWith('@@map')) map.push(line);
      continue;
    }
    const [name, ...rest] = line.split(/\s+/);
    fields.set(name!, rest.join(' '));
  }
  return { fields, map };
}

/** The SQL statements of a script, without its comments. */
const statements = (sql: string): string => sql.replace(/^\s*--.*$/gm, '');

function migrationSql(): string {
  const dirs = readdirSync(resolve(ROOT, 'prisma/migrations')).filter((name) =>
    name.endsWith('_grant_money_svc_user_sessions')
  );
  expect(dirs).toHaveLength(1);
  return read(`prisma/migrations/${dirs[0]}/migration.sql`);
}

describe('money-service mirrors UserSession (WS-12b)', () => {
  const root = model(read('prisma/non-market-data/schema.prisma'));

  it('declares exactly id, userId and isActive, each as the root schema does', () => {
    const money = model(read('money-service/prisma/schema.prisma'));

    expect([...money.fields.keys()]).toEqual(['id', 'userId', 'isActive']);
    for (const [name, declaration] of money.fields) {
      expect([name, declaration]).toEqual([name, root.fields.get(name)]);
    }
  });

  it('maps to the same table', () => {
    const money = model(read('money-service/prisma/schema.prisma'));

    expect(root.map).toEqual(['@@map("user_sessions")']);
    expect(money.map).toEqual(['@@map("user_sessions")']);
  });
});

describe('money_svc may read user_sessions, and nothing more (WS-12b)', () => {
  it('has a migration that grants SELECT only, guarded by the role', () => {
    const sql = statements(migrationSql());

    expect(sql).toContain(GRANT);
    expect(sql).toMatch(
      /IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'money_svc'\)/
    );
    expect(sql.match(/\bGRANT\b/g)).toHaveLength(1);
    expect(sql).not.toMatch(
      /\b(INSERT|UPDATE|DELETE|ALL|ALTER|DROP|CREATE|REVOKE)\b/
    );
  });

  it('has the same grant in roles.sql, after the statement that revokes everything', () => {
    const sql = statements(read('prisma/roles/roles.sql'));
    const revoke = sql.indexOf(
      'REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM money_svc;'
    );

    expect(revoke).toBeGreaterThan(-1);
    expect(sql.indexOf(GRANT)).toBeGreaterThan(revoke);
  });
});
