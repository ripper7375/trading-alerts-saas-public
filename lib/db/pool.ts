import 'server-only';

import { attachDatabasePool } from '@vercel/functions';
import { Pool } from 'pg';

/**
 * The pg pool behind each Prisma singleton (lib/db/prisma.ts, lib/db/market-prisma.ts).
 *
 * Bounds (Next.js remediation T1-d): each serverless instance builds its own pool behind PgBouncer,
 * so a small `max` keeps the fleet's total connections down, and `connectionTimeoutMillis` makes a
 * request that cannot get a connection fail after 5 s instead of queueing until the function is
 * killed.
 *
 * `attachDatabasePool`: the platform suspends an idle instance together with its timers, so without
 * it idle connections are never closed. The network drops them while the instance sleeps, a query on
 * such a dead socket holds its slot, and once all slots are held every query fails with "timeout
 * exceeded when trying to connect". The call keeps the instance awake until the pool has closed its
 * idle connections, which is why `idleTimeoutMillis` is short (it is how long an instance waits).
 *
 * `rejectUnauthorized: false` preserves the pre-v7 Prisma engine's permissive certificate handling;
 * node-pg validates certificates by default, which would change behavior against Railway's proxy TLS.
 */
export function createDatabasePool(): Pool {
  const pool = new Pool({
    connectionString: process.env['DATABASE_URL'],
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 5_000,
    max: 5,
  });
  attachDatabasePool(pool);
  return pool;
}
