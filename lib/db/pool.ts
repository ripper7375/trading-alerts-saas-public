import 'server-only';

import { attachDatabasePool } from '@vercel/functions';
import { Pool } from 'pg';

import { buildPostgresSslOptions } from '@/lib/db/postgres-tls';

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
 * TLS: Railway's Postgres certificate is signed by a private root, so the server is verified only
 * once POSTGRES_CA_CERT holds that root (lib/db/postgres-tls.ts).
 */
export function createDatabasePool(): Pool {
  const pool = new Pool({
    connectionString: process.env['DATABASE_URL'],
    ssl: buildPostgresSslOptions(process.env['DATABASE_URL'], process.env),
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 5_000,
    max: 5,
  });
  attachDatabasePool(pool);
  return pool;
}
