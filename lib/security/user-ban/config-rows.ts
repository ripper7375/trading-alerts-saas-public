/**
 * The `SystemConfig` rows the signal emitters read. Plain `pg`, not Prisma: `proxy.ts` loads this,
 * and Prisma's client would add several megabytes to its bundle.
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
