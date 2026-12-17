/**
 * @jest-environment node
 */
/**
 * The per-user failed current-password budget of `POST /api/user/password`.
 *
 * The route takes the current password and, when it is right, sets a new one, so without a budget a
 * stolen session could guess the password without end. Five attempts per user per 15 minutes,
 * counted before the password is looked at, in a counter of its own (`password-change:fail:<userId>`),
 * apart from the 2FA budgets. A right current password clears it. Redis down fails CLOSED (503), and
 * the old password stays.
 *
 * The route only runs here while the operation-service flag is off; operation-service has the same
 * behaviour with its own tests (`operation-service/src/users/users.password-budget.e2e.spec.ts`).
 */

import { NextRequest } from 'next/server';

import {
  createAccountDbFake,
  type AccountDbFake,
} from '../helpers/account-db-fake';

let mockFake: AccountDbFake;
const mockGetServerSession = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: (...a: unknown[]) => mockGetServerSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({
  __esModule: true,
  authOptions: {},
}));

jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: {
      findUnique: (...a: [never]) => mockFake.client.user.findUnique(...a),
    },
    $transaction: (...a: [never]) => mockFake.$transaction(...a),
  },
}));

// An in-memory stand-in for the shared Redis: INCR, TTL, EXPIRE, DEL.
const mockRedisStore = new Map<string, { value: number; ttl: number | null }>();
let mockRedisFail: 'all' | 'del' | null = null;
const mockGuard = (command: 'del' | 'other'): void => {
  if (mockRedisFail === 'all' || mockRedisFail === command) {
    throw new Error('redis down');
  }
};
const mockRedis = {
  incr: jest.fn(async (key: string) => {
    mockGuard('other');
    const next = (mockRedisStore.get(key)?.value ?? 0) + 1;
    mockRedisStore.set(key, {
      value: next,
      ttl: mockRedisStore.get(key)?.ttl ?? null,
    });
    return next;
  }),
  ttl: jest.fn(async (key: string) => {
    mockGuard('other');
    const entry = mockRedisStore.get(key);
    if (!entry) return -2;
    return entry.ttl ?? -1;
  }),
  expire: jest.fn(async (key: string, ttl: number) => {
    mockGuard('other');
    const entry = mockRedisStore.get(key);
    if (entry) entry.ttl = ttl;
    return entry ? 1 : 0;
  }),
  del: jest.fn(async (key: string) => {
    mockGuard('del');
    return mockRedisStore.delete(key) ? 1 : 0;
  }),
};
jest.mock('@/lib/redis/client', () => ({
  __esModule: true,
  getRedisClient: () => mockRedis,
}));

const mockCompare = jest.fn();
const mockHash = jest.fn();
jest.mock('bcryptjs', () => ({
  __esModule: true,
  compare: (...a: unknown[]) => mockCompare(...a),
  hash: (...a: unknown[]) => mockHash(...a),
}));

jest.mock('@/lib/email/email', () => ({
  __esModule: true,
  sendPasswordChangedEmail: jest.fn(),
}));
jest.mock('@/lib/security/device-detection', () => ({
  __esModule: true,
  getSecurityPreferences: jest.fn(async () => ({
    passwordChangeAlerts: false,
  })),
  getLoginContext: jest.fn(),
  formatLocation: jest.fn(),
}));

const mockUseOperationService = jest.fn(() => false);
jest.mock('@/lib/operation-service/flags', () => ({
  __esModule: true,
  shouldUseOperationServiceForUserProfile: () => mockUseOperationService(),
}));
const mockForward = jest.fn();
jest.mock('@/lib/operation-service/write-routes', () => ({
  __esModule: true,
  forwardRequestToOperationService: (...a: unknown[]) => mockForward(...a),
  OperationServiceError: class OperationServiceError extends Error {},
}));

import { POST } from '@/app/api/user/password/route';
import {
  PASSWORD_CHANGE_ATTEMPT_LIMIT,
  PASSWORD_CHANGE_ATTEMPT_WINDOW_SECONDS,
  twoFactorKeys,
} from '@/lib/auth/two-factor-token';

const KEY = 'password-change:fail:user-1';
const GOOD_PASSWORD = 'Correct-password1';
const NEW_PASSWORD = 'Brand-new-password2';
const OLD_HASH = 'password-hash';
const NEW_HASH = 'new-password-hash';
const BLOCKED = 'Too many failed attempts. Please try again later.';
const UNAVAILABLE = 'Service temporarily unavailable. Please try again later.';

function seed(overrides: Record<string, unknown> = {}): AccountDbFake {
  return createAccountDbFake({
    users: [
      {
        id: 'user-1',
        email: 'alice@example.com',
        name: 'Alice',
        password: OLD_HASH,
        sessionVersion: 2,
        ...overrides,
      },
    ],
    refreshTokens: [{ id: 'rt-1', userId: 'user-1', hashedToken: 'a' }],
  });
}

function change(
  body: unknown = {
    currentPassword: GOOD_PASSWORD,
    newPassword: NEW_PASSWORD,
  }
) {
  return POST(
    new NextRequest('http://localhost/api/user/password', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  );
}

const wrongPassword = () =>
  change({
    currentPassword: 'Wrong-password1',
    newPassword: NEW_PASSWORD,
  });

async function times(
  count: number,
  attempt: () => Promise<Response>
): Promise<number[]> {
  const statuses: number[] = [];
  for (let i = 0; i < count; i++) statuses.push((await attempt()).status);
  return statuses;
}

const storedPassword = (): unknown => mockFake.user('user-1')['password'];

beforeEach(() => {
  jest.clearAllMocks();
  mockRedisStore.clear();
  mockRedisFail = null;
  mockFake = seed();
  mockGetServerSession.mockResolvedValue({ user: { id: 'user-1' } });
  // The only stored password is GOOD_PASSWORD.
  mockCompare.mockImplementation(async (p: string) => p === GOOD_PASSWORD);
  mockHash.mockResolvedValue(NEW_HASH);
  mockUseOperationService.mockReturnValue(false);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('the budget contract shared with operation-service', () => {
  it('is 5 attempts per 15 minutes, in a key of its own', () => {
    expect(PASSWORD_CHANGE_ATTEMPT_LIMIT).toBe(5);
    expect(PASSWORD_CHANGE_ATTEMPT_WINDOW_SECONDS).toBe(900);
    expect(twoFactorKeys.passwordChangeAttempts('user-1')).toBe(KEY);
  });
});

describe('POST /api/user/password: the failed current-password budget', () => {
  it('answers 5 wrong passwords with 401, then 429 with Retry-After', async () => {
    expect(await times(5, wrongPassword)).toEqual(Array(5).fill(401));

    const sixth = await wrongPassword();

    expect(sixth.status).toBe(429);
    expect(sixth.headers.get('Retry-After')).toBe('900');
    expect(await sixth.json()).toEqual({ error: BLOCKED, message: BLOCKED });
    expect(storedPassword()).toBe(OLD_HASH);
  });

  it('refuses the right password once blocked, without looking at it', async () => {
    await times(5, wrongPassword);
    mockCompare.mockClear();

    const res = await change();

    expect(res.status).toBe(429);
    expect(mockCompare).not.toHaveBeenCalled();
    expect(storedPassword()).toBe(OLD_HASH);
  });

  it('counts before it checks, so a parallel burst gets 5 looks at the password', async () => {
    const statuses = (
      await Promise.all(Array.from({ length: 8 }, () => wrongPassword()))
    ).map((res) => res.status);

    expect(statuses.filter((s) => s === 401)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(3);
    expect(mockCompare).toHaveBeenCalledTimes(5);
  });

  it('starts a 15 minute window on the first attempt and does not extend it', async () => {
    await times(3, wrongPassword);

    expect(mockRedisStore.get(KEY)).toEqual({ value: 3, ttl: 900 });
    expect(mockRedis.expire).toHaveBeenCalledTimes(1);
  });

  it('says how long is left of the window', async () => {
    mockRedisStore.set(KEY, { value: 5, ttl: 37 });

    const res = await change();

    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('37');
  });

  it('clears the budget BEFORE it changes the password', async () => {
    await times(4, wrongPassword);
    expect(mockRedisStore.get(KEY)?.value).toBe(4);
    let failuresWhenHashed: boolean | undefined;
    mockHash.mockImplementation(async () => {
      failuresWhenHashed = mockRedisStore.has(KEY);
      return NEW_HASH;
    });

    const res = await change();

    expect(res.status).toBe(200);
    expect(failuresWhenHashed).toBe(false);
    expect(mockRedisStore.has(KEY)).toBe(false);
    expect(storedPassword()).toBe(NEW_HASH);
  });

  it('clears the budget on a right current password even when the new one is refused', async () => {
    await times(4, wrongPassword);

    const res = await change({
      currentPassword: GOOD_PASSWORD,
      newPassword: GOOD_PASSWORD,
    });

    expect(res.status).toBe(400);
    expect(mockRedisStore.has(KEY)).toBe(false);
  });

  it('is separate from the 2FA budgets, both ways', async () => {
    const others = [
      '2fa:fail:user-1',
      '2fa:disable:fail:user-1',
      '2fa:backup-codes:fail:user-1',
    ];
    for (const key of others) mockRedisStore.set(key, { value: 99, ttl: 900 });

    expect((await wrongPassword()).status).toBe(401);
    expect((await change()).status).toBe(200);

    for (const key of others) {
      expect(mockRedisStore.get(key)?.value).toBe(99);
    }
  });

  it('is one budget per user', async () => {
    await times(6, wrongPassword);
    mockGetServerSession.mockResolvedValue({ user: { id: 'user-2' } });
    mockFake = seed({ id: 'user-2' });

    expect((await wrongPassword()).status).toBe(401);
  });

  describe('spends nothing on a request that cannot change the password', () => {
    it.each([
      ['an invalid body', {}, {}, 400],
      ['an OAuth-only account', { password: null }, undefined, 400],
      ['no such user', { id: 'someone-else' }, undefined, 404],
    ])('%s', async (_label, overrides, body, status) => {
      mockFake = seed(overrides);

      expect((await change(body)).status).toBe(status);
      expect(mockRedis.incr).not.toHaveBeenCalled();
    });

    it('no session', async () => {
      mockGetServerSession.mockResolvedValue(null);

      expect((await change()).status).toBe(401);
      expect(mockRedis.incr).not.toHaveBeenCalled();
    });

    it('a request that is forwarded to operation-service, which counts it', async () => {
      mockUseOperationService.mockReturnValue(true);
      mockForward.mockResolvedValue({ status: 200, body: { success: true } });

      expect((await change()).status).toBe(200);
      expect(mockRedis.incr).not.toHaveBeenCalled();
    });
  });

  describe('when Redis is down (fails closed)', () => {
    it('answers 503 without looking at the password', async () => {
      mockRedisFail = 'all';

      const res = await change();

      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({
        error: UNAVAILABLE,
        message: UNAVAILABLE,
      });
      expect(mockCompare).not.toHaveBeenCalled();
      expect(storedPassword()).toBe(OLD_HASH);
    });

    it('keeps the old password when the budget cannot be cleared', async () => {
      mockRedisFail = 'del';

      const res = await change();

      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({
        error: UNAVAILABLE,
        message: UNAVAILABLE,
      });
      expect(mockHash).not.toHaveBeenCalled();
      expect(storedPassword()).toBe(OLD_HASH);
      expect(mockFake.user('user-1')['sessionVersion']).toBe(2);
      expect(mockFake.refreshTokensOf('user-1')).toHaveLength(1);
    });
  });
});
