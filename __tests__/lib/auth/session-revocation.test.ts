/**
 * @jest-environment node
 */
/**
 * CODE-02C (WS-12): "log out this device".
 *
 * Until now the sessions list (`UserSession`) was decoration: `DELETE /api/user/sessions/[id]` set
 * `isActive = false` on a row, but the NextAuth session is a stateless JWT that never looked at the
 * row, so a revoked device (or a stolen cookie) kept working until the token expired.
 *
 * Now every sign-in writes a `UserSession` row and stamps its id on the token as `sid`. Every
 * session read checks the row through a 30 s snapshot keyed by `sid` (like the account snapshot of
 * `lib/auth/user-active.ts`): a row that is revoked, gone or somebody else's ends the session.
 * A token without `sid` (minted before the deploy) is judged by the account's `sessionVersion`
 * alone, as before.
 *
 * WS-22 (D-18b, D-19, D-20): at most two devices stay signed in. A sign-in locks the account row,
 * signs out the least recently active device beyond the limit, deletes that device's refresh token,
 * and is refused when its row or the limit cannot be written.
 *
 * Blocks: the state module on its own, the real `jwt` callback, the session tracker, and the
 * DELETE route (in `user-session-revoke.test.ts`).
 */

type Row = {
  id: string;
  userId: string;
  sessionToken: string | null;
  userAgent: string | null;
  ipAddress: string | null;
  browser: string | null;
  browserVersion: string | null;
  os: string | null;
  osVersion: string | null;
  deviceType: string | null;
  city: string | null;
  country: string | null;
  isActive: boolean;
  lastActiveAt: Date;
  createdAt: Date;
  expiresAt: Date;
};

const db: {
  user: Record<string, unknown> | null;
  userFails: Error | null;
  sessions: Map<string, Row>;
  sessionFails: Error | null;
  createFails: Error | null;
  nextId: number;
  /** Every statement of the fake, prefixed `tx:` when it ran on the transaction client. */
  log: string[];
  /** Runs after the transaction callback and before the commit. */
  beforeCommit: (() => Promise<void>) | null;
} = {
  user: null,
  userFails: null,
  sessions: new Map(),
  sessionFails: null,
  createFails: null,
  nextId: 1,
  log: [],
  beforeCommit: null,
};

/** The SQL a Prisma `where` stands for: `not` is never true for NULL. */
function matches(row: Row, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (cond === undefined) return true;
    if (key === 'OR') {
      return (cond as Record<string, unknown>[]).some((w) => matches(row, w));
    }
    const value = (row as unknown as Record<string, unknown>)[key];
    if (cond !== null && typeof cond === 'object') {
      const c = cond as {
        not?: unknown;
        in?: unknown[];
        lt?: Date;
        gt?: Date;
      };
      if ('not' in c) return value !== null && value !== c.not;
      if (c.gt)
        return value instanceof Date && value.getTime() > c.gt.getTime();
      if (c.lt)
        return value instanceof Date && value.getTime() < c.lt.getTime();
      if ('in' in c) return (c.in as unknown[]).includes(value);
    }
    return value === cond;
  });
}

function pick(row: Row, select?: Record<string, boolean>): unknown {
  if (!select) return { ...row };
  return Object.fromEntries(
    Object.entries(select)
      .filter(([, wanted]) => wanted)
      .map(([column]) => [
        column,
        (row as unknown as Record<string, unknown>)[column],
      ])
  );
}

function newRow(data: Partial<Row>): Row {
  const id = data.id ?? `sess-${db.nextId++}`;
  return {
    id,
    userId: 'user-1',
    sessionToken: null,
    userAgent: null,
    ipAddress: null,
    browser: null,
    browserVersion: null,
    os: null,
    osVersion: null,
    deviceType: null,
    city: null,
    country: null,
    isActive: true,
    lastActiveAt: new Date(),
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 86_400_000),
    ...data,
  };
}

const mockSessionFindUnique = jest.fn();
const mockSessionCreate = jest.fn();
const mockSessionUpdateMany = jest.fn();
const mockSessionDeleteMany = jest.fn();
const mockRefreshDeleteMany = jest.fn();
const mockQueryRaw = jest.fn();

type OrderBy = Record<string, 'asc' | 'desc'>;

/** `findMany` as Prisma answers it: `where`, then `orderBy` (one or a list), then `skip`. */
function mockFindMany(args: {
  where: Record<string, unknown>;
  orderBy?: OrderBy | OrderBy[];
  skip?: number;
  select?: Record<string, boolean>;
}): unknown[] {
  const order = ([] as OrderBy[]).concat(args.orderBy ?? []);
  const compare = (a: Row, b: Row): number => {
    for (const entry of order) {
      const [column, direction] = Object.entries(entry)[0]!;
      const left = (a as unknown as Record<string, unknown>)[column];
      const right = (b as unknown as Record<string, unknown>)[column];
      const x = left instanceof Date ? left.getTime() : (left as string);
      const y = right instanceof Date ? right.getTime() : (right as string);
      if (x === y) continue;
      return (x < y ? -1 : 1) * (direction === 'asc' ? 1 : -1);
    }
    return 0;
  };
  return [...db.sessions.values()]
    .filter((row) => matches(row, args.where))
    .sort(compare)
    .slice(args.skip ?? 0)
    .map((row) => pick(row, args.select));
}

/** The client a transaction callback is given: the same tables, every statement marked `tx:`. */
function mockTxClient(): unknown {
  const logged =
    (name: string, run: (...a: never[]) => unknown) =>
    async (...a: unknown[]) => {
      db.log.push(`tx:${name}`);
      return run(...(a as never[]));
    };
  return {
    $queryRaw: logged('$queryRaw', (...a: never[]) => mockQueryRaw(...a)),
    userSession: {
      findFirst: logged('userSession.findFirst', (args: never) => {
        const [row] = mockFindMany(args);
        return row ?? null;
      }),
      findMany: logged('userSession.findMany', (args: never) =>
        mockFindMany(args)
      ),
      updateMany: logged('userSession.updateMany', (args: never) =>
        mockSessionUpdateMany(args)
      ),
    },
    refreshToken: {
      deleteMany: logged('refreshToken.deleteMany', (args: never) =>
        mockRefreshDeleteMany(args)
      ),
    },
  };
}

/**
 * One transaction at a time (standing in for the row lock, which only a real database has: see the
 * scratch PostgreSQL run of the order), and a throw puts every session row back.
 */
let mockTxQueue: Promise<unknown> = Promise.resolve();
function mockTransaction(
  callback: (tx: unknown) => Promise<unknown>
): Promise<unknown> {
  const run = async (): Promise<unknown> => {
    const before = [...db.sessions.values()].map((row) => ({ ...row }));
    try {
      const result = await callback(mockTxClient());
      await db.beforeCommit?.();
      db.log.push('tx:commit');
      return result;
    } catch (error) {
      for (const saved of before) {
        Object.assign(db.sessions.get(saved.id)!, saved);
      }
      throw error;
    }
  };
  const next = mockTxQueue.then(run, run);
  mockTxQueue = next.catch(() => undefined);
  return next;
}

jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    $transaction: (callback: (tx: unknown) => Promise<unknown>) =>
      mockTransaction(callback),
    user: {
      findUnique: async (args: { select: Record<string, boolean> }) => {
        if (db.userFails) throw db.userFails;
        if (!db.user) return null;
        return Object.fromEntries(
          Object.entries(args.select)
            .filter(([, wanted]) => wanted)
            .map(([column]) => [column, db.user![column]])
        );
      },
    },
    userSession: {
      findUnique: (...a: unknown[]) => mockSessionFindUnique(...a),
      create: (...a: unknown[]) => mockSessionCreate(...a),
      updateMany: (...a: unknown[]) => mockSessionUpdateMany(...a),
      findMany: async (args: Parameters<typeof mockFindMany>[0]) =>
        mockFindMany(args),
      upsert: async (args: {
        where: { sessionToken: string };
        create: Partial<Row>;
        update: Partial<Row>;
      }) => {
        const existing = [...db.sessions.values()].find(
          (row) => row.sessionToken === args.where.sessionToken
        );
        if (existing) {
          Object.assign(existing, args.update);
          return existing;
        }
        const row = newRow({
          ...args.create,
          sessionToken: args.where.sessionToken,
        });
        db.sessions.set(row.id, row);
        return row;
      },
    },
    session: { deleteMany: (...a: unknown[]) => mockSessionDeleteMany(...a) },
    refreshToken: {
      deleteMany: (...a: unknown[]) => mockRefreshDeleteMany(...a),
    },
  },
}));

// jest.config.js maps `next-auth` and every `next-auth/*` import to ONE stub, so this single factory
// is also what `next-auth/jwt` (`decode`) and `next-auth/providers/credentials` resolve to.
const mockDecode = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: jest.fn(),
  default: (options: { id: string }) => ({ id: options.id, options }),
  decode: (...a: unknown[]) => mockDecode(...a),
}));

const mockHeaders = jest.fn();
jest.mock('next/headers', () => ({
  __esModule: true,
  headers: () => mockHeaders(),
  cookies: jest.fn(),
}));

import { authOptions } from '@/lib/auth/auth-options';
import {
  getUserSessions,
  revokeAllSessions,
  revokeSession,
  trackSession,
} from '@/lib/auth/session-tracker';
import {
  MAX_ACTIVE_DEVICES,
  clearUserActiveCache,
  enforceDeviceCap,
  forgetDeviceSession,
  getDeviceSessionState,
  judgeDeviceSession,
  startSession,
} from '@/lib/auth/user-active';

const CHROME_ON_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function userRow(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    id: 'user-1',
    email: 'alice@example.com',
    name: 'Alice',
    image: null,
    isAffiliate: false,
    isActive: true,
    deletedAt: null,
    sessionVersion: 0,
    role: 'USER',
    tier: 'FREE',
    twoFactorEnabled: false,
    ...overrides,
  };
}

function seedSession(data: Partial<Row>): Row {
  const row = newRow(data);
  db.sessions.set(row.id, row);
  return row;
}

async function runJwt(
  token: Record<string, unknown>,
  user?: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const callback = authOptions.callbacks?.jwt;
  if (!callback) throw new Error('jwt callback missing');
  return (await callback({
    token,
    user,
    trigger: undefined,
  } as never)) as never;
}

const sessionToken = (extra: Record<string, unknown> = {}) => ({
  id: 'user-1',
  email: 'alice@example.com',
  role: 'USER',
  tier: 'FREE',
  isAffiliate: false,
  ...extra,
});

/** What the cookie holds: the claims `decode` hands back for a given cookie value. */
function cookieHolds(cookie: string, claims: Record<string, unknown> | null) {
  const previous = mockDecode.getMockImplementation();
  mockDecode.mockImplementation(async (args: { token: string }) =>
    args.token === cookie ? claims : previous ? previous(args) : null
  );
}

beforeEach(() => {
  db.user = userRow();
  db.userFails = null;
  db.sessions = new Map();
  db.sessionFails = null;
  db.createFails = null;
  db.nextId = 1;
  db.log = [];
  db.beforeCommit = null;
  mockTxQueue = Promise.resolve();

  mockQueryRaw.mockReset();
  mockQueryRaw.mockResolvedValue([]);
  mockSessionFindUnique.mockReset();
  mockSessionFindUnique.mockImplementation(
    async (args: {
      where: { id?: string; sessionToken?: string };
      select?: Record<string, boolean>;
    }) => {
      if (db.sessionFails) throw db.sessionFails;
      const row =
        args.where.id !== undefined
          ? db.sessions.get(args.where.id)
          : [...db.sessions.values()].find(
              (r) => r.sessionToken === args.where.sessionToken
            );
      return row ? pick(row, args.select) : null;
    }
  );
  mockSessionCreate.mockReset();
  mockSessionCreate.mockImplementation(async (args: { data: Partial<Row> }) => {
    if (db.createFails) throw db.createFails;
    const row = newRow(args.data);
    db.sessions.set(row.id, row);
    return pick(row, undefined);
  });
  mockSessionUpdateMany.mockReset();
  mockSessionUpdateMany.mockImplementation(
    async (args: { where: Record<string, unknown>; data: Partial<Row> }) => {
      let count = 0;
      for (const row of db.sessions.values()) {
        if (matches(row, args.where)) {
          Object.assign(row, args.data);
          count += 1;
        }
      }
      return { count };
    }
  );
  mockSessionDeleteMany.mockReset();
  mockSessionDeleteMany.mockResolvedValue({ count: 0 });
  mockRefreshDeleteMany.mockReset();
  mockRefreshDeleteMany.mockResolvedValue({ count: 0 });
  mockDecode.mockReset();
  mockDecode.mockResolvedValue(null);
  mockHeaders.mockReset();
  mockHeaders.mockResolvedValue(
    new Headers({
      'user-agent': CHROME_ON_WINDOWS,
      'x-forwarded-for': '203.0.113.7, 10.0.0.1',
    })
  );

  clearUserActiveCache();
  Reflect.set(process.env, 'NEXTAUTH_SECRET', 'test-nextauth-secret');
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('getDeviceSessionState', () => {
  it('reads the owner, the flag and when the row was last used, by the sid', async () => {
    const row = seedSession({});

    await getDeviceSessionState('user-1', row.id);

    expect(mockSessionFindUnique).toHaveBeenCalledWith({
      where: { id: row.id },
      select: { userId: true, isActive: true, lastActiveAt: true },
    });
  });

  it('answers with the state of an active row of that user', async () => {
    const row = seedSession({});

    await expect(getDeviceSessionState('user-1', row.id)).resolves.toEqual({
      isActive: true,
    });
  });

  it("answers 'missing' for no row, and for a row that belongs to somebody else", async () => {
    const theirs = seedSession({ userId: 'user-2' });

    await expect(getDeviceSessionState('user-1', 'ghost')).resolves.toBe(
      'missing'
    );
    await expect(getDeviceSessionState('user-1', theirs.id)).resolves.toBe(
      'missing'
    );
  });

  it("answers 'error' when the lookup throws", async () => {
    db.sessionFails = new Error('connection reset');

    await expect(getDeviceSessionState('user-1', 'any')).resolves.toBe('error');
  });

  it('asks the database once per sid inside the 30 s window, and again after it', async () => {
    jest.useFakeTimers({ now: 1_000_000 });
    const row = seedSession({});

    await getDeviceSessionState('user-1', row.id);
    jest.setSystemTime(1_000_000 + 29_000);
    await getDeviceSessionState('user-1', row.id);
    expect(mockSessionFindUnique).toHaveBeenCalledTimes(1);

    jest.setSystemTime(1_000_000 + 31_000);
    await getDeviceSessionState('user-1', row.id);
    expect(mockSessionFindUnique).toHaveBeenCalledTimes(2);
  });

  it('never caches a revoked row, so the answer cannot outlive the revocation', async () => {
    const row = seedSession({ isActive: false });

    await expect(getDeviceSessionState('user-1', row.id)).resolves.toEqual({
      isActive: false,
    });
    await getDeviceSessionState('user-1', row.id);
    expect(mockSessionFindUnique).toHaveBeenCalledTimes(2);
  });

  it('does not answer for another user from a snapshot held for the sid: the row is not theirs', async () => {
    const row = seedSession({});
    await getDeviceSessionState('user-1', row.id); // held as active

    await expect(getDeviceSessionState('user-2', row.id)).resolves.toBe(
      'missing'
    );
  });

  it('forgetDeviceSession drops one sid and leaves the others', async () => {
    const a = seedSession({});
    const b = seedSession({});
    await getDeviceSessionState('user-1', a.id);
    await getDeviceSessionState('user-1', b.id);
    mockSessionFindUnique.mockClear();

    forgetDeviceSession(a.id);
    await getDeviceSessionState('user-1', a.id);
    await getDeviceSessionState('user-1', b.id);

    expect(mockSessionFindUnique).toHaveBeenCalledTimes(1);
  });

  it('clearUserActiveCache forgets the device snapshots too', async () => {
    const row = seedSession({});
    await getDeviceSessionState('user-1', row.id);
    mockSessionFindUnique.mockClear();

    clearUserActiveCache();
    await getDeviceSessionState('user-1', row.id);

    expect(mockSessionFindUnique).toHaveBeenCalledTimes(1);
  });
});

describe('judgeDeviceSession', () => {
  it('accepts a token that carries no sid (minted before the deploy)', () => {
    expect(judgeDeviceSession({}, { isActive: false })).toEqual({ ok: true });
    expect(judgeDeviceSession({ sid: undefined }, 'missing')).toEqual({
      ok: true,
    });
  });

  it('treats a sid that is not a non-empty string as no sid', () => {
    for (const sid of ['', 7, null, {}, ['a']]) {
      expect(judgeDeviceSession({ sid }, 'missing')).toEqual({ ok: true });
    }
  });

  it('accepts an active row', () => {
    expect(judgeDeviceSession({ sid: 's' }, { isActive: true })).toEqual({
      ok: true,
    });
  });

  it('refuses a revoked row with SESSION_REVOKED', () => {
    expect(judgeDeviceSession({ sid: 's' }, { isActive: false })).toEqual({
      ok: false,
      code: 'SESSION_REVOKED',
    });
  });

  it('refuses a row that is gone: a purged revocation must not bring the token back', () => {
    expect(judgeDeviceSession({ sid: 's' }, 'missing')).toEqual({
      ok: false,
      code: 'SESSION_REVOKED',
    });
  });

  it("lets the token through on 'error' (a blip must not sign everyone out)", () => {
    expect(judgeDeviceSession({ sid: 's' }, 'error')).toEqual({ ok: true });
  });
});

describe('the jwt callback and the device session', () => {
  describe('at sign-in', () => {
    it('writes a UserSession row for the user and stamps its id on the token as sid', async () => {
      const signedIn = await runJwt(
        {},
        { id: 'user-1', email: 'alice@example.com' }
      );

      expect(db.sessions.size).toBe(1);
      const [row] = [...db.sessions.values()];
      expect(row).toMatchObject({ userId: 'user-1', isActive: true });
      expect(signedIn['sid']).toBe(row!.id);
    });

    it('still stamps sessionVersion and authTime next to the sid', async () => {
      db.user = userRow({ sessionVersion: 3 });

      const signedIn = await runJwt(
        {},
        { id: 'user-1', email: 'alice@example.com' }
      );

      expect(signedIn['sessionVersion']).toBe(3);
      expect(signedIn['authTime']).toEqual(expect.any(Number));
      expect(signedIn['sid']).toEqual(expect.any(String));
    });

    it('refuses the sign-in when the row cannot be written, and says so in the log (WS-22, D-18b)', async () => {
      db.createFails = new Error('connection reset');

      await expect(
        runJwt({}, { id: 'user-1', email: 'alice@example.com' })
      ).rejects.toThrow('SIGN_IN_FAILED');

      expect(db.sessions.size).toBe(0);
      expect(console.error).toHaveBeenCalled();
    });

    it('starts one session per sign-in', async () => {
      const first = await runJwt({}, { id: 'user-1', email: 'a@b.test' });
      const second = await runJwt({}, { id: 'user-1', email: 'a@b.test' });

      expect(db.sessions.size).toBe(2);
      expect(first['sid']).not.toBe(second['sid']);
    });
  });

  describe('on a session read', () => {
    it('refuses a token whose sid row was revoked (SESSION_REVOKED)', async () => {
      const row = seedSession({ isActive: false });

      await expect(runJwt(sessionToken({ sid: row.id }))).rejects.toThrow(
        'SESSION_REVOKED'
      );
    });

    it('refuses a token whose sid row is gone', async () => {
      await expect(runJwt(sessionToken({ sid: 'purged' }))).rejects.toThrow(
        'SESSION_REVOKED'
      );
    });

    it("refuses a sid that belongs to another user's row", async () => {
      const theirs = seedSession({ userId: 'user-2' });

      await expect(runJwt(sessionToken({ sid: theirs.id }))).rejects.toThrow(
        'SESSION_REVOKED'
      );
    });

    it('accepts a token whose sid row is active, and keeps the sid on the token', async () => {
      const row = seedSession({});

      await expect(
        runJwt(sessionToken({ sid: row.id }))
      ).resolves.toMatchObject({ id: 'user-1', sid: row.id });
    });

    it('does not look at user_sessions for a token without a sid', async () => {
      await expect(runJwt(sessionToken())).resolves.toMatchObject({
        id: 'user-1',
      });

      expect(mockSessionFindUnique).not.toHaveBeenCalled();
    });

    it('lets the token through when the row lookup fails (a blip must not sign everyone out)', async () => {
      const row = seedSession({});
      db.sessionFails = new Error('connection reset');

      await expect(
        runJwt(sessionToken({ sid: row.id }))
      ).resolves.toMatchObject({ id: 'user-1' });
    });

    it('checks the account first: a locked account with a live sid gets ACCOUNT_DEACTIVATED', async () => {
      const row = seedSession({});
      db.user = userRow({ isActive: false });

      await expect(runJwt(sessionToken({ sid: row.id }))).rejects.toThrow(
        'ACCOUNT_DEACTIVATED'
      );
    });

    it('still refreshes role and tier from the database for a token with a sid', async () => {
      const row = seedSession({});
      db.user = userRow({ role: 'USER', tier: 'PRO' });

      await expect(
        runJwt(sessionToken({ sid: row.id, tier: 'FREE' }))
      ).resolves.toMatchObject({ tier: 'PRO' });
    });

    it('revoking one device leaves the other devices of the same account signed in', async () => {
      const phone = seedSession({});
      const laptop = seedSession({});

      await revokeSession(phone.id, 'user-1');

      await expect(runJwt(sessionToken({ sid: phone.id }))).rejects.toThrow(
        'SESSION_REVOKED'
      );
      await expect(
        runJwt(sessionToken({ sid: laptop.id }))
      ).resolves.toMatchObject({ id: 'user-1' });
    });

    it('ends the session at once on the instance that revoked it, though the active answer was cached', async () => {
      const row = seedSession({});
      await runJwt(sessionToken({ sid: row.id })); // cached as active for 30 s

      await revokeSession(row.id, 'user-1');

      await expect(runJwt(sessionToken({ sid: row.id }))).rejects.toThrow(
        'SESSION_REVOKED'
      );
    });

    it('within the 30 s window another instance still has the old answer, and sees the revocation after it', async () => {
      jest.useFakeTimers({ now: 5_000_000 });
      const row = seedSession({});
      await runJwt(sessionToken({ sid: row.id }));

      // Another instance revoked it: this one is not told (no forgetDeviceSession here).
      row.isActive = false;
      await expect(
        runJwt(sessionToken({ sid: row.id }))
      ).resolves.toMatchObject({ id: 'user-1' });

      jest.setSystemTime(5_000_000 + 31_000);
      await expect(runJwt(sessionToken({ sid: row.id }))).rejects.toThrow(
        'SESSION_REVOKED'
      );
    });
  });
});

describe('startSession', () => {
  it('writes one active row for the user with the request metadata and no session token', async () => {
    const before = Date.now();

    const id = await startSession('user-1');

    const row = db.sessions.get(id)!;
    expect(row).toMatchObject({
      userId: 'user-1',
      isActive: true,
      sessionToken: null,
      userAgent: CHROME_ON_WINDOWS,
      ipAddress: '203.0.113.7',
    });
    // Exactly these columns: the raw user agent, address and platform country (none on this
    // request), no session token.
    expect(mockSessionCreate).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        userAgent: CHROME_ON_WINDOWS,
        ipAddress: '203.0.113.7',
        country: null,
        expiresAt: expect.any(Date),
      },
      select: { id: true },
    });
    const thirtyDays = 30 * 24 * 60 * 60 * 1000;
    expect(row.expiresAt.getTime()).toBeGreaterThanOrEqual(before + thirtyDays);
    expect(row.expiresAt.getTime()).toBeLessThanOrEqual(
      Date.now() + thirtyDays
    );
  });

  it('falls back to x-real-ip, then to Unknown, like the sessions list does', async () => {
    mockHeaders.mockResolvedValue(
      new Headers({ 'user-agent': 'x', 'x-real-ip': '198.51.100.9' })
    );
    const viaRealIp = await startSession('user-1');
    expect(db.sessions.get(viaRealIp)!.ipAddress).toBe('198.51.100.9');

    mockHeaders.mockResolvedValue(new Headers({ 'user-agent': 'x' }));
    const none = await startSession('user-1');
    expect(db.sessions.get(none)!.ipAddress).toBe('Unknown');
  });

  it('still writes the row when there is no request to read the headers of', async () => {
    mockHeaders.mockRejectedValue(new Error('called outside a request scope'));

    const id = await startSession('user-1');

    expect(db.sessions.get(id)).toMatchObject({
      userId: 'user-1',
      isActive: true,
      userAgent: null,
      ipAddress: null,
    });
  });

  it('lets a failed write escape, so the caller decides', async () => {
    db.createFails = new Error('connection reset');

    await expect(startSession('user-1')).rejects.toThrow('connection reset');
  });
});

describe('revokeSession', () => {
  it("marks the caller's row inactive and answers true", async () => {
    const row = seedSession({});

    await expect(revokeSession(row.id, 'user-1')).resolves.toBe(true);

    expect(db.sessions.get(row.id)!.isActive).toBe(false);
  });

  it('keeps the row, so a token that still carries its sid is refused as revoked and not as unknown', async () => {
    const row = seedSession({});

    await revokeSession(row.id, 'user-1');

    expect(db.sessions.has(row.id)).toBe(true);
  });

  it("answers false and changes nothing for another user's row", async () => {
    const theirs = seedSession({
      userId: 'user-2',
      sessionToken: 'their-token',
    });

    await expect(revokeSession(theirs.id, 'user-1')).resolves.toBe(false);

    expect(db.sessions.get(theirs.id)!.isActive).toBe(true);
    expect(mockSessionDeleteMany).not.toHaveBeenCalled();
    expect(mockRefreshDeleteMany).not.toHaveBeenCalled();
  });

  it('answers false for a row that does not exist', async () => {
    await expect(revokeSession('ghost', 'user-1')).resolves.toBe(false);
  });

  it('deletes the linked NextAuth session and the refresh token bound to the same token', async () => {
    const row = seedSession({ sessionToken: 'token-or-refresh-hash' });

    await revokeSession(row.id, 'user-1');

    expect(mockSessionDeleteMany).toHaveBeenCalledWith({
      where: { sessionToken: 'token-or-refresh-hash' },
    });
    expect(mockRefreshDeleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', hashedToken: 'token-or-refresh-hash' },
    });
  });

  it('touches no NextAuth session or refresh token for a row without a token', async () => {
    const row = seedSession({ sessionToken: null });

    await revokeSession(row.id, 'user-1');

    expect(mockSessionDeleteMany).not.toHaveBeenCalled();
    expect(mockRefreshDeleteMany).not.toHaveBeenCalled();
  });
});

describe('signing out', () => {
  const signOut = async (token: Record<string, unknown>): Promise<void> => {
    const handler = authOptions.events?.signOut;
    if (!handler) throw new Error('signOut event missing');
    await handler({ token } as never);
  };

  it('ends the device row of the token, so the list does not keep a device that is gone', async () => {
    const row = seedSession({});

    await signOut({ id: 'user-1', sid: row.id });

    expect(db.sessions.get(row.id)!.isActive).toBe(false);
  });

  it('makes a copy of the cookie useless: the token is refused from then on', async () => {
    const row = seedSession({});
    await runJwt(sessionToken({ sid: row.id })); // cached as active for 30 s

    await signOut({ id: 'user-1', sid: row.id });

    await expect(runJwt(sessionToken({ sid: row.id }))).rejects.toThrow(
      'SESSION_REVOKED'
    );
  });

  it("ends only the signing-out user's own device", async () => {
    const theirs = seedSession({ userId: 'user-2' });
    const other = seedSession({});

    await signOut({ id: 'user-1', sid: theirs.id });

    expect(db.sessions.get(theirs.id)!.isActive).toBe(true);
    expect(db.sessions.get(other.id)!.isActive).toBe(true);
  });

  it('writes nothing for a token without a sid', async () => {
    await signOut({ id: 'user-1' });

    expect(mockSessionUpdateMany).not.toHaveBeenCalled();
  });

  it('never fails the sign-out when the row cannot be written', async () => {
    mockSessionUpdateMany.mockRejectedValue(new Error('connection reset'));

    await expect(
      signOut({ id: 'user-1', sid: 'any' })
    ).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });
});

describe('trackSession', () => {
  const track = (cookie: string) =>
    trackSession({
      userId: 'user-1',
      sessionToken: cookie,
      userAgent: CHROME_ON_WINDOWS,
      ipAddress: '203.0.113.7',
    });

  it('fills in the row the sign-in wrote, and writes no second row for the same device', async () => {
    const row = seedSession({});
    cookieHolds('cookie-1', { id: 'user-1', sid: row.id });

    await expect(track('cookie-1')).resolves.toBe(row.id);

    expect(db.sessions.size).toBe(1);
    expect(db.sessions.get(row.id)).toMatchObject({
      userAgent: CHROME_ON_WINDOWS,
      ipAddress: '203.0.113.7',
      browser: 'Chrome',
      os: 'Windows',
    });
  });

  it('does not store the cookie value (a bearer credential) on a row with a sid', async () => {
    const row = seedSession({});
    cookieHolds('cookie-1', { id: 'user-1', sid: row.id });

    await track('cookie-1');

    expect(db.sessions.get(row.id)!.sessionToken).toBeNull();
    expect(
      [...db.sessions.values()].some((r) => r.sessionToken === 'cookie-1')
    ).toBe(false);
  });

  it("does not touch another user's row named by the sid, and does not write a row for the cookie instead", async () => {
    const theirs = seedSession({ userId: 'user-2' });
    cookieHolds('cookie-1', { id: 'user-1', sid: theirs.id });

    await track('cookie-1');

    expect(db.sessions.get(theirs.id)!.userAgent).toBeNull();
    expect(db.sessions.size).toBe(1);
  });

  it('does not bring a revoked row back to life, and does not write a row for the cookie instead', async () => {
    const row = seedSession({ isActive: false });
    cookieHolds('cookie-1', { id: 'user-1', sid: row.id });

    await track('cookie-1');

    expect(db.sessions.get(row.id)!.isActive).toBe(false);
    // Not even its details are rewritten: a revoked device is left as it was.
    expect(db.sessions.get(row.id)!.userAgent).toBeNull();
    expect(db.sessions.size).toBe(1);
  });

  it('keeps the old behaviour for a cookie with no sid: one row per cookie value', async () => {
    cookieHolds('legacy-cookie', { id: 'user-1' });

    const id = await track('legacy-cookie');
    await track('legacy-cookie');

    expect(db.sessions.size).toBe(1);
    expect(db.sessions.get(id)).toMatchObject({
      sessionToken: 'legacy-cookie',
      userId: 'user-1',
    });
  });

  it('keeps the old behaviour for a cookie that cannot be decoded', async () => {
    mockDecode.mockRejectedValue(new Error('bad token'));

    const id = await track('garbage');

    expect(db.sessions.get(id)!.sessionToken).toBe('garbage');
  });
});

describe('getUserSessions', () => {
  it('marks the device of the cookie as current by its sid, though the row holds no token', async () => {
    const mine = seedSession({ browser: 'Chrome', os: 'Windows' });
    const other = seedSession({ browser: 'Safari', os: 'iOS' });
    cookieHolds('cookie-1', { id: 'user-1', sid: mine.id });

    const list = await getUserSessions('user-1', 'cookie-1');

    expect(list.find((s) => s.id === mine.id)).toMatchObject({
      isCurrent: true,
      lastActive: 'Current session',
    });
    expect(list.find((s) => s.id === other.id)).toMatchObject({
      isCurrent: false,
    });
  });

  it('names a row the sign-in wrote from its user agent, since nobody has listed the sessions on that device yet', async () => {
    const id = await startSession('user-1');

    const list = await getUserSessions('user-1');

    expect(list.find((s) => s.id === id)).toMatchObject({
      device: 'Chrome on Windows',
      browser: 'Chrome',
      os: 'Windows',
    });
  });

  it('keeps the stored browser and os over the user agent, and says Unknown when there is neither', async () => {
    const stored = seedSession({
      browser: 'Firefox',
      os: 'Linux',
      userAgent: CHROME_ON_WINDOWS,
    });
    const bare = seedSession({});

    const list = await getUserSessions('user-1');

    expect(list.find((s) => s.id === stored.id)).toMatchObject({
      device: 'Firefox on Linux',
    });
    expect(list.find((s) => s.id === bare.id)).toMatchObject({
      device: 'Unknown device',
      browser: 'Unknown',
      os: 'Unknown',
    });
  });

  it('still marks a legacy row current by its token', async () => {
    const legacy = seedSession({ sessionToken: 'legacy-cookie' });
    cookieHolds('legacy-cookie', { id: 'user-1' });

    const list = await getUserSessions('user-1', 'legacy-cookie');

    expect(list.find((s) => s.id === legacy.id)!.isCurrent).toBe(true);
  });

  it('marks nothing current when there is no cookie, and lists no revoked row', async () => {
    seedSession({});
    seedSession({ isActive: false });

    const list = await getUserSessions('user-1');

    expect(list).toHaveLength(1);
    expect(list[0]!.isCurrent).toBe(false);
  });
});

describe('revokeAllSessions (log out all)', () => {
  it('ends every device row except the current one, including rows that hold no token', async () => {
    const current = seedSession({});
    const phone = seedSession({});
    const legacy = seedSession({ sessionToken: 'legacy-cookie' });
    const theirs = seedSession({ userId: 'user-2' });
    cookieHolds('cookie-1', { id: 'user-1', sid: current.id });

    const count = await revokeAllSessions('user-1', 'cookie-1');

    expect(count).toBe(2);
    expect(db.sessions.get(current.id)!.isActive).toBe(true);
    expect(db.sessions.get(phone.id)!.isActive).toBe(false);
    expect(db.sessions.get(legacy.id)!.isActive).toBe(false);
    expect(db.sessions.get(theirs.id)!.isActive).toBe(true);
  });

  it('ends every row of the user when no current session is named', async () => {
    seedSession({});
    seedSession({ sessionToken: 'legacy-cookie' });

    await expect(revokeAllSessions('user-1')).resolves.toBe(2);
  });

  it('keeps a legacy current row by its token', async () => {
    const current = seedSession({ sessionToken: 'legacy-cookie' });
    const phone = seedSession({});
    cookieHolds('legacy-cookie', { id: 'user-1' });

    await revokeAllSessions('user-1', 'legacy-cookie');

    expect(db.sessions.get(current.id)!.isActive).toBe(true);
    expect(db.sessions.get(phone.id)!.isActive).toBe(false);
  });

  it('forgets the cached answer of every row it ended', async () => {
    const phone = seedSession({});
    await getDeviceSessionState('user-1', phone.id); // cached as active
    mockSessionFindUnique.mockClear();

    await revokeAllSessions('user-1');
    await runJwt(sessionToken({ sid: phone.id })).catch(() => undefined);

    expect(mockSessionFindUnique).toHaveBeenCalled();
  });
});

// WS-12b (D-21): an authenticated request is what "active" means. The sessions list and (later) the
// device limit read `lastActiveAt`, so it has to record real use and nothing else.
describe('activity: getDeviceSessionState with { touch: true } (WS-12b)', () => {
  const MINUTE = 60_000;
  const NOW = 1_800_000_000_000;
  const THIRTY_DAYS = 30 * 24 * 60 * MINUTE;
  const touch = (sid: string) =>
    getDeviceSessionState('user-1', sid, { touch: true });
  const usedAt = (ago: number) =>
    seedSession({ lastActiveAt: new Date(Date.now() - ago) });

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
  });

  it('records a use of a row older than 5 minutes, and extends the row', async () => {
    const row = usedAt(6 * MINUTE);

    await touch(row.id);

    expect(mockSessionUpdateMany).toHaveBeenCalledTimes(1);
    expect(mockSessionUpdateMany).toHaveBeenCalledWith({
      where: {
        id: row.id,
        userId: 'user-1',
        isActive: true,
        lastActiveAt: { lt: new Date(NOW - 5 * MINUTE) },
      },
      data: {
        lastActiveAt: new Date(NOW),
        expiresAt: new Date(NOW + THIRTY_DAYS),
      },
    });
    expect(db.sessions.get(row.id)!.lastActiveAt).toEqual(new Date(NOW));
  });

  it('writes nothing within 5 minutes, to the millisecond', async () => {
    for (const ago of [0, 4 * MINUTE, 5 * MINUTE]) {
      await touch(usedAt(ago).id);
    }

    expect(mockSessionUpdateMany).not.toHaveBeenCalled();
  });

  it('records a use from a cached entry once it has become old, and only once', async () => {
    const row = usedAt(5 * MINUTE - 10_000);
    await touch(row.id);
    expect(mockSessionUpdateMany).not.toHaveBeenCalled();

    jest.setSystemTime(NOW + 20_000); // inside the 30 s snapshot, past 5 minutes
    await touch(row.id);
    await touch(row.id);

    expect(mockSessionFindUnique).toHaveBeenCalledTimes(1);
    expect(mockSessionUpdateMany).toHaveBeenCalledTimes(1);
  });

  it('keeps the answer when the write fails, says so, and tries again', async () => {
    const row = usedAt(6 * MINUTE);
    mockSessionUpdateMany.mockRejectedValue(new Error('connection reset'));

    await expect(touch(row.id)).resolves.toEqual({ isActive: true });
    await expect(touch(row.id)).resolves.toEqual({ isActive: true });

    expect(mockSessionUpdateMany).toHaveBeenCalledTimes(2);
    expect(console.error).toHaveBeenCalled();
  });

  it('writes nothing without the option', async () => {
    const row = usedAt(60 * MINUTE);

    await getDeviceSessionState('user-1', row.id);
    await getDeviceSessionState('user-1', row.id, {});
    await getDeviceSessionState('user-1', row.id, { touch: false });

    expect(mockSessionUpdateMany).not.toHaveBeenCalled();
  });

  it('writes nothing for a revoked, missing or foreign row', async () => {
    const revoked = seedSession({ isActive: false, lastActiveAt: new Date(0) });
    const theirs = seedSession({ userId: 'user-2', lastActiveAt: new Date(0) });

    await touch(revoked.id);
    await touch(theirs.id);
    await touch('ghost');

    expect(mockSessionUpdateMany).not.toHaveBeenCalled();
  });

  it('is what a session read does: the jwt callback records the use', async () => {
    const row = usedAt(6 * MINUTE);

    await runJwt(sessionToken({ sid: row.id }));

    expect(db.sessions.get(row.id)!.lastActiveAt).toEqual(new Date(NOW));
  });
});

// WS-12b (D-18): an ADMIN whose session cannot be checked keeps the cookie but is not an admin.
// A throw would clear the cookie and sign the admin out on a database blip.
describe('an ADMIN session that cannot be checked (WS-12b)', () => {
  const admin = (extra: Record<string, unknown> = {}) =>
    sessionToken({
      role: 'ADMIN',
      authTime: Math.floor(Date.now() / 1000),
      mfa: true, // WS-20: an admin session that completed a second-factor code
      ...extra,
    });

  const runSession = async (
    token: Record<string, unknown>
  ): Promise<Record<string, unknown>> => {
    const callback = authOptions.callbacks?.session;
    if (!callback) throw new Error('session callback missing');
    const result = (await callback({
      session: { user: { email: 'alice@example.com' }, expires: '' },
      token,
    } as never)) as unknown as { user: Record<string, unknown> };
    return result.user;
  };

  beforeEach(() => {
    db.user = userRow({ role: 'ADMIN' });
  });

  it('is marked, and kept, when the device lookup fails', async () => {
    const row = seedSession({});
    db.sessionFails = new Error('connection reset');

    await expect(runJwt(admin({ sid: row.id }))).resolves.toMatchObject({
      id: 'user-1',
      adminUnverified: true,
    });
  });

  it('is marked when the account lookup fails, with or without a sid', async () => {
    const row = seedSession({});
    db.userFails = new Error('connection reset');

    await expect(runJwt(admin({ sid: row.id }))).resolves.toMatchObject({
      adminUnverified: true,
    });
    await expect(runJwt(admin())).resolves.toMatchObject({
      adminUnverified: true,
    });
  });

  it('takes the role from the database: a token that says USER for an ADMIN account is marked', async () => {
    const row = seedSession({});
    db.sessionFails = new Error('connection reset');

    await expect(
      runJwt(sessionToken({ sid: row.id, authTime: admin().authTime }))
    ).resolves.toMatchObject({ adminUnverified: true });
  });

  it('leaves a USER unmarked', async () => {
    const row = seedSession({});
    db.user = userRow();
    db.sessionFails = new Error('connection reset');
    await expect(
      runJwt(sessionToken({ sid: row.id }))
    ).resolves.not.toHaveProperty('adminUnverified');

    db.userFails = new Error('connection reset');
    await expect(runJwt(sessionToken())).resolves.not.toHaveProperty(
      'adminUnverified'
    );
  });

  it('is unmarked again by the next read that can be checked', async () => {
    const row = seedSession({});
    db.sessionFails = new Error('connection reset');
    const marked = await runJwt(admin({ sid: row.id }));

    db.sessionFails = null;

    await expect(runJwt(marked)).resolves.not.toHaveProperty('adminUnverified');
  });

  it('reports role USER and adminUnverified, so no inline admin check passes', async () => {
    const user = await runSession(admin({ adminUnverified: true }));

    expect(user).toMatchObject({ role: 'USER', adminUnverified: true });
  });

  it('reports the ADMIN role, and no flag, for a session that was checked', async () => {
    const user = await runSession(admin());

    expect(user['role']).toBe('ADMIN');
    expect(user).not.toHaveProperty('adminUnverified');
  });
});

// WS-22 (D-19, D-20): at most two devices, every role. A new sign-in succeeds and signs out the
// least recently active one; "active" is what the touch of WS-12b records.
describe('the two-device limit (WS-22)', () => {
  const MINUTE = 60_000;
  const ago = (minutes: number): Date =>
    new Date(Date.now() - minutes * MINUTE);

  /** A device last used `idle` minutes ago. */
  const device = (idle: number, data: Partial<Row> = {}): Row =>
    seedSession({ lastActiveAt: ago(idle), createdAt: ago(idle + 1), ...data });

  const activeIds = (userId = 'user-1'): string[] =>
    [...db.sessions.values()]
      .filter((row) => row.userId === userId && row.isActive)
      .map((row) => row.id)
      .sort();

  const signIn = async (): Promise<string> => {
    const token = await runJwt(
      {},
      { id: 'user-1', email: 'alice@example.com' }
    );
    return token['sid'] as string;
  };

  it('is two, and operation-service says the same (the stacks share one table)', () => {
    const { readFileSync } = jest.requireActual<typeof import('fs')>('fs');
    const other = readFileSync(
      'operation-service/src/auth/user-active.util.ts',
      'utf8'
    );

    expect(MAX_ACTIVE_DEVICES).toBe(2);
    expect(other).toMatch(
      new RegExp(
        `^export const MAX_ACTIVE_DEVICES = ${MAX_ACTIVE_DEVICES};`,
        'm'
      )
    );
  });

  it('a third sign-in signs out the least recently active device, not the oldest', async () => {
    // Signed in long ago and used a minute ago: it stays.
    const laptop = device(1, { createdAt: ago(10 * 24 * 60) });
    const phone = device(60, { createdAt: ago(120) });

    const sid = await signIn();

    expect(activeIds()).toEqual([laptop.id, sid].sort());
    expect(db.sessions.get(phone.id)!.isActive).toBe(false);
  });

  it('a second sign-in signs out nobody and writes nothing but its own row', async () => {
    const laptop = device(60);

    const sid = await signIn();

    expect(activeIds()).toEqual([laptop.id, sid].sort());
    expect(mockSessionUpdateMany).not.toHaveBeenCalled();
    expect(mockRefreshDeleteMany).not.toHaveBeenCalled();
  });

  it('trims an account that is already over the limit to the new device and the last used one', async () => {
    device(50);
    const latest = device(2);
    device(40);
    device(30);

    const sid = await signIn();

    expect(activeIds()).toEqual([latest.id, sid].sort());
  });

  it('the signing-in device is not evicted by its own run, however idle its row looks', async () => {
    const mine = device(500);
    const other = device(1);
    const third = device(2);

    const evicted = await enforceDeviceCap('user-1', mine.id);

    expect(evicted.map((row) => row.id)).toEqual([third.id]);
    expect(activeIds()).toEqual([mine.id, other.id].sort());
  });

  it('a revoked and an expired row do not count, and are left as they are', async () => {
    const laptop = device(30);
    const expired = device(1, { expiresAt: ago(1) });
    const revoked = device(2, { isActive: false });

    const sid = await signIn();

    expect(db.sessions.get(laptop.id)!.isActive).toBe(true);
    expect(db.sessions.get(sid)!.isActive).toBe(true);
    expect(db.sessions.get(expired.id)!.isActive).toBe(true);
    expect(db.sessions.get(revoked.id)!.isActive).toBe(false);
  });

  it("leaves another user's devices alone", async () => {
    const theirs = [
      device(100, { userId: 'user-2' }),
      device(101, { userId: 'user-2' }),
      device(102, { userId: 'user-2' }),
    ];
    device(30);
    device(40);

    await signIn();

    expect(activeIds('user-2')).toEqual(theirs.map((row) => row.id).sort());
  });

  it('a row no browser holds any more goes once it is the oldest', async () => {
    const ghost = device(600, { userAgent: null, sessionToken: null });
    const laptop = device(5);

    const sid = await signIn();

    expect(db.sessions.get(ghost.id)!.isActive).toBe(false);
    expect(activeIds()).toEqual([laptop.id, sid].sort());
  });

  it('breaks a tie on lastActiveAt by the newer sign-in, then by the higher id', async () => {
    const at = ago(10);
    const older = seedSession({
      id: 'z-older',
      lastActiveAt: at,
      createdAt: ago(90),
    });
    const newer = seedSession({
      id: 'a-newer',
      lastActiveAt: at,
      createdAt: ago(80),
    });
    const mine = seedSession({ id: 'mine' });

    await enforceDeviceCap('user-1', mine.id);

    expect(activeIds()).toEqual([newer.id, mine.id].sort());
    expect(older.isActive).toBe(false);

    db.sessions.clear();
    const created = ago(80);
    seedSession({ id: 'b-low', lastActiveAt: at, createdAt: created });
    seedSession({ id: 'c-high', lastActiveAt: at, createdAt: created });
    seedSession({ id: 'mine' });

    await enforceDeviceCap('user-1', 'mine');

    expect(activeIds()).toEqual(['c-high', 'mine']);
  });

  it('counts an ADMIN like everyone else', async () => {
    db.user = userRow({ role: 'ADMIN' });
    device(30);
    device(40);

    await signIn();

    expect(activeIds()).toHaveLength(2);
  });

  it('three sign-ins at once leave one or two devices', async () => {
    device(30);
    device(40);

    await Promise.all([signIn(), signIn(), signIn()]);

    expect(activeIds().length).toBeGreaterThanOrEqual(1);
    expect(activeIds().length).toBeLessThanOrEqual(2);
  });

  it.each([
    ['revoked', { isActive: false }],
    ["somebody else's", { userId: 'user-2' }],
  ])('a run whose own row is %s changes nothing', async (_what, data) => {
    const mine = device(0, data);
    const others = [device(10), device(20), device(30)];

    await expect(enforceDeviceCap('user-1', mine.id)).resolves.toEqual([]);

    for (const row of others) expect(row.isActive).toBe(true);
    expect(mockSessionUpdateMany).not.toHaveBeenCalled();
    expect(mockRefreshDeleteMany).not.toHaveBeenCalled();
  });

  it('deletes the refresh tokens of the evicted devices, and of no other', async () => {
    device(1, { sessionToken: 'hash-kept' });
    device(20, { sessionToken: 'hash-gone-1' });
    device(30, { sessionToken: null });
    device(40, { sessionToken: 'hash-gone-2' });

    await signIn();

    expect(mockRefreshDeleteMany).toHaveBeenCalledTimes(1);
    expect(mockRefreshDeleteMany).toHaveBeenCalledWith({
      where: { hashedToken: { in: ['hash-gone-1', 'hash-gone-2'] } },
    });
  });

  it('deletes the token bound after the rows were listed (a rotation in flight)', async () => {
    device(1);
    const phone = device(20, { sessionToken: 'hash-old' });
    const apply = mockSessionUpdateMany.getMockImplementation()!;
    // The device rotates between the listing and the ending of its row.
    mockSessionUpdateMany.mockImplementationOnce(async (args: unknown) => {
      phone.sessionToken = 'hash-new';
      return apply(args);
    });

    await signIn();

    expect(mockRefreshDeleteMany).toHaveBeenCalledWith({
      where: { hashedToken: { in: ['hash-new'] } },
    });
  });

  it('deletes no refresh token when no evicted row holds one', async () => {
    device(1);
    device(20);

    await signIn();

    expect(mockRefreshDeleteMany).not.toHaveBeenCalled();
  });

  it('answers with the id and user agent of each evicted device, and nothing else', async () => {
    device(1);
    const gone = device(20, {
      userAgent: CHROME_ON_WINDOWS,
      sessionToken: 'hash-gone',
    });
    const mine = device(0);

    await expect(enforceDeviceCap('user-1', mine.id)).resolves.toEqual([
      { id: gone.id, userAgent: CHROME_ON_WINDOWS },
    ]);
  });

  it('locks the account row first, and does everything on that one transaction', async () => {
    device(1);
    device(20, { sessionToken: 'hash-gone' });
    const mine = device(0);
    db.log = [];

    await enforceDeviceCap('user-1', mine.id);

    expect(db.log).toEqual([
      'tx:$queryRaw',
      'tx:userSession.findFirst',
      'tx:userSession.findMany',
      'tx:userSession.updateMany',
      'tx:userSession.findMany',
      'tx:refreshToken.deleteMany',
      'tx:commit',
    ]);
    const [strings, ...values] = mockQueryRaw.mock.calls[0] as [
      string[],
      ...unknown[],
    ];
    expect(strings.join('?')).toBe(
      'SELECT 1 FROM "User" WHERE "id" = ? FOR UPDATE'
    );
    expect(values).toEqual(['user-1']);
  });

  it('refuses an evicted device on this instance at once, though its answer was cached', async () => {
    const phone = device(60);
    device(1);
    await getDeviceSessionState('user-1', phone.id); // cached as active for 30 s

    await signIn();

    await expect(runJwt(sessionToken({ sid: phone.id }))).rejects.toThrow(
      'SESSION_REVOKED'
    );
  });

  it('forgets an evicted device only after the commit, so a read in between cannot bring it back', async () => {
    const phone = device(60);
    device(1);
    await getDeviceSessionState('user-1', phone.id);
    // Another request reads the row before the commit: it still sees it active.
    db.beforeCommit = async () => {
      const row = db.sessions.get(phone.id)!;
      row.isActive = true;
      await getDeviceSessionState('user-1', phone.id);
      row.isActive = false;
    };

    await signIn();

    await expect(getDeviceSessionState('user-1', phone.id)).resolves.toEqual({
      isActive: false,
    });
  });

  it('refuses the sign-in when the limit cannot be applied, and leaves no active new row', async () => {
    const laptop = device(1);
    const phone = device(20);
    mockQueryRaw.mockRejectedValue(new Error('lock timeout'));

    await expect(signIn()).rejects.toThrow('SIGN_IN_FAILED');

    expect(activeIds()).toEqual([laptop.id, phone.id].sort());
    expect(db.sessions.size).toBe(3);
    expect(console.error).toHaveBeenCalled();
  });

  it('keeps every other device when a later statement fails (one transaction)', async () => {
    const laptop = device(1);
    const phone = device(20, { sessionToken: 'hash-phone' });
    mockRefreshDeleteMany.mockRejectedValue(new Error('connection reset'));

    await expect(signIn()).rejects.toThrow('SIGN_IN_FAILED');

    expect(activeIds()).toEqual([laptop.id, phone.id].sort());
  });

  it('still refuses the sign-in when the new row cannot be marked inactive either', async () => {
    mockQueryRaw.mockRejectedValue(new Error('lock timeout'));
    mockSessionUpdateMany.mockRejectedValue(new Error('connection reset'));

    await expect(signIn()).rejects.toThrow('SIGN_IN_FAILED');
  });
});
