/**
 * @jest-environment node
 *
 * A pooled connection must not outlive a suspended serverless instance.
 *
 * Vercel suspends an idle instance with its timers, so `idleTimeoutMillis` never closes the idle
 * connections; the network drops them meanwhile, and on resume a query on a dead socket holds its
 * pool slot. With all 5 held, every later query fails with "timeout exceeded when trying to
 * connect". `attachDatabasePool` keeps the instance awake until the pool has closed them.
 *
 * The real `pg` and the real `@prisma/adapter-pg` are used on purpose: the adapter takes our pool
 * only if it is an instance of its own `pg.Pool`, and would otherwise read the pool object as a
 * configuration and lose the connection string. Nothing connects: a pool opens sockets on first use.
 */

const mockAttach = jest.fn();
const mockClientOptions: Array<{ adapter: unknown }> = [];

jest.mock('@vercel/functions', () => ({
  __esModule: true,
  attachDatabasePool: (pool: unknown) => mockAttach(pool),
}));
jest.mock('.prisma/non-market-client', () => ({
  __esModule: true,
  PrismaClient: function MockPrismaClient(options: { adapter: unknown }) {
    mockClientOptions.push(options);
    return { kind: 'client' };
  },
}));
jest.mock('.prisma/market-client', () => ({
  __esModule: true,
  PrismaClient: function MockMarketClient(options: { adapter: unknown }) {
    mockClientOptions.push(options);
    return { kind: 'market-client' };
  },
}));

const globals = globalThis as unknown as {
  prisma?: unknown;
  marketPrisma?: unknown;
};
const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  mockAttach.mockClear();
  mockClientOptions.length = 0;
  delete globals.prisma;
  delete globals.marketPrisma;
  jest.resetModules();
  process.env['DATABASE_URL'] = 'postgresql://u:p@pooler.example:6543/db';
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  delete globals.prisma;
  delete globals.marketPrisma;
});

describe.each([
  ['lib/db/prisma', () => import('@/lib/db/prisma')],
  ['lib/db/market-prisma', () => import('@/lib/db/market-prisma')],
] as const)('%s', (_name, load) => {
  it('attaches its pool to the platform and gives that same pool to the adapter', async () => {
    await load();

    expect(mockAttach).toHaveBeenCalledTimes(1);
    const pool = mockAttach.mock.calls[0]?.[0] as {
      options: Record<string, unknown>;
    };
    expect(pool.options).toMatchObject({
      connectionString: 'postgresql://u:p@pooler.example:6543/db',
      idleTimeoutMillis: 5_000,
      max: 5,
    });
    // `externalPool` is set only when the adapter recognised the pool as a pg.Pool.
    const adapter = mockClientOptions[0]?.adapter as { externalPool: unknown };
    expect(adapter.externalPool).toBe(pool);
  });
});
