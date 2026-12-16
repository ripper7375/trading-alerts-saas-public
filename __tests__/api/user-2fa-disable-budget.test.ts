/**
 * @jest-environment node
 */
/**
 * The per-user attempt budget of `POST /api/user/2fa/disable` (WS-8b Deviation 8(d)).
 *
 * The route takes the current password AND a TOTP code, so without a budget a stolen session could
 * guess either of them without end. Five attempts per user per 15 minutes, counted before anything
 * secret is looked at, in a counter of its own (`2fa:disable:fail:<userId>`): a typo on the
 * settings page never locks the sign-in, and a used-up sign-in budget never locks the settings.
 * Redis down fails CLOSED (503), and 2FA stays on.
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
      updateMany: (...a: [never]) => mockFake.client.user.updateMany(...a),
    },
    refreshToken: {
      deleteMany: (...a: [never]) =>
        mockFake.client.refreshToken.deleteMany(...a),
    },
    securityAlert: { create: jest.fn().mockResolvedValue({}) },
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

const mockVerifyTOTP = jest.fn();
const mockDecryptSecret = jest.fn();
jest.mock('@/lib/auth/two-factor', () => ({
  __esModule: true,
  verifyTOTP: (...a: unknown[]) => mockVerifyTOTP(...a),
  decryptSecret: (...a: unknown[]) => mockDecryptSecret(...a),
}));

const mockCompare = jest.fn();
jest.mock('bcryptjs', () => ({
  __esModule: true,
  compare: (...a: unknown[]) => mockCompare(...a),
}));

jest.mock('@/lib/email/email', () => ({
  __esModule: true,
  sendTwoFactorDisabledEmail: jest.fn().mockResolvedValue({ success: true }),
}));
jest.mock('@/lib/security/device-detection', () => ({
  __esModule: true,
  getLoginContext: async () => ({ ipAddress: '203.0.113.7', location: null }),
  formatLocation: () => 'Unknown location',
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

import { POST } from '@/app/api/user/2fa/disable/route';
import {
  DISABLE_TWO_FACTOR_ATTEMPT_LIMIT,
  DISABLE_TWO_FACTOR_ATTEMPT_WINDOW_SECONDS,
  twoFactorKeys,
} from '@/lib/auth/two-factor-token';

const KEY = '2fa:disable:fail:user-1';
const GOOD_PASSWORD = 'correct-password';
const GOOD_CODE = '654321';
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
        twoFactorBackupCodes: '["hash-a"]',
        twoFactorVerifiedAt: null,
        ...overrides,
      },
    ],
  });
}

function disable(password = GOOD_PASSWORD, code = GOOD_CODE) {
  return POST(
    new NextRequest('http://localhost/api/user/2fa/disable', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password, code }),
    })
  );
}

const wrongPassword = () => disable('wrong-password');
const wrongCode = () => disable(GOOD_PASSWORD, '000000');

async function times(
  count: number,
  attempt: () => Promise<Response>
): Promise<number[]> {
  const statuses: number[] = [];
  for (let i = 0; i < count; i++) statuses.push((await attempt()).status);
  return statuses;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRedisStore.clear();
  mockRedisFail = null;
  mockFake = seed();
  mockGetServerSession.mockResolvedValue({ user: { id: 'user-1' } });
  mockCompare.mockImplementation(async (p: string) => p === GOOD_PASSWORD);
  mockVerifyTOTP.mockImplementation((code: string) => code === GOOD_CODE);
  mockDecryptSecret.mockReturnValue('plain-secret');
  mockUseOperationService.mockReturnValue(false);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('the budget contract shared with operation-service', () => {
  it('is 5 attempts per 15 minutes, in a key of its own', () => {
    expect(DISABLE_TWO_FACTOR_ATTEMPT_LIMIT).toBe(5);
    expect(DISABLE_TWO_FACTOR_ATTEMPT_WINDOW_SECONDS).toBe(900);
    expect(twoFactorKeys.disableAttempts('user-1')).toBe(KEY);
  });
});

describe('POST /api/user/2fa/disable: the per-user attempt budget', () => {
  it.each([
    ['wrong passwords', wrongPassword, 401],
    ['wrong codes', wrongCode, 400],
  ])(
    'answers 5 %s as before, then 429 with Retry-After',
    async (_label, attempt, status) => {
      expect(await times(5, attempt)).toEqual(Array(5).fill(status));

      const sixth = await attempt();

      expect(sixth.status).toBe(429);
      expect(sixth.headers.get('Retry-After')).toBe('900');
      expect(await sixth.json()).toEqual({ error: BLOCKED_ERROR });
    }
  );

  it('spends one budget on passwords and codes together', async () => {
    await times(3, wrongPassword);
    await times(2, wrongCode);

    expect((await wrongPassword()).status).toBe(429);
  });

  it('refuses a right password and code once blocked, without looking at them', async () => {
    await times(5, wrongPassword);
    mockCompare.mockClear();
    mockVerifyTOTP.mockClear();

    const res = await disable();

    expect(res.status).toBe(429);
    expect(mockCompare).not.toHaveBeenCalled();
    expect(mockVerifyTOTP).not.toHaveBeenCalled();
    expect(mockFake.user('user-1')['twoFactorEnabled']).toBe(true);
    expect(mockFake.log).not.toContain('begin');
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

    const res = await disable();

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

      const res = await disable();

      expect(res.status).toBe(429);
      expect(res.headers.get('Retry-After')).toBe(header);
    }
  );

  it('clears the budget when 2FA is switched off', async () => {
    await times(4, wrongPassword);

    const res = await disable();

    expect(res.status).toBe(200);
    expect(mockRedisStore.has(KEY)).toBe(false);
    expect(mockFake.user('user-1')['twoFactorEnabled']).toBe(false);
  });

  it('is separate from the sign-in budget of wrong codes, both ways', async () => {
    mockRedisStore.set('2fa:fail:user-1', { value: 10, ttl: 900 });

    expect((await wrongPassword()).status).toBe(401);
    await times(5, wrongPassword);

    expect(mockRedisStore.get('2fa:fail:user-1')).toEqual({
      value: 10,
      ttl: 900,
    });
  });

  it('is one budget per user', async () => {
    await times(6, wrongPassword);
    mockGetServerSession.mockResolvedValue({ user: { id: 'user-2' } });
    mockFake = seed({ id: 'user-2' });

    expect((await wrongPassword()).status).toBe(401);
  });

  describe('spends nothing on a request that cannot switch 2FA off', () => {
    it.each([
      ['an invalid body', {}, () => disable(GOOD_PASSWORD, 'abc'), 400],
      ['2FA already off', { twoFactorEnabled: false }, () => disable(), 400],
      ['an OAuth-only account', { password: null }, () => disable(), 400],
      ['no stored secret', { twoFactorSecret: null }, () => disable(), 500],
      ['no such user', { id: 'someone-else' }, () => disable(), 404],
    ])('%s', async (_label, overrides, attempt, status) => {
      mockFake = seed(overrides);

      expect((await attempt()).status).toBe(status);
      expect(mockRedis.incr).not.toHaveBeenCalled();
    });

    it('a secret that does not decrypt', async () => {
      mockDecryptSecret.mockImplementation(() => {
        throw new Error('bad ciphertext');
      });

      expect((await disable()).status).toBe(500);
      expect(mockRedis.incr).not.toHaveBeenCalled();
    });

    it('a request that is forwarded to operation-service, which counts it', async () => {
      mockUseOperationService.mockReturnValue(true);
      mockForward.mockResolvedValue({ status: 200, body: { success: true } });

      expect((await disable()).status).toBe(200);
      expect(mockRedis.incr).not.toHaveBeenCalled();
    });
  });

  describe('when Redis is down (fails closed)', () => {
    it('answers 503 without looking at the password or the code', async () => {
      mockRedisFail = 'all';

      const res = await disable();

      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: UNAVAILABLE_ERROR });
      expect(mockCompare).not.toHaveBeenCalled();
      expect(mockVerifyTOTP).not.toHaveBeenCalled();
      expect(mockFake.user('user-1')['twoFactorEnabled']).toBe(true);
    });

    it('keeps 2FA on when the budget cannot be cleared', async () => {
      mockRedisFail = 'del';

      const res = await disable();

      expect(res.status).toBe(503);
      expect(mockFake.user('user-1')['twoFactorEnabled']).toBe(true);
      expect(mockFake.user('user-1')['sessionVersion']).toBe(2);
      expect(mockFake.log).not.toContain('begin');
    });
  });
});
