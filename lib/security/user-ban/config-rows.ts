/**
 * What the signal emitters read from the database: their `SystemConfig` rows, and the role of an
 * account. Plain `pg`, not Prisma: `proxy.ts` loads this, and Prisma's client would add several
 * megabytes to its bundle.
 *
 * @module lib/security/user-ban/config-rows
 */

import 'server-only';

import type { Pool } from 'pg';

import { createDatabasePool } from '@/lib/db/pool';

let pool: Pool | undefined;

function settingsPool(): Pool {
  if (!pool) {
    pool = createDatabasePool();
    // An idle connection the server drops is replaced; without a listener it ends the process.
    pool.on('error', () => undefined);
  }
  return pool;
}

export async function readConfigRows(
  keys: readonly string[]
): Promise<Array<{ key: string; value: string }>> {
  const { rows } = await settingsPool().query<{ key: string; value: string }>(
    'SELECT "key", "value" FROM "SystemConfig" WHERE "key" = ANY($1::text[])',
    [keys]
  );
  return rows;
}

/** The account's role as the database has it; undefined when there is no such account. */
export async function readAccountRole(
  userId: string
): Promise<string | undefined> {
  const { rows } = await settingsPool().query<{ role: string }>(
    'SELECT "role" FROM "User" WHERE "id" = $1',
    [userId]
  );
  return rows[0]?.role;
}
