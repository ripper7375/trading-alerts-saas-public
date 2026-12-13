import 'server-only';

import { PrismaClient } from '.prisma/non-market-client';
import { PrismaPg } from '@prisma/adapter-pg';

import { createDatabasePool } from '@/lib/db/pool';

/**
 * Prisma Client Singleton for Next.js Application
 *
 * Reuses PrismaClient instance across hot reloads in development
 * Prevents connection pool exhaustion during development
 * Follows Prisma best practices for Next.js integration
 *
 * Session 2-4: repointed from the default '@prisma/client' output to the
 * split non-market client (generator output = node_modules/.prisma/non-market-client,
 * prisma/non-market-data/schema.prisma). This is the choke point every
 * `import { prisma } from '@/lib/db/prisma'` consumer goes through; the two
 * call sites that genuinely need MarketDataV6 (app/api/market-data/channel/route.ts,
 * lib/jobs/alert-checker.ts) import the separate `marketPrisma` singleton from
 * `@/lib/db/market-prisma` instead/alongside — see that file's header for why a
 * second singleton exists rather than one client exposing both.
 * Imported via the bare `.prisma/non-market-client` specifier (not `@prisma/client`)
 * because this generator has a custom `output` — same resolution mechanism
 * `@prisma/client`'s own default.js uses internally (`require('.prisma/client/default')`).
 *
 * Prisma 7 requires a driver adapter for every PrismaClient instantiation —
 * DATABASE_URL here is the pooled (PgBouncer) connection string per
 * LESSONS-LEARNED.md L3; migrations/CLI use DIRECT_URL via prisma.config.ts
 * instead. The pool itself (its bounds, TLS and how it survives the platform
 * suspending an instance) is lib/db/pool.ts.
 */

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

/**
 * Built only when no client is cached on `globalThis`, so a dev hot reload
 * (which re-evaluates this module) does not construct a new adapter each time.
 */
function createPrismaClient(): PrismaClient {
  const adapter = new PrismaPg(createDatabasePool());

  return new PrismaClient({
    adapter,
    log:
      process.env['NODE_ENV'] === 'development'
        ? ['query', 'error', 'warn']
        : ['error'],
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env['NODE_ENV'] !== 'production') globalForPrisma.prisma = prisma;
