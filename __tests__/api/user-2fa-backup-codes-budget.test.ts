/**
 * @jest-environment node
 */
/**
 * The per-user failed-password budget of `POST /api/user/2fa/backup-codes`.
 *
 * The route takes the current password and, when it is right, replaces every backup code, so without
 * a budget a stolen session could guess the password without end. Five attempts per user per 15
 * minutes, counted before the password is looked at, in a counter of its own
 * (`2fa:backup-codes:fail:<userId>`), apart from the sign-in and the switch-off budgets. A right
 * password clears it. Redis down fails CLOSED (503), and the old backup codes stay valid.
 *
 * The route only runs here while the operation-service flag is off; operation-service has the same
 * behaviour with its own tests (`operation-service/src/auth/two-factor.service.spec.ts`).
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
      update: (...a: [never]) => mockFake.client.user.update(...a),
    },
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

const mockGenerateBackupCodes = jest.fn();
jest.mock('@/lib/auth/two-factor', () => ({
  __esModule: true,
  generateBackupCodes: (...a: unknown[]) => mockGenerateBackupCodes(...a),
  formatBackupCodesForDisplay: (codes: string[]) => codes,
}));

const mockCompare = jest.fn();
jest.mock('bcryptjs', () => ({
  __esModule: true,
  compare: (...a: unknown[]) => mockCompare(...a),
}));

const mockUseOperationService = jest.fn(() => false);
jest.mock('@/lib/operation-service/flags', () => ({
  __esModule: true,
  shouldUseOperationServiceForUser2FA: () => mockUseOperationService(),
}));
const mockForward = jest.fn();
jest.mock('@/lib/operation-service/write-routes', () => ({
  __esModule: true,
  forwardRequestToOperationService: (...a: unknown[]) => mockForward(...a),
  OperationServiceError: class OperationServiceError extends Error {},
}));

import { POST } from '@/app/api/user/2fa/backup-codes/route';
import {
  BACKUP_CODES_ATTEMPT_LIMIT,
  BACKUP_CODES_ATTEMPT_WINDOW_SECONDS,
  twoFactorKeys,
} from '@/lib/auth/two-factor-token';

const KEY = '2fa:backup-codes:fail:user-1';
const GOOD_PASSWORD = 'correct-password';
const OLD_CODES = '["hash-a"]';
const NEW_CODES = '["hash-new"]';
const BLOCKED_ERROR = 'Too many failed attempts. Please try again later.';
const UNAVAILABLE_ERROR =
  'Service temporarily unavailable. Please try again later.';

function seed(overrides: Record<string, unknown> = {}): AccountDbFake {
  return createAccountDbFake({
    users: [
      {
        id: 'user-1',
        email: 'alice@example.com',
        name: 'Alice',
        password: 'password-hash',
        sessionVersion: 2,
        twoFactorEnabled: true,
        twoFactorSecret: 'encrypted-secret',
        twoFactorBackupCodes: OLD_CODES,
        twoFactorVerifiedAt: null,
        ...overrides,
      },
    ],
  });
}

function regenerate(body: unknown = { password: GOOD_PASSWORD }) {
  return POST(
    new NextRequest('http://localhost/api/user/2fa/backup-codes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  );
}

const wrongPassword = () => regenerate({ password: 'wrong-password' });

async function times(
  count: number,
  attempt: () => Promise<Response>
): Promise<number[]> {
  const statuses: number[] = [];
  for (let i = 0; i < count; i++) statuses.push((await attempt()).status);
  return statuses;
}

const storedCodes = (): unknown =>
  mockFake.user('user-1')['twoFactorBackupCodes'];

beforeEach(() => {
  jest.clearAllMocks();
  mockRedisStore.clear();
  mockRedisFail = null;
  mockFake = seed();
  mockGetServerSession.mockResolvedValue({ user: { id: 'user-1' } });
  mockCompare.mockImplementation(async (p: string) => p === GOOD_PASSWORD);
  mockGenerateBackupCodes.mockResolvedValue({
    plainCodes: ['AAAA-1111'],
    hashedCodes: ['hash-new'],
  });
  mockUseOperationService.mockReturnValue(false);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('the budget contract shared with operation-service', () => {
  it('is 5 attempts per 15 minutes, in a key of its own', () => {
    expect(BACKUP_CODES_ATTEMPT_LIMIT).toBe(5);
    expect(BACKUP_CODES_ATTEMPT_WINDOW_SECONDS).toBe(900);
    expect(twoFactorKeys.backupCodesAttempts('user-1')).toBe(KEY);
  });
});

describe('POST /api/user/2fa/backup-codes: the failed-password budget', () => {
  it('answers 5 wrong passwords with 401, then 429 with Retry-After', async () => {
    expect(await times(5, wrongPassword)).toEqual(Array(5).fill(401));

    const sixth = await wrongPassword();

    expect(sixth.status).toBe(429);
    expect(sixth.headers.get('Retry-After')).toBe('900');
    expect(await sixth.json()).toEqual({ error: BLOCKED_ERROR });
  });

  it('refuses the right password once blocked, without looking at it', async () => {
    await times(5, wrongPassword);
    mockCompare.mockClear();

    const res = await regenerate();

    expect(res.status).toBe(429);
    expect(mockCompare).not.toHaveBeenCalled();
    expect(mockGenerateBackupCodes).not.toHaveBeenCalled();
    expect(storedCodes()).toBe(OLD_CODES);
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

  it('gives a counter that lost its lifetime a new one, so it cannot lock for good', async () => {
    mockRedisStore.set(KEY, { value: 9, ttl: null });

    const res = await regenerate();

    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('900');
    expect(mockRedisStore.get(KEY)?.ttl).toBe(900);
  });

  it.each([
    [37, '37'],
    [0, '1'],
  ])(
    'says how long is left of the window (ttl %s gives Retry-After %s)',
    async (ttl, header) => {
      mockRedisStore.set(KEY, { value: 5, ttl });

      const res = await regenerate();

      expect(res.status).toBe(429);
      expect(res.headers.get('Retry-After')).toBe(header);
    }
  );

  it('clears the budget BEFORE it replaces the codes', async () => {
    await times(4, wrongPassword);

    const res = await regenerate();

    expect(res.status).toBe(200);
    expect(mockRedisStore.has(KEY)).toBe(false);
    expect(storedCodes()).toBe(NEW_CODES);
    expect(mockRedis.del.mock.invocationCallOrder[0]).toBeLessThan(
      mockGenerateBackupCodes.mock.invocationCallOrder[0]!
    );
    expect((await wrongPassword()).status).toBe(401);
  });

  it('is separate from the sign-in and switch-off budgets, both ways', async () => {
    mockRedisStore.set('2fa:fail:user-1', { value: 10, ttl: 900 });
    mockRedisStore.set('2fa:disable:fail:user-1', { value: 5, ttl: 900 });

    expect((await wrongPassword()).status).toBe(401);
    expect((await regenerate()).status).toBe(200);

    expect(mockRedisStore.get('2fa:fail:user-1')?.value).toBe(10);
    expect(mockRedisStore.get('2fa:disable:fail:user-1')?.value).toBe(5);
  });

  it('is one budget per user', async () => {
    await times(6, wrongPassword);
    mockGetServerSession.mockResolvedValue({ user: { id: 'user-2' } });
    mockFake = seed({ id: 'user-2' });

    expect((await wrongPassword()).status).toBe(401);
  });

  describe('spends nothing on a request that cannot replace the codes', () => {
    it.each([
      ['an invalid body', {}, {}, 400],
      ['2FA not enabled', { twoFactorEnabled: false }, undefined, 400],
      ['an OAuth-only account', { password: null }, undefined, 400],
      ['no such user', { id: 'someone-else' }, undefined, 404],
    ])('%s', async (_label, overrides, body, status) => {
      mockFake = seed(overrides);

      expect((await regenerate(body)).status).toBe(status);
      expect(mockRedis.incr).not.toHaveBeenCalled();
    });

    it('no session', async () => {
      mockGetServerSession.mockResolvedValue(null);

      expect((await regenerate()).status).toBe(401);
      expect(mockRedis.incr).not.toHaveBeenCalled();
    });

    it('a request that is forwarded to operation-service, which counts it', async () => {
      mockUseOperationService.mockReturnValue(true);
      mockForward.mockResolvedValue({ status: 200, body: { success: true } });

      expect((await regenerate()).status).toBe(200);
      expect(mockRedis.incr).not.toHaveBeenCalled();
    });
  });

  describe('when Redis is down (fails closed)', () => {
    it('answers 503 without looking at the password', async () => {
      mockRedisFail = 'all';

      const res = await regenerate();

      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: UNAVAILABLE_ERROR });
      expect(mockCompare).not.toHaveBeenCalled();
      expect(storedCodes()).toBe(OLD_CODES);
    });

    it('keeps the old codes when the budget cannot be cleared', async () => {
      mockRedisFail = 'del';

      const res = await regenerate();

      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: UNAVAILABLE_ERROR });
      expect(mockGenerateBackupCodes).not.toHaveBeenCalled();
      expect(storedCodes()).toBe(OLD_CODES);
    });
  });
});
