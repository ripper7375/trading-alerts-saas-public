/**
 * @jest-environment node
 */
/**
 * CODE-01A: the two-stage 2FA tokens and the verify step that mints them.
 *
 * Stage one is a CHALLENGE (the password was right; 5 minutes; proves nothing else). Stage two is
 * a COMPLETION (the code was right; 60 seconds; one use). Only a completion opens a session.
 *
 * Three groups: the contract (the literals operation-service must share), the token module, and
 * `POST /api/user/2fa/verify`.
 */

import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { NextRequest } from 'next/server';

jest.mock('next-auth/providers/credentials', () => ({
  __esModule: true,
  default: (options: { id: string }) => ({ id: options.id, options }),
}));

// An in-memory stand-in for the shared Redis: SET ... EX ... NX, EXISTS, INCR, DECR, TTL, EXPIRE,
// DEL.
const mockRedisStore = new Map<string, { value: string; ttl: number | null }>();
let mockRedisDown = false;
let mockRedisFailPrefix: string | null = null;
const mockGuard = (key: string): void => {
  if (mockRedisDown) throw new Error('redis down');
  if (mockRedisFailPrefix && key.startsWith(mockRedisFailPrefix)) {
    throw new Error('redis failed on this key');
  }
};
const mockRedis = {
  set: jest.fn(async (key: string, value: string, ...args: unknown[]) => {
    mockGuard(key);
    const ttl = args[0] === 'EX' ? (args[1] as number) : null;
    if (args.includes('NX') && mockRedisStore.has(key)) return null;
    mockRedisStore.set(key, { value, ttl });
    return 'OK';
  }),
  exists: jest.fn(async (key: string) => {
    mockGuard(key);
    return mockRedisStore.has(key) ? 1 : 0;
  }),
  incr: jest.fn(async (key: string) => {
    mockGuard(key);
    const next = Number(mockRedisStore.get(key)?.value ?? '0') + 1;
    mockRedisStore.set(key, {
      value: String(next),
      ttl: mockRedisStore.get(key)?.ttl ?? null,
    });
    return next;
  }),
  expire: jest.fn(async (key: string, ttl: number) => {
    mockGuard(key);
    const entry = mockRedisStore.get(key);
    if (entry) entry.ttl = ttl;
    return entry ? 1 : 0;
  }),
  decr: jest.fn(async (key: string) => {
    mockGuard(key);
    const next = Number(mockRedisStore.get(key)?.value ?? '0') - 1;
    mockRedisStore.set(key, {
      value: String(next),
      ttl: mockRedisStore.get(key)?.ttl ?? null,
    });
    return next;
  }),
  ttl: jest.fn(async (key: string) => {
    mockGuard(key);
    const entry = mockRedisStore.get(key);
    if (!entry) return -2;
    return entry.ttl ?? -1;
  }),
  del: jest.fn(async (...keys: string[]) => {
    let removed = 0;
    for (const key of keys) {
      mockGuard(key);
      if (mockRedisStore.delete(key)) removed += 1;
    }
    return removed;
  }),
};
let mockRedisClientError: Error | null = null;
jest.mock('@/lib/redis/client', () => ({
  __esModule: true,
  getRedisClient: () => {
    if (mockRedisClientError) throw mockRedisClientError;
    return mockRedis;
  },
}));

const mockUserFindUnique = jest.fn();
const mockUserUpdate = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: {
      findUnique: (...a: unknown[]) => mockUserFindUnique(...a),
      update: (...a: unknown[]) => mockUserUpdate(...a),
    },
  },
}));

const mockVerifyTOTP = jest.fn();
const mockVerifyBackupCode = jest.fn();
jest.mock('@/lib/auth/two-factor', () => ({
  __esModule: true,
  verifyTOTP: (...a: unknown[]) => mockVerifyTOTP(...a),
  decryptSecret: () => 'plain-totp-secret',
  verifyBackupCode: (...a: unknown[]) => mockVerifyBackupCode(...a),
  isBackupCode: (code: string) => /^[A-Z0-9]{8}$/.test(code),
}));

jest.mock('@/lib/operation-service/flags', () => ({
  __esModule: true,
  shouldUseOperationServiceForUser2FA: () => false,
}));
jest.mock('@/lib/operation-service/write-routes', () => ({
  __esModule: true,
  forwardRequestToOperationServiceOptionalAuth: jest.fn(),
  OperationServiceError: class OperationServiceError extends Error {
    status = 500;
    body: unknown = {};
  },
}));

import { POST } from '@/app/api/user/2fa/verify/route';
import { authOptions } from '@/lib/auth/auth-options';
import {
  ATTEMPTS_KEY_TTL_SECONDS,
  CHALLENGE_TTL_SECONDS,
  CHALLENGE_USED_TTL_SECONDS,
  COMPLETION_TTL_SECONDS,
  COMPLETION_USED_TTL_SECONDS,
  MAX_CODE_ATTEMPTS,
  TOTP_REPLAY_TTL_SECONDS,
  TWO_FACTOR_CHALLENGE,
  TWO_FACTOR_ISSUER,
  TWO_FACTOR_VERIFIED,
  TwoFactorUnavailableError,
  USER_TWO_FACTOR_FAILURE_LIMIT,
  USER_TWO_FACTOR_FAILURE_WINDOW_SECONDS,
  DISABLE_TWO_FACTOR_ATTEMPT_LIMIT,
  DISABLE_TWO_FACTOR_ATTEMPT_WINDOW_SECONDS,
  BACKUP_CODES_ATTEMPT_LIMIT,
  BACKUP_CODES_ATTEMPT_WINDOW_SECONDS,
  PASSWORD_CHANGE_ATTEMPT_LIMIT,
  PASSWORD_CHANGE_ATTEMPT_WINDOW_SECONDS,
  clearUserTwoFactorFailures,
  consumeOnce,
  isConsumed,
  registerAttempt,
  reserveUserTwoFactorAttempt,
  reserveUserTwoFactorAttemptWithVerdict,
  signChallenge,
  signCompletion,
  twoFactorKeys,
  verifyTwoFactorToken,
} from '@/lib/auth/two-factor-token';

const SECRET = 'two-factor-token-test-secret';

function setEnv(key: string, value: string | undefined): void {
  if (value === undefined) Reflect.deleteProperty(process.env, key);
  else Reflect.set(process.env, key, value);
}

function decode(token: string): jwt.JwtPayload {
  return jwt.verify(token, SECRET, {
    algorithms: ['HS256'],
    issuer: 'davintrade-2fa',
  }) as jwt.JwtPayload;
}

beforeEach(() => {
  mockRedisStore.clear();
  mockRedisDown = false;
  mockRedisFailPrefix = null;
  mockRedisClientError = null;
  jest.clearAllMocks();
  setEnv('NEXTAUTH_SECRET', SECRET);
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

// ─── The contract ─────────────────────────────────────────────────────────────

/**
 * The same block is in `operation-service/src/auth/two-factor-token.util.spec.ts`. The two stacks
 * mint and check each other's tokens against ONE Redis, so a drift in either file's literals fails
 * that stack's test.
 */
const CONTRACT = {
  purposes: { challenge: '2fa_challenge', verified: '2fa_verified' },
  issuer: 'davintrade-2fa',
  ttlSeconds: {
    challenge: 300,
    completion: 60,
    attemptsKey: 300,
    challengeUsed: 300,
    completionUsed: 120,
    totpReplay: 90,
  },
  maxCodeAttempts: 5,
  // WS-8b: the wrong codes ONE user gets across all challenges, in both stacks together.
  userFailureBudget: { limit: 10, windowSeconds: 900 },
  // The attempts ONE user gets to switch 2FA off (password + code), in both stacks together.
  disableBudget: { limit: 5, windowSeconds: 900 },
  // The password attempts ONE user gets to replace the backup codes, in both stacks together.
  backupCodesBudget: { limit: 5, windowSeconds: 900 },
  // The current-password attempts ONE user gets to change the password, in both stacks together.
  passwordChangeBudget: { limit: 5, windowSeconds: 900 },
  keys: {
    attempts: '2fa:attempts:J1',
    used: '2fa:used:J1',
    totp: '2fa:totp:U1:123456',
    userFailures: '2fa:fail:U1',
    disableAttempts: '2fa:disable:fail:U1',
    backupCodesAttempts: '2fa:backup-codes:fail:U1',
    passwordChangeAttempts: 'password-change:fail:U1',
  },
};

describe('the contract shared with operation-service', () => {
  it('exports exactly the agreed purposes, issuer, lifetimes and attempt limit', () => {
    expect({
      purposes: {
        challenge: TWO_FACTOR_CHALLENGE,
        verified: TWO_FACTOR_VERIFIED,
      },
      issuer: TWO_FACTOR_ISSUER,
      ttlSeconds: {
        challenge: CHALLENGE_TTL_SECONDS,
        completion: COMPLETION_TTL_SECONDS,
        attemptsKey: ATTEMPTS_KEY_TTL_SECONDS,
        challengeUsed: CHALLENGE_USED_TTL_SECONDS,
        completionUsed: COMPLETION_USED_TTL_SECONDS,
        totpReplay: TOTP_REPLAY_TTL_SECONDS,
      },
      maxCodeAttempts: MAX_CODE_ATTEMPTS,
    }).toEqual({
      purposes: CONTRACT.purposes,
      issuer: CONTRACT.issuer,
      ttlSeconds: CONTRACT.ttlSeconds,
      maxCodeAttempts: CONTRACT.maxCodeAttempts,
    });
  });

  it('builds the agreed Redis keys', () => {
    expect({
      attempts: twoFactorKeys.attempts('J1'),
      used: twoFactorKeys.used('J1'),
      totp: twoFactorKeys.totp('U1', '123456'),
      userFailures: twoFactorKeys.userFailures('U1'),
      disableAttempts: twoFactorKeys.disableAttempts('U1'),
      backupCodesAttempts: twoFactorKeys.backupCodesAttempts('U1'),
      passwordChangeAttempts: twoFactorKeys.passwordChangeAttempts('U1'),
    }).toEqual(CONTRACT.keys);
  });

  it('exports the agreed per-user budget of wrong codes (WS-8b)', () => {
    expect({
      limit: USER_TWO_FACTOR_FAILURE_LIMIT,
      windowSeconds: USER_TWO_FACTOR_FAILURE_WINDOW_SECONDS,
    }).toEqual(CONTRACT.userFailureBudget);
  });

  it('exports the agreed per-user budget of 2FA switch-off attempts', () => {
    expect({
      limit: DISABLE_TWO_FACTOR_ATTEMPT_LIMIT,
      windowSeconds: DISABLE_TWO_FACTOR_ATTEMPT_WINDOW_SECONDS,
    }).toEqual(CONTRACT.disableBudget);
  });

  it('exports the agreed per-user budget of backup-code regeneration attempts', () => {
    expect({
      limit: BACKUP_CODES_ATTEMPT_LIMIT,
      windowSeconds: BACKUP_CODES_ATTEMPT_WINDOW_SECONDS,
    }).toEqual(CONTRACT.backupCodesBudget);
  });

  it('exports the agreed per-user budget of password-change attempts', () => {
    expect({
      limit: PASSWORD_CHANGE_ATTEMPT_LIMIT,
      windowSeconds: PASSWORD_CHANGE_ATTEMPT_WINDOW_SECONDS,
    }).toEqual(CONTRACT.passwordChangeBudget);
  });

  it('signs HS256 tokens with the agreed issuer, subject and lifetimes', () => {
    const challenge = signChallenge({ userId: 'U1', email: 'a@b.test' });
    const completion = signCompletion({ userId: 'U1', challengeJti: 'J1' });

    expect(jwt.decode(challenge, { complete: true })?.header.alg).toBe('HS256');
    const c = decode(challenge);
    expect(c['purpose']).toBe(CONTRACT.purposes.challenge);
    expect(c.iss).toBe(CONTRACT.issuer);
    expect(c.sub).toBe('U1');
    expect(c['email']).toBe('a@b.test');
    expect((c.exp ?? 0) - (c.iat ?? 0)).toBe(CONTRACT.ttlSeconds.challenge);

    const d = decode(completion);
    expect(d['purpose']).toBe(CONTRACT.purposes.verified);
    expect(d.iss).toBe(CONTRACT.issuer);
    expect(d.sub).toBe('U1');
    expect(d['chal']).toBe('J1');
    expect((d.exp ?? 0) - (d.iat ?? 0)).toBe(CONTRACT.ttlSeconds.completion);
    expect(d.jti).not.toBe(c.jti);
  });
});

// ─── The token module ─────────────────────────────────────────────────────────

describe('verifyTwoFactorToken', () => {
  it('returns the user, the e-mail and the jti of a challenge', () => {
    const token = signChallenge({ userId: 'U1', email: 'a@b.test' });

    expect(verifyTwoFactorToken(token, TWO_FACTOR_CHALLENGE)).toEqual({
      userId: 'U1',
      email: 'a@b.test',
      jti: decode(token).jti,
    });
  });

  it('returns the challenge jti of a completion', () => {
    const token = signCompletion({ userId: 'U1', challengeJti: 'J1' });

    expect(verifyTwoFactorToken(token, TWO_FACTOR_VERIFIED)).toMatchObject({
      userId: 'U1',
      jti: decode(token).jti,
      chal: 'J1',
    });
  });

  it('refuses a challenge where a completion is expected and the other way round', () => {
    const challenge = signChallenge({ userId: 'U1', email: 'a@b.test' });
    const completion = signCompletion({ userId: 'U1', challengeJti: 'J1' });

    expect(() =>
      verifyTwoFactorToken(challenge, TWO_FACTOR_VERIFIED)
    ).toThrow();
    expect(() =>
      verifyTwoFactorToken(completion, TWO_FACTOR_CHALLENGE)
    ).toThrow();
  });

  it.each([
    [
      'the old purpose 2fa_verification',
      () =>
        jwt.sign(
          { userId: 'U1', email: 'a@b.test', purpose: '2fa_verification' },
          SECRET,
          { expiresIn: '5m' }
        ),
    ],
    [
      'no purpose at all',
      () => jwt.sign({ userId: 'U1', email: 'a@b.test' }, SECRET),
    ],
    [
      'another secret',
      () =>
        jwt.sign({ purpose: '2fa_challenge', jti: 'j' }, 'other-secret', {
          issuer: 'davintrade-2fa',
          subject: 'U1',
        }),
    ],
    [
      'another issuer',
      () =>
        jwt.sign({ purpose: '2fa_challenge', jti: 'j' }, SECRET, {
          issuer: 'other',
          subject: 'U1',
        }),
    ],
    [
      'another algorithm',
      () =>
        jwt.sign({ purpose: '2fa_challenge', jti: 'j' }, SECRET, {
          algorithm: 'HS512',
          issuer: 'davintrade-2fa',
          subject: 'U1',
        }),
    ],
    [
      'no jti',
      () =>
        jwt.sign({ purpose: '2fa_challenge' }, SECRET, {
          issuer: 'davintrade-2fa',
          subject: 'U1',
        }),
    ],
    [
      'no subject',
      () =>
        jwt.sign({ purpose: '2fa_challenge', jti: 'j' }, SECRET, {
          issuer: 'davintrade-2fa',
        }),
    ],
    [
      'an expired token',
      () =>
        jwt.sign({ purpose: '2fa_challenge', jti: 'j' }, SECRET, {
          issuer: 'davintrade-2fa',
          subject: 'U1',
          expiresIn: -5,
        }),
    ],
    [
      'unsigned (alg none)',
      () =>
        `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{"purpose":"2fa_challenge","jti":"j","sub":"U1","iss":"davintrade-2fa"}').toString('base64url')}.`,
    ],
    ['garbage', () => 'not-a-jwt'],
  ])('refuses %s', (_label, make) => {
    expect(() => verifyTwoFactorToken(make(), TWO_FACTOR_CHALLENGE)).toThrow();
  });

  it('fails closed when NEXTAUTH_SECRET is missing (sign and verify)', () => {
    const token = signChallenge({ userId: 'U1', email: 'a@b.test' });
    setEnv('NEXTAUTH_SECRET', undefined);

    expect(() => verifyTwoFactorToken(token, TWO_FACTOR_CHALLENGE)).toThrow();
    expect(() => signChallenge({ userId: 'U1', email: 'a@b.test' })).toThrow();
    expect(() =>
      signCompletion({ userId: 'U1', challengeJti: 'J1' })
    ).toThrow();
  });
});

describe('the Redis helpers', () => {
  it('consumeOnce is true the first time and false after, with the given lifetime', async () => {
    await expect(consumeOnce('k', 90)).resolves.toBe(true);
    await expect(consumeOnce('k', 90)).resolves.toBe(false);
    expect(mockRedisStore.get('k')?.ttl).toBe(90);
    expect(mockRedis.set).toHaveBeenCalledWith('k', '1', 'EX', 90, 'NX');
  });

  it('consumeOnce defaults to the 300 second used-marker lifetime', async () => {
    await consumeOnce('k');
    expect(mockRedisStore.get('k')?.ttl).toBe(300);
  });

  it('isConsumed reads the marker without setting it', async () => {
    await expect(isConsumed('k')).resolves.toBe(false);
    await consumeOnce('k');
    await expect(isConsumed('k')).resolves.toBe(true);
  });

  it('registerAttempt counts, and starts the 300 second window only on the first attempt', async () => {
    await expect(registerAttempt('J1')).resolves.toBe(1);
    await expect(registerAttempt('J1')).resolves.toBe(2);
    await expect(registerAttempt('J1')).resolves.toBe(3);

    expect(mockRedis.expire).toHaveBeenCalledTimes(1);
    expect(mockRedis.expire).toHaveBeenCalledWith('2fa:attempts:J1', 300);
  });

  it('reserveUserTwoFactorAttempt counts first and refuses only from the 11th (WS-8b)', async () => {
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      await expect(reserveUserTwoFactorAttempt('U1')).resolves.toBe(false);
    }
    await expect(reserveUserTwoFactorAttempt('U1')).resolves.toBe(true);
    await expect(reserveUserTwoFactorAttempt('U2')).resolves.toBe(false);

    expect(mockRedisStore.get('2fa:fail:U1')).toEqual({
      value: '11',
      ttl: 900,
    });
    // The window starts with the first attempt and is never pushed back by a later one.
    expect(
      mockRedis.expire.mock.calls.filter(([key]) => key === '2fa:fail:U1')
    ).toEqual([['2fa:fail:U1', 900]]);
  });

  it.each([
    ['a counter with no lifetime is given one', null, 900, 1],
    ['a running window is left alone', 100, 100, 0],
    ['a window in its last second is left alone', 0, 0, 0],
  ])(
    'reserveUserTwoFactorAttempt: %s',
    async (_name, ttlBefore, ttlAfter, expireCalls) => {
      mockRedisStore.set('2fa:fail:U1', { value: '3', ttl: ttlBefore });

      await reserveUserTwoFactorAttempt('U1');

      expect(mockRedisStore.get('2fa:fail:U1')).toEqual({
        value: '4',
        ttl: ttlAfter,
      });
      expect(mockRedis.expire).toHaveBeenCalledTimes(expireCalls);
    }
  );

  it('reserveUserTwoFactorAttemptWithVerdict counts on the same budget and says how long is left', async () => {
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      await expect(
        reserveUserTwoFactorAttemptWithVerdict('U1')
      ).resolves.toEqual({ blocked: false, retryAfterSeconds: 0 });
    }
    await expect(reserveUserTwoFactorAttemptWithVerdict('U1')).resolves.toEqual(
      { blocked: true, retryAfterSeconds: 900 }
    );
    // The boolean helper spends the same counter.
    await expect(reserveUserTwoFactorAttempt('U1')).resolves.toBe(true);
    expect(mockRedisStore.get('2fa:fail:U1')).toEqual({
      value: '12',
      ttl: 900,
    });
  });

  it.each([
    ['the seconds left of a running window', 100, 100],
    ['at least one second in the last second', 0, 1],
    ['a full window for a counter that lost its lifetime', null, 900],
  ])(
    'reserveUserTwoFactorAttemptWithVerdict: blocked, %s',
    async (_name, ttl, retryAfterSeconds) => {
      mockRedisStore.set('2fa:fail:U1', { value: '10', ttl });

      await expect(
        reserveUserTwoFactorAttemptWithVerdict('U1')
      ).resolves.toEqual({ blocked: true, retryAfterSeconds });
    }
  );

  it('clearUserTwoFactorFailures forgets that user only', async () => {
    mockRedisStore.set('2fa:fail:U1', { value: '9', ttl: 900 });
    mockRedisStore.set('2fa:fail:U2', { value: '9', ttl: 900 });

    await clearUserTwoFactorFailures('U1');

    expect([...mockRedisStore.keys()]).toEqual(['2fa:fail:U2']);
  });

  it.each([
    ['consumeOnce', () => consumeOnce('k')],
    ['isConsumed', () => isConsumed('k')],
    ['registerAttempt', () => registerAttempt('J1')],
    ['reserveUserTwoFactorAttempt', () => reserveUserTwoFactorAttempt('U1')],
    [
      'reserveUserTwoFactorAttemptWithVerdict',
      () => reserveUserTwoFactorAttemptWithVerdict('U1'),
    ],
    ['clearUserTwoFactorFailures', () => clearUserTwoFactorFailures('U1')],
  ])(
    '%s turns every Redis error into TwoFactorUnavailableError',
    async (_n, run) => {
      mockRedisDown = true;
      await expect(run()).rejects.toBeInstanceOf(TwoFactorUnavailableError);
    }
  );

  it('turns a missing or broken Redis client (no REDIS_URL) into TwoFactorUnavailableError', async () => {
    mockRedisClientError = new Error(
      'REDIS_URL environment variable is not set'
    );
    await expect(consumeOnce('k')).rejects.toBeInstanceOf(
      TwoFactorUnavailableError
    );
  });
});

// ─── POST /api/user/2fa/verify ────────────────────────────────────────────────

function verifyRequest(body: unknown): NextRequest {
  return { json: async () => body } as unknown as NextRequest;
}

async function post(
  code: string,
  token: string
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await POST(verifyRequest({ code, token }));
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}

const twoFactorUser = {
  id: 'user-1',
  email: 'alice@example.com',
  twoFactorEnabled: true,
  twoFactorSecret: 'encrypted-secret',
  twoFactorBackupCodes: JSON.stringify(['hash-0', 'hash-1']),
};

describe('POST /api/user/2fa/verify', () => {
  beforeEach(() => {
    mockUserFindUnique.mockReset();
    mockUserUpdate.mockReset();
    mockVerifyTOTP.mockReset();
    mockVerifyBackupCode.mockReset();
    mockUserFindUnique.mockResolvedValue(twoFactorUser);
    mockUserUpdate.mockResolvedValue({ id: 'user-1' });
    mockVerifyTOTP.mockReturnValue(true);
    mockVerifyBackupCode.mockResolvedValue(-1);
  });

  function challenge(): { token: string; jti: string } {
    const token = signChallenge({
      userId: 'user-1',
      email: twoFactorUser.email,
    });
    return { token, jti: decode(token).jti as string };
  }

  it('a challenge and the right TOTP code give a 2fa_verified completion for that challenge', async () => {
    const { token, jti } = challenge();

    const { status, body } = await post('123456', token);

    expect(status).toBe(200);
    expect(body).toMatchObject({
      success: true,
      verified: true,
      method: 'totp',
    });
    const completion = decode(body['completionToken'] as string);
    expect(completion['purpose']).toBe('2fa_verified');
    expect(completion.sub).toBe('user-1');
    expect(completion['chal']).toBe(jti);
    expect((completion.exp ?? 0) - (completion.iat ?? 0)).toBe(60);
    // The challenge is spent, and so is this TOTP code.
    expect(mockRedisStore.get(`2fa:used:${jti}`)?.ttl).toBe(300);
    expect(mockRedisStore.get('2fa:totp:user-1:123456')?.ttl).toBe(90);
  });

  it('the same challenge a second time is refused with 401 and mints nothing', async () => {
    const { token } = challenge();
    await post('123456', token);

    const { status, body } = await post('123456', token);

    expect(status).toBe(401);
    expect(body).not.toHaveProperty('completionToken');
  });

  it('a wrong code is a 400 with no completion, and the challenge stays usable', async () => {
    const { token } = challenge();
    mockVerifyTOTP.mockReturnValueOnce(false);

    const wrong = await post('000000', token);
    expect(wrong.status).toBe(400);
    expect(wrong.body).toEqual({ error: 'Invalid verification code' });
    expect(mockRedisStore.has('2fa:totp:user-1:000000')).toBe(false);

    const right = await post('123456', token);
    expect(right.status).toBe(200);
    expect(right.body).toHaveProperty('completionToken');
  });

  it('the 6th attempt is a 429 and burns the challenge, even if the code is then right', async () => {
    const { token, jti } = challenge();
    mockVerifyTOTP.mockReturnValue(false);

    for (let attempt = 1; attempt <= MAX_CODE_ATTEMPTS; attempt += 1) {
      const wrong = await post('000000', token);
      expect(wrong.status).toBe(400);
    }
    expect(mockRedisStore.get(`2fa:attempts:${jti}`)?.value).toBe('5');
    expect(mockRedisStore.get(`2fa:attempts:${jti}`)?.ttl).toBe(300);

    const sixth = await post('000000', token);
    expect(sixth.status).toBe(429);
    expect(sixth.body).toEqual({
      error: 'Too many attempts. Please log in again.',
      reason: 'CHALLENGE_EXPIRED',
    });
    expect(mockVerifyTOTP).toHaveBeenCalledTimes(5);
    expect(mockRedisStore.has(`2fa:used:${jti}`)).toBe(true);

    mockVerifyTOTP.mockReturnValue(true);
    const afterwards = await post('123456', token);
    expect(afterwards.status).toBe(401);
    expect(afterwards.body).not.toHaveProperty('completionToken');
  });

  it('the 5th attempt can still succeed', async () => {
    const { token } = challenge();
    mockVerifyTOTP.mockReturnValue(false);
    for (let attempt = 1; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
      await post('000000', token);
    }
    mockVerifyTOTP.mockReturnValue(true);

    const { status, body } = await post('123456', token);

    expect(status).toBe(200);
    expect(body).toHaveProperty('completionToken');
  });

  it('a completion presented as the challenge is a 401', async () => {
    const completion = signCompletion({
      userId: 'user-1',
      challengeJti: 'some-challenge',
    });

    const { status, body } = await post('123456', completion);

    expect(status).toBe(401);
    expect(body).not.toHaveProperty('completionToken');
    expect(mockUserFindUnique).not.toHaveBeenCalled();
  });

  it('a token with the old purpose 2fa_verification is a 401', async () => {
    const old = jwt.sign(
      {
        userId: 'user-1',
        email: twoFactorUser.email,
        purpose: '2fa_verification',
      },
      SECRET,
      { expiresIn: '5m' }
    );

    const { status, body } = await post('123456', old);

    expect(status).toBe(401);
    expect(body).toEqual({
      error: 'Invalid or expired verification token. Please log in again.',
    });
  });

  it('any other JWT signed with the secret (a session token, say) is a 401', async () => {
    const other = jwt.sign({ userId: 'user-1', email: 'a@b.test' }, SECRET);

    const { status } = await post('123456', other);

    expect(status).toBe(401);
  });

  it('the same TOTP code twice, on two challenges, is accepted once (400 the second time)', async () => {
    const first = challenge();
    const second = challenge();

    const a = await post('123456', first.token);
    const b = await post('123456', second.token);

    expect(a.status).toBe(200);
    expect(b.status).toBe(400);
    expect(b.body).toEqual({ error: 'Invalid verification code' });
    expect(b.body).not.toHaveProperty('completionToken');
  });

  it('a backup code gives a completion too, and is marked used', async () => {
    const { token, jti } = challenge();
    mockVerifyBackupCode.mockResolvedValue(0);

    const { status, body } = await post('ABCD-1234', token);

    expect(status).toBe(200);
    expect(body).toMatchObject({
      success: true,
      verified: true,
      method: 'backup_code',
      remainingBackupCodes: 1,
    });
    expect(decode(body['completionToken'] as string)['chal']).toBe(jti);
    expect(mockUserUpdate).toHaveBeenCalledTimes(1);
    expect(mockRedisStore.has(`2fa:used:${jti}`)).toBe(true);
  });

  it('a wrong backup code is a 400 with no completion', async () => {
    const { token } = challenge();

    const { status, body } = await post('ABCD1234', token);

    expect(status).toBe(400);
    expect(body).toEqual({ error: 'Invalid backup code' });
  });

  it('a concurrent request that spends the challenge first wins; this one gets a 401 and no completion', async () => {
    const { token, jti } = challenge();
    mockVerifyTOTP.mockImplementationOnce(() => {
      mockRedisStore.set(`2fa:used:${jti}`, { value: '1', ttl: 300 });
      return true;
    });

    const { status, body } = await post('123456', token);

    expect(status).toBe(401);
    expect(body).not.toHaveProperty('completionToken');
  });

  it('Redis down: 503, no completion, and the user is never asked for the code', async () => {
    const { token } = challenge();
    mockRedisDown = true;

    const { status, body } = await post('123456', token);

    expect(status).toBe(503);
    expect(body).toEqual({
      error: 'Verification is temporarily unavailable. Please try again.',
    });
    expect(mockVerifyTOTP).not.toHaveBeenCalled();
  });

  it('Redis failing at the used-marker after a right code: 503 and no completion', async () => {
    const { token } = challenge();
    // The TOTP replay marker goes through; the challenge's own marker is the one that fails.
    mockRedisFailPrefix = '2fa:used:';
    // isConsumed also reads a 2fa:used: key, so let the first read through by failing later:
    mockRedis.exists.mockImplementationOnce(async () => 0);

    const { status, body } = await post('123456', token);

    expect(status).toBe(503);
    expect(body).not.toHaveProperty('completionToken');
  });

  it('a missing NEXTAUTH_SECRET is a 401 (nothing can be minted or checked)', async () => {
    const { token } = challenge();
    setEnv('NEXTAUTH_SECRET', undefined);

    const { status } = await post('123456', token);

    expect(status).toBe(401);
  });

  it('still answers 404 for a user that no longer exists and 400 when 2FA is off', async () => {
    const { token } = challenge();
    mockUserFindUnique.mockResolvedValueOnce(null);
    expect((await post('123456', token)).status).toBe(404);

    const again = challenge();
    mockUserFindUnique.mockResolvedValueOnce({
      ...twoFactorUser,
      twoFactorEnabled: false,
    });
    expect((await post('123456', again.token)).status).toBe(400);
  });

  // ── WS-8b: the budget of wrong codes of one USER, across challenges ─────────

  const FAILURES = '2fa:fail:user-1';
  const TOO_MANY = { error: 'Too many attempts. Please log in again.' };

  /** `count` wrong TOTP codes against one challenge; every one must be a plain 400. */
  async function wrongCodes(token: string, count: number): Promise<void> {
    mockVerifyTOTP.mockReturnValue(false);
    for (let attempt = 1; attempt <= count; attempt += 1) {
      expect((await post('000000', token)).status).toBe(400);
    }
    mockVerifyTOTP.mockReturnValue(true);
  }

  it('10 wrong codes across 3 challenges, then the 11th on a new one is a 429 that burns it', async () => {
    await wrongCodes(challenge().token, 4);
    await wrongCodes(challenge().token, 4);
    await wrongCodes(challenge().token, 2);
    mockVerifyTOTP.mockClear();

    // The right code, on a challenge that has had no attempt of its own.
    const fourth = challenge();
    const eleventh = await post('123456', fourth.token);

    expect(eleventh.status).toBe(429);
    expect(eleventh.body).toEqual({
      ...TOO_MANY,
      reason: 'USER_COOLDOWN',
      retryAfterSeconds: 900,
    });
    expect(mockVerifyTOTP).not.toHaveBeenCalled();
    expect(mockRedisStore.has(`2fa:used:${fourth.jti}`)).toBe(true);
    expect(mockRedisStore.get(FAILURES)).toEqual({ value: '11', ttl: 900 });
    // The burned challenge stays dead even if the budget comes back.
    mockRedisStore.delete(FAILURES);
    expect((await post('123456', fourth.token)).status).toBe(401);
  });

  it('the cooldown answer carries the seconds left, in the body and in Retry-After', async () => {
    mockRedisStore.set(FAILURES, { value: '10', ttl: 321 });

    const response = await POST(
      verifyRequest({ code: '123456', token: challenge().token })
    );

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('321');
    await expect(response.json()).resolves.toEqual({
      ...TOO_MANY,
      reason: 'USER_COOLDOWN',
      retryAfterSeconds: 321,
    });
  });

  it('a worn-out challenge sends no Retry-After: a new sign-in works at once', async () => {
    const worn = challenge();
    mockRedisStore.set(`2fa:attempts:${worn.jti}`, { value: '5', ttl: 300 });

    const response = await POST(
      verifyRequest({ code: '123456', token: worn.token })
    );

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBeNull();
    await expect(response.json()).resolves.toEqual({
      ...TOO_MANY,
      reason: 'CHALLENGE_EXPIRED',
    });
  });

  it('wrong backup codes and wrong TOTP codes share the budget', async () => {
    const first = challenge();
    await wrongCodes(first.token, 4);

    const second = challenge();
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      expect((await post('ABCD1234', second.token)).status).toBe(400);
    }

    const third = challenge();
    expect((await post('ABCD1234', third.token)).status).toBe(400);
    await wrongCodes(third.token, 1);
    mockVerifyBackupCode.mockClear();
    mockVerifyBackupCode.mockResolvedValue(0);

    const eleventh = await post('ABCD1234', challenge().token);

    expect(eleventh.status).toBe(429);
    expect(mockVerifyBackupCode).not.toHaveBeenCalled();
    expect(mockUserUpdate).not.toHaveBeenCalled();
  });

  it('a right TOTP code on attempt 10 succeeds and forgets the failures', async () => {
    await wrongCodes(challenge().token, 5);
    await wrongCodes(challenge().token, 4);
    expect(mockRedisStore.get(FAILURES)?.value).toBe('9');

    const tenth = await post('123456', challenge().token);

    expect(tenth.status).toBe(200);
    expect(mockRedisStore.has(FAILURES)).toBe(false);
    await wrongCodes(challenge().token, 1);
    expect(mockRedisStore.get(FAILURES)?.value).toBe('1');
  });

  it('a right backup code on attempt 10 succeeds and forgets the failures', async () => {
    await wrongCodes(challenge().token, 5);
    await wrongCodes(challenge().token, 4);
    expect(mockRedisStore.get(FAILURES)?.value).toBe('9');
    mockVerifyBackupCode.mockResolvedValue(0);

    const tenth = await post('ABCD1234', challenge().token);

    expect(tenth.status).toBe(200);
    expect(tenth.body).toMatchObject({ method: 'backup_code' });
    expect(mockRedisStore.has(FAILURES)).toBe(false);
  });

  it('a code already used (TOTP replay) is refused, counted and clears nothing', async () => {
    expect((await post('123456', challenge().token)).status).toBe(200);

    expect((await post('123456', challenge().token)).status).toBe(400);

    expect(mockRedisStore.get(FAILURES)).toEqual({ value: '1', ttl: 900 });
  });

  it('a right code that loses the race for its challenge clears nothing', async () => {
    mockRedisStore.set(FAILURES, { value: '3', ttl: 500 });
    const { token, jti } = challenge();
    mockVerifyTOTP.mockImplementationOnce(() => {
      mockRedisStore.set(`2fa:used:${jti}`, { value: '1', ttl: 300 });
      return true;
    });

    expect((await post('123456', token)).status).toBe(401);
    expect(mockRedisStore.get(FAILURES)).toEqual({ value: '4', ttl: 500 });
  });

  it('a right backup code that loses the race for its challenge clears nothing', async () => {
    mockRedisStore.set(FAILURES, { value: '3', ttl: 500 });
    const { token, jti } = challenge();
    mockVerifyBackupCode.mockImplementationOnce(async () => {
      mockRedisStore.set(`2fa:used:${jti}`, { value: '1', ttl: 300 });
      return 0;
    });

    expect((await post('ABCD1234', token)).status).toBe(401);
    expect(mockRedisStore.get(FAILURES)).toEqual({ value: '4', ttl: 500 });
  });

  it('a request with no usable challenge neither counts against the user nor clears', async () => {
    mockRedisStore.set(FAILURES, { value: '3', ttl: 500 });
    const spent = challenge();
    mockRedisStore.set(`2fa:used:${spent.jti}`, { value: '1', ttl: 300 });
    const worn = challenge();
    mockRedisStore.set(`2fa:attempts:${worn.jti}`, { value: '5', ttl: 300 });

    expect((await post('123456', 'not-a-jwt')).status).toBe(401);
    expect((await post('123456', spent.token)).status).toBe(401);
    expect((await post('123456', worn.token)).status).toBe(429);
    expect((await post('123', challenge().token)).status).toBe(400);

    expect(mockRedisStore.get(FAILURES)).toEqual({ value: '3', ttl: 500 });
  });

  it('creates no counter for a user that does not exist or has 2FA off', async () => {
    mockUserFindUnique.mockResolvedValueOnce(null);
    expect((await post('123456', challenge().token)).status).toBe(404);
    mockUserFindUnique.mockResolvedValueOnce({
      ...twoFactorUser,
      twoFactorEnabled: false,
    });
    expect((await post('123456', challenge().token)).status).toBe(400);
    mockUserFindUnique.mockResolvedValueOnce({
      ...twoFactorUser,
      twoFactorSecret: null,
    });
    expect((await post('123456', challenge().token)).status).toBe(400);

    expect(mockRedisStore.has(FAILURES)).toBe(false);
  });

  it('Redis failing on the budget: 503, the code is never checked and nothing is minted', async () => {
    mockRedisFailPrefix = '2fa:fail:';

    const { status, body } = await post('123456', challenge().token);

    expect(status).toBe(503);
    expect(body).not.toHaveProperty('completionToken');
    expect(mockVerifyTOTP).not.toHaveBeenCalled();
  });

  it('Redis failing while the failures are forgotten: 503 and no completion', async () => {
    mockRedis.del.mockRejectedValueOnce(new Error('redis down'));

    const { status, body } = await post('123456', challenge().token);

    expect(status).toBe(503);
    expect(body).not.toHaveProperty('completionToken');
  });

  it('a right password gives no budget back: authorize() leaves the counter alone', async () => {
    mockRedisStore.set(FAILURES, { value: '10', ttl: 900 });
    mockUserFindUnique.mockResolvedValue({
      ...twoFactorUser,
      password: await bcrypt.hash('correct-password', 4),
      isActive: true,
      emailVerified: new Date('2026-01-01'),
    });
    const provider = authOptions.providers.find(
      (p) => p.id === 'credentials'
    ) as unknown as {
      options: {
        authorize: (c: { email: string; password: string }) => Promise<unknown>;
      };
    };

    const signIn = await provider.options
      .authorize({
        email: twoFactorUser.email,
        password: 'correct-password',
      })
      .catch((error: unknown) => (error as Error).message);

    expect(signIn).toMatch(/^TWO_FACTOR_REQUIRED:/);
    expect(mockRedisStore.get(FAILURES)).toEqual({ value: '10', ttl: 900 });
    // The fresh challenge that sign-in gave is refused all the same.
    const fresh = String(signIn).replace('TWO_FACTOR_REQUIRED:', '');
    expect((await post('123456', fresh)).status).toBe(429);
  });
});
