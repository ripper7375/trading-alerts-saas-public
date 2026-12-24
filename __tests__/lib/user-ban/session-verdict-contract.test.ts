/**
 * @jest-environment node
 *
 * UB-2a / UB-F5: the session verdict is kept by hand in three places (the monolith, operation-service
 * and money-service), because a money service takes no new dependency (UB-1b, Deviation D8). This
 * test runs the same fixtures against all three and compares their Redis key names and cache times,
 * so one copy cannot drift from the others.
 *
 * The monolith copy is imported. The two service copies are loaded from their source (transpiled and
 * run here with small stand-ins for their Nest and Prisma imports), so this needs no installed
 * service: the root test job installs only the root packages.
 */

import { readFileSync } from 'fs';
import { dirname, resolve } from 'path';

import ts from 'typescript';

const mockMonolithFindUnique = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: { user: { findUnique: (a: unknown) => mockMonolithFindUnique(a) } },
}));

const mockMonolithExists = jest.fn();
jest.mock('@/lib/redis/client', () => ({
  __esModule: true,
  getRedisClient: () => ({
    status: 'ready',
    exists: (...keys: string[]) => mockMonolithExists(...keys),
  }),
}));
jest.mock('next/headers', () => ({ __esModule: true, headers: jest.fn() }));

import * as monolith from '@/lib/auth/user-active';

const ROOT = resolve(__dirname, '..', '..', '..');

/** Load a TypeScript module of a service from source; only relative imports are followed. */
function loadFromSource(file: string): Record<string, unknown> {
  const source = readFileSync(file, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const loaded = { exports: {} as Record<string, unknown> };
  const requireShim = (specifier: string): unknown => {
    if (specifier === '@nestjs/common') {
      return {
        Logger: class {
          error(): void {}
          warn(): void {}
        },
      };
    }
    if (specifier.startsWith('.')) {
      return loadFromSource(resolve(dirname(file), `${specifier}.ts`));
    }
    throw new Error(`unexpected import '${specifier}' in ${file}`);
  };
  new Function('require', 'module', 'exports', outputText)(
    requireShim,
    loaded,
    loaded.exports
  );
  return loaded.exports;
}

interface Row {
  isActive: boolean;
  deletedAt: Date | null;
  sessionVersion: number;
  role: string;
  tier: string;
  twoFactorEnabled: boolean;
  accountStatus?: string;
}

type Claims = { sessionVersion?: number; authTime?: number };

interface Verdict {
  ok: boolean;
  code?: string;
}

interface GateClient {
  status: string;
  exists: (...keys: string[]) => Promise<number>;
}

interface Copy {
  name: string;
  findUnique: jest.Mock;
  exists: jest.Mock;
  lookup: (userId: string) => Promise<unknown>;
  judge: (claims: Claims, lookup: unknown, production: boolean) => Verdict;
  reset: () => void;
  constants: Record<string, unknown>;
}

function serviceCopy(name: string, path: string): Copy {
  const service = loadFromSource(resolve(ROOT, path)) as unknown as {
    getSessionState: (prisma: unknown, userId: string) => Promise<unknown>;
    judgeSession: (
      claims: Claims,
      lookup: unknown,
      options: { production: boolean }
    ) => Verdict;
    clearUserActiveCache: () => void;
    setGateRedis: (client: GateClient | undefined) => void;
  } & Record<string, unknown>;
  const findUnique = jest.fn();
  const exists = jest.fn();
  service.setGateRedis({
    status: 'ready',
    exists: (...keys: string[]) => exists(...keys),
  });
  return {
    name,
    findUnique,
    exists,
    lookup: (userId) =>
      service.getSessionState({ user: { findUnique } }, userId),
    judge: (claims, lookup, production) =>
      service.judgeSession(claims, lookup, { production }),
    reset: () => service.clearUserActiveCache(),
    constants: service,
  };
}

const COPIES: Copy[] = [
  {
    name: 'monolith',
    findUnique: mockMonolithFindUnique,
    exists: mockMonolithExists,
    lookup: (userId) => monolith.getSessionState(userId),
    judge: (claims, lookup, production) =>
      monolith.judgeSession(claims, lookup as monolith.SessionLookup, {
        production,
      }),
    reset: () => monolith.clearUserActiveCache(),
    constants: monolith as unknown as Record<string, unknown>,
  },
  serviceCopy(
    'operation-service',
    'operation-service/src/auth/user-active.util.ts'
  ),
  serviceCopy('money-service', 'money-service/src/auth/user-active.util.ts'),
];

const NOW_SECONDS = Math.floor(Date.now() / 1000);

function row(overrides: Partial<Row> = {}): Row {
  return {
    isActive: true,
    deletedAt: null,
    sessionVersion: 2,
    role: 'USER',
    tier: 'PRO',
    twoFactorEnabled: false,
    accountStatus: 'ACTIVE',
    ...overrides,
  };
}

const CLAIMS: Claims = { sessionVersion: 2, authTime: NOW_SECONDS };

interface Fixture {
  name: string;
  row: Row | null | 'db-error';
  claims?: Claims;
  /** Keys present in Redis, by their prefix: 'ban' or 'latch'. */
  redis?: Array<'ban' | 'latch'> | 'redis-error';
  production?: boolean;
  expected: string;
}

const FIXTURES: Fixture[] = [
  { name: 'an active account', row: row(), expected: 'ok' },
  {
    name: 'a row without accountStatus (as older mocks answer)',
    row: row({ accountStatus: undefined }),
    expected: 'ok',
  },
  {
    name: 'a banned account',
    row: row({ accountStatus: 'BANNED' }),
    expected: 'ACCOUNT_BANNED',
  },
  {
    name: 'a terminated account, which is also inactive',
    row: row({ accountStatus: 'TERMINATED', isActive: false }),
    expected: 'ACCOUNT_BANNED',
  },
  {
    name: 'a banned account with an old sessionVersion claim',
    row: row({ accountStatus: 'BANNED', sessionVersion: 9 }),
    expected: 'ACCOUNT_BANNED',
  },
  {
    name: 'a banned account that is also deleted',
    row: row({ accountStatus: 'BANNED', deletedAt: new Date() }),
    expected: 'ACCOUNT_BANNED',
  },
  {
    name: 'an admin, never refused by status',
    row: row({ role: 'ADMIN', accountStatus: 'BANNED' }),
    expected: 'ok',
  },
  {
    name: 'a deactivated account',
    row: row({ isActive: false }),
    expected: 'ACCOUNT_DEACTIVATED',
  },
  {
    name: 'an ended session',
    row: row({ sessionVersion: 3 }),
    expected: 'SESSION_REVOKED',
  },
  {
    name: 'an expired admin session',
    row: row({ role: 'ADMIN' }),
    claims: { sessionVersion: 2, authTime: NOW_SECONDS - 13 * 60 * 60 },
    expected: 'SESSION_EXPIRED',
  },
  {
    name: 'no row, in production',
    row: null,
    production: true,
    expected: 'ACCOUNT_DEACTIVATED',
  },
  { name: 'a database error, fail open', row: 'db-error', expected: 'ok' },
  {
    name: 'a ban tombstone',
    row: row(),
    redis: ['ban'],
    expected: 'ACCOUNT_BANNED',
  },
  {
    name: 'a latch over a row the database still shows ACTIVE',
    row: row(),
    redis: ['latch'],
    expected: 'ACCOUNT_BANNED',
  },
  {
    name: 'Redis down, the database says ACTIVE',
    row: row(),
    redis: 'redis-error',
    expected: 'ok',
  },
  {
    name: 'Redis down, the database says BANNED',
    row: row({ accountStatus: 'BANNED' }),
    redis: 'redis-error',
    expected: 'ACCOUNT_BANNED',
  },
  {
    name: 'Redis and the database down, fail open',
    row: 'db-error',
    redis: 'redis-error',
    expected: 'ok',
  },
];

function arrange(copy: Copy, fixture: Fixture): void {
  copy.reset();
  copy.findUnique.mockReset();
  copy.exists.mockReset();
  if (fixture.row === 'db-error') {
    copy.findUnique.mockRejectedValue(new Error('database down'));
  } else {
    copy.findUnique.mockResolvedValue(fixture.row);
  }
  const redis = fixture.redis ?? [];
  if (redis === 'redis-error') {
    copy.exists.mockRejectedValue(new Error('redis down'));
  } else {
    const present = new Set(redis.map((kind) => `ub:${kind}:user-1`));
    copy.exists.mockImplementation(
      async (...keys: string[]) => keys.filter((k) => present.has(k)).length
    );
  }
}

let errorSpy: jest.SpyInstance;
beforeEach(() => {
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  errorSpy.mockRestore();
  jest.useRealTimers();
});

describe.each(COPIES.map((copy) => [copy.name, copy] as const))(
  'session verdict: %s',
  (_name, copy) => {
    it.each(FIXTURES.map((fixture) => [fixture.name, fixture] as const))(
      '%s',
      async (_label, fixture) => {
        arrange(copy, fixture);

        const lookup = await copy.lookup('user-1');
        const verdict = copy.judge(
          fixture.claims ?? CLAIMS,
          lookup,
          fixture.production ?? false
        );

        expect(verdict.ok ? 'ok' : verdict.code).toBe(fixture.expected);
      }
    );

    it('refuses a closed gate without asking the database', async () => {
      arrange(copy, { name: '', row: row(), redis: ['ban'], expected: '' });

      await copy.lookup('user-1');
      await copy.lookup('user-1');

      expect(copy.findUnique).not.toHaveBeenCalled();
      // The answer is kept for the micro-cache window.
      expect(copy.exists).toHaveBeenCalledTimes(1);
    });

    it('asks Redis before the snapshot, and again after 2 seconds', async () => {
      jest.useFakeTimers({ now: 1_000_000 });
      arrange(copy, { name: '', row: row(), expected: '' });

      await copy.lookup('user-1');
      jest.setSystemTime(1_000_000 + 1_900);
      await copy.lookup('user-1');
      expect(copy.exists).toHaveBeenCalledTimes(1);

      // A ban written now is felt within 2 s, although the snapshot is still cached.
      copy.exists.mockResolvedValue(1);
      jest.setSystemTime(1_000_000 + 2_100);
      const lookup = await copy.lookup('user-1');

      expect(copy.judge(CLAIMS, lookup, false)).toEqual({
        ok: false,
        code: 'ACCOUNT_BANNED',
      });
      expect(copy.findUnique).toHaveBeenCalledTimes(1);
    });

    it('never caches a banned snapshot, so an unban takes effect at once', async () => {
      arrange(copy, {
        name: '',
        row: row({ accountStatus: 'BANNED' }),
        expected: '',
      });

      await copy.lookup('user-1');
      copy.findUnique.mockResolvedValue(row());
      const lookup = await copy.lookup('user-1');

      expect(copy.findUnique).toHaveBeenCalledTimes(2);
      expect(copy.judge(CLAIMS, lookup, false).ok).toBe(true);
    });

    it('does not wait for a Redis that does not answer', async () => {
      arrange(copy, { name: '', row: row(), expected: '' });
      copy.exists.mockReturnValue(new Promise<number>(() => {}));

      const started = Date.now();
      const lookup = await copy.lookup('user-1');

      expect(Date.now() - started).toBeLessThan(2_000);
      expect(copy.judge(CLAIMS, lookup, false).ok).toBe(true);
    });
  }
);

describe('the three copies agree on the Redis contract', () => {
  const CONTRACT = [
    'ACCOUNT_BANNED_CODE',
    'BAN_KEY_PREFIX',
    'LATCH_KEY_PREFIX',
    'GATE_CACHE_TTL_MS',
    'GATE_TIMEOUT_MS',
  ] as const;

  it.each(CONTRACT)('%s is the same in every copy', (name) => {
    const values = COPIES.map((copy) => copy.constants[name]);

    expect(values[0]).toBeDefined();
    expect(new Set(values).size).toBe(1);
  });

  it('reads the same two keys with one command', async () => {
    const calls: string[][] = [];
    for (const copy of COPIES) {
      arrange(copy, { name: '', row: row(), expected: '' });
      await copy.lookup('user-7');
      calls.push(copy.exists.mock.calls[0] as string[]);
    }

    for (const call of calls) {
      expect(call).toEqual(['ub:ban:user-7', 'ub:latch:user-7']);
    }
  });
});
