import { createHash } from 'crypto';

import { ServiceUnavailableException } from '@nestjs/common';
import hkdf from '@panva/hkdf';
import bcrypt from 'bcryptjs';
import { jwtDecrypt } from 'jose';
import jwt from 'jsonwebtoken';

import { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';

// Session 4B-20: register() now sends the verification email (Deviation 2 —
// closes a gap left open since Session 3-2). Mocked the same way
// auth.service.email-flows.spec.ts already mocks this module, so register()'s
// tests don't make a real network call.
jest.mock('../email/email.util', () => ({
  sendPasswordResetEmail: jest.fn().mockResolvedValue({ success: true }),
  sendVerificationEmail: jest.fn().mockResolvedValue({ success: true }),
  sendWelcomeEmail: jest.fn().mockResolvedValue({ success: true }),
}));

import { sendVerificationEmail } from '../email/email.util';

import { AuthService, describeDevice } from './auth.service';
import {
  AccountDeactivatedError,
  AccountExistsError,
  DisposableEmailError,
  EmailNotVerifiedError,
  ExpiredTokenError,
  InvalidCredentialsError,
  InvalidTokenError,
  TooManyAttemptsError,
  TwoFactorRequiredError,
} from './errors';
import { JwtAuthGuard } from './jwt-auth.guard';
import { encodeNextAuthToken } from './next-auth-jwt-encode.util';
import { RefreshTokenService } from './refresh-token.service';
import {
  MAX_ACTIVE_DEVICES,
  clearUserActiveCache,
  enforceDeviceCap,
  getDeviceSessionState,
} from './user-active.util';

const TEST_SECRET = 'test-nextauth-secret-value-not-real';

async function decryptAccessToken(
  token: string
): Promise<Record<string, unknown>> {
  const key = await hkdf(
    'sha256',
    TEST_SECRET,
    '',
    'NextAuth.js Generated Encryption Key',
    32
  );
  const { payload } = await jwtDecrypt(token, key);
  return payload as Record<string, unknown>;
}

function makeUser(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'user-1',
    email: 'alice@example.com',
    name: 'Alice',
    image: null,
    password: null,
    tier: 'PRO',
    role: 'USER',
    isActive: true,
    isAffiliate: false,
    sessionVersion: 0,
    emailVerified: new Date('2026-01-01'),
    twoFactorEnabled: false,
    verificationToken: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

/**
 * An in-memory stand-in for the Redis the 2FA markers (SET ... EX ... NX) and the sign-in failure
 * counters (INCR, TTL, EXPIRE, DECR, DEL; CODE-01B) live in.
 */
function makeRedis() {
  const store = new Map<string, { value: string; ttl: number | null }>();
  const state = { down: false };
  const guard = (): void => {
    if (state.down) throw new Error('redis down');
  };
  const client = {
    set: jest.fn(async (key: string, value: string, ...args: unknown[]) => {
      guard();
      if (args.includes('NX') && store.has(key)) return null;
      store.set(key, {
        value,
        ttl: args[0] === 'EX' ? (args[1] as number) : null,
      });
      return 'OK';
    }),
    incr: jest.fn(async (key: string) => {
      guard();
      const entry = store.get(key);
      const next = Number(entry?.value ?? '0') + 1;
      store.set(key, { value: String(next), ttl: entry?.ttl ?? null });
      return next;
    }),
    decr: jest.fn(async (key: string) => {
      guard();
      const entry = store.get(key);
      const next = Number(entry?.value ?? '0') - 1;
      store.set(key, { value: String(next), ttl: entry?.ttl ?? null });
      return next;
    }),
    ttl: jest.fn(async (key: string) => {
      guard();
      const entry = store.get(key);
      if (!entry) return -2;
      return entry.ttl ?? -1;
    }),
    expire: jest.fn(async (key: string, ttl: number) => {
      guard();
      const entry = store.get(key);
      if (entry) entry.ttl = ttl;
      return entry ? 1 : 0;
    }),
    del: jest.fn(async (...keys: string[]) => {
      guard();
      let removed = 0;
      for (const key of keys) {
        if (store.delete(key)) removed += 1;
      }
      return removed;
    }),
  };
  return {
    service: { getClient: () => client } as unknown as RedisService,
    client,
    store,
    state,
  };
}

// sha256('alice@example.com'), spelled out: the e-mail part of every account key the monolith's
// credentials provider writes too (the contract is asserted in auth-throttle.util.spec.ts)
const ALICE_HASH =
  'ff8d9819fc0e12bf0d24892e45987e249a28dce836a85cad60e28eaaa8c6d976';
const ALICE_LOGIN_KEY = `authfail:login:acct:${ALICE_HASH}`;

/**
 * A 2FA token as the verify step mints it, spelled out with the contract's literals (not the util
 * under test): purpose, issuer, subject and a jti.
 */
function twoFactorToken(
  purpose: string,
  overrides: {
    payload?: Record<string, unknown>;
    options?: jwt.SignOptions;
  } = {}
): string {
  return jwt.sign(
    { purpose, email: 'alice@example.com', jti: 'jti-1', ...overrides.payload },
    TEST_SECRET,
    {
      algorithm: 'HS256',
      issuer: 'davintrade-2fa',
      subject: 'user-1',
      expiresIn: 60,
      ...overrides.options,
    }
  );
}

describe('AuthService', () => {
  const originalSecret = process.env['NEXTAUTH_SECRET'];
  const originalNodeEnv = process.env['NODE_ENV'];

  let prisma: {
    user: { findUnique: jest.Mock; create: jest.Mock; upsert: jest.Mock };
    // CODE-02C: the device sessions behind the access tokens.
    userSession: {
      create: jest.Mock;
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      updateMany: jest.Mock;
    };
    // WS-22: the two-device limit runs in one transaction under a lock on the account row.
    refreshToken: { deleteMany: jest.Mock };
    $queryRaw: jest.Mock;
    $transaction: jest.Mock;
  };
  let refreshTokens: {
    issue: jest.Mock;
    validate: jest.Mock;
    rotate: jest.Mock;
    revokeByRawToken: jest.Mock;
  };
  let redis: ReturnType<typeof makeRedis>;
  let service: AuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env['NEXTAUTH_SECRET'] = TEST_SECRET;
    process.env['NODE_ENV'] = originalNodeEnv;
    prisma = {
      user: { findUnique: jest.fn(), create: jest.fn(), upsert: jest.fn() },
      userSession: {
        create: jest.fn().mockResolvedValue({ id: 'sess-1' }),
        // A refresh token bound to no device (the default), as one issued before CODE-02C.
        findUnique: jest.fn().mockResolvedValue(null),
        // The signing-in row is active and nothing is over the two-device limit.
        findFirst: jest.fn().mockResolvedValue({ id: 'sess-1' }),
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      refreshToken: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      $queryRaw: jest.fn().mockResolvedValue([]),
      $transaction: jest.fn(async (run: (tx: unknown) => unknown) =>
        run(prisma)
      ),
    };
    refreshTokens = {
      issue: jest.fn().mockResolvedValue({
        rawToken: 'raw-refresh-token',
        expiresAt: new Date(Date.now() + 1000),
      }),
      validate: jest.fn(),
      rotate: jest.fn(),
      revokeByRawToken: jest.fn(),
    };
    redis = makeRedis();
    service = new AuthService(
      prisma as unknown as PrismaService,
      refreshTokens as unknown as RefreshTokenService,
      redis.service
    );
  });

  afterAll(() => {
    process.env['NEXTAUTH_SECRET'] = originalSecret;
    process.env['NODE_ENV'] = originalNodeEnv;
  });

  describe('register', () => {
    it('rejects a temporary-mail address before looking anything up or writing (DISPOSABLE_EMAIL, 400)', async () => {
      const attempt = service.register('abuser@Mailinator.com', 'Sup3r$ecret');
      await expect(attempt).rejects.toThrow(DisposableEmailError);
      await expect(attempt).rejects.toMatchObject({
        code: 'DISPOSABLE_EMAIL',
        statusCode: 400,
      });
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
      expect(prisma.user.create).not.toHaveBeenCalled();
      expect(sendVerificationEmail).not.toHaveBeenCalled();
    });

    it('rejects a duplicate email (AccountExistsError, matches app/api/auth/register behavior)', async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser());
      await expect(
        service.register('alice@example.com', 'Sup3r$ecret')
      ).rejects.toThrow(AccountExistsError);
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('creates a FREE/USER/unaffiliated user with a hashed password', async () => {
      process.env['NODE_ENV'] = 'production';
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockImplementation(({ data }) =>
        Promise.resolve({ id: 'new-user', ...data })
      );

      const result = await service.register(
        'bob@example.com',
        'Sup3r$ecret',
        'Bob'
      );

      const createArgs = prisma.user.create.mock.calls[0][0];
      expect(createArgs.data.tier).toBe('FREE');
      expect(createArgs.data.role).toBe('USER');
      expect(createArgs.data.isAffiliate).toBe(false);
      expect(createArgs.data.email).toBe('bob@example.com');
      expect(createArgs.data.password).not.toBe('Sup3r$ecret');
      expect(
        await bcrypt.compare('Sup3r$ecret', createArgs.data.password)
      ).toBe(true);
      // CODE-13: new passwords are hashed at bcrypt cost 12.
      expect(bcrypt.getRounds(createArgs.data.password)).toBe(12);
      expect(createArgs.data.emailVerified).toBeNull();
      expect(createArgs.data.verificationToken).toEqual(expect.any(String));
      expect(result).toEqual({
        userId: 'new-user',
        message: expect.stringContaining('check your email'),
        autoVerified: false,
      });
      expect(sendVerificationEmail).toHaveBeenCalledWith(
        'bob@example.com',
        'Bob',
        createArgs.data.verificationToken
      );
    });

    it('auto-verifies in development (matches app/api/auth/register behavior)', async () => {
      process.env['NODE_ENV'] = 'development';
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockImplementation(({ data }) =>
        Promise.resolve({ id: 'new-user', ...data })
      );

      const result = await service.register('carol@example.com', 'Sup3r$ecret');

      const createArgs = prisma.user.create.mock.calls[0][0];
      expect(createArgs.data.emailVerified).toEqual(expect.any(Date));
      expect(createArgs.data.verificationToken).toBeNull();
      expect(result.autoVerified).toBe(true);
      expect(sendVerificationEmail).not.toHaveBeenCalled();
    });

    it('logs but does not fail registration when the verification email fails to send (Deviation 2, matches SOURCE non-fatal handling)', async () => {
      process.env['NODE_ENV'] = 'production';
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockImplementation(({ data }) =>
        Promise.resolve({ id: 'new-user', ...data })
      );
      (sendVerificationEmail as jest.Mock).mockResolvedValueOnce({
        success: false,
        error: 'Resend API down',
      });
      const consoleErrorSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);

      const result = await service.register('dave@example.com', 'Sup3r$ecret');

      expect(result.userId).toBe('new-user');
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        '[AuthService.register] Failed to send verification email:',
        'Resend API down'
      );
      consoleErrorSpy.mockRestore();
    });
  });

  describe('login', () => {
    it('rejects an unknown email (InvalidCredentialsError, not a user-enumeration hint)', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(
        service.login('nobody@example.com', 'whatever')
      ).rejects.toThrow(InvalidCredentialsError);
    });

    it('rejects an OAuth-only user with no password', async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser({ password: null }));
      await expect(
        service.login('alice@example.com', 'whatever')
      ).rejects.toThrow(InvalidCredentialsError);
    });

    it('rejects a wrong password', async () => {
      const hashed = await bcrypt.hash('correct-password', 10);
      prisma.user.findUnique.mockResolvedValue(makeUser({ password: hashed }));
      await expect(
        service.login('alice@example.com', 'wrong-password')
      ).rejects.toThrow(InvalidCredentialsError);
    });

    it('rejects an unverified email', async () => {
      const hashed = await bcrypt.hash('correct-password', 10);
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ password: hashed, emailVerified: null })
      );
      await expect(
        service.login('alice@example.com', 'correct-password')
      ).rejects.toThrow(EmailNotVerifiedError);
    });

    it('rejects a deactivated account with ACCOUNT_DEACTIVATED once the password is right (F21)', async () => {
      const hashed = await bcrypt.hash('correct-password', 10);
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ password: hashed, isActive: false })
      );

      await expect(
        service.login('alice@example.com', 'correct-password')
      ).rejects.toMatchObject({
        code: 'ACCOUNT_DEACTIVATED',
        statusCode: 403,
      });
      expect(refreshTokens.issue).not.toHaveBeenCalled();
    });

    it('does not reveal a deactivated account to a wrong password', async () => {
      const hashed = await bcrypt.hash('correct-password', 10);
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ password: hashed, isActive: false })
      );

      await expect(
        service.login('alice@example.com', 'wrong-password')
      ).rejects.toThrow(InvalidCredentialsError);
    });

    it('does not start the 2FA challenge for a deactivated account', async () => {
      const hashed = await bcrypt.hash('correct-password', 10);
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ password: hashed, isActive: false, twoFactorEnabled: true })
      );

      await expect(
        service.login('alice@example.com', 'correct-password')
      ).rejects.toThrow(AccountDeactivatedError);
    });

    it('refuses to complete a 2FA login if the account was locked in between', async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ twoFactorEnabled: true, isActive: false })
      );

      await expect(
        service.login('__2fa_verified__', twoFactorToken('2fa_verified'))
      ).rejects.toThrow(AccountDeactivatedError);
      expect(refreshTokens.issue).not.toHaveBeenCalled();
    });

    it('throws TwoFactorRequiredError with a usable temp token when 2FA is enabled', async () => {
      const hashed = await bcrypt.hash('correct-password', 10);
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ password: hashed, twoFactorEnabled: true })
      );

      await expect(
        service.login('alice@example.com', 'correct-password')
      ).rejects.toMatchObject({
        code: 'TWO_FACTOR_REQUIRED',
      });

      try {
        await service.login('alice@example.com', 'correct-password');
      } catch (error) {
        const twoFactorError = error as InstanceType<
          typeof TwoFactorRequiredError
        >;
        const decoded = jwt.verify(twoFactorError.twoFactorToken, TEST_SECRET, {
          algorithms: ['HS256'],
          issuer: 'davintrade-2fa',
        }) as jwt.JwtPayload;
        expect(decoded.sub).toBe('user-1');
        expect(decoded['email']).toBe('alice@example.com');
        expect(decoded['purpose']).toBe('2fa_challenge');
        expect(typeof decoded.jti).toBe('string');
        expect((decoded.exp ?? 0) - (decoded.iat ?? 0)).toBe(300);
      }
      expect(refreshTokens.issue).not.toHaveBeenCalled();
    });

    it('the challenge the password step hands out is not a login (the sentinel refuses it)', async () => {
      const hashed = await bcrypt.hash('correct-password', 10);
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ password: hashed, twoFactorEnabled: true })
      );

      const challenge = await service
        .login('alice@example.com', 'correct-password')
        .then(
          () => {
            throw new Error('the password step did not ask for a code');
          },
          (error: InstanceType<typeof TwoFactorRequiredError>) =>
            error.twoFactorToken
        );

      await expect(
        service.login('__2fa_verified__', challenge)
      ).rejects.toThrow(InvalidCredentialsError);
      expect(refreshTokens.issue).not.toHaveBeenCalled();
      expect(redis.client.set).not.toHaveBeenCalled();
    });

    it('issues a NextAuth-compatible access token and a refresh token on success', async () => {
      const hashed = await bcrypt.hash('correct-password', 10);
      prisma.user.findUnique.mockResolvedValue(makeUser({ password: hashed }));

      const result = await service.login(
        'alice@example.com',
        'correct-password',
        {
          userAgent: 'jest',
          ipAddress: '127.0.0.1',
        }
      );

      expect(result.refreshToken).toBe('raw-refresh-token');
      // The third argument is the sign-in time the refresh token carries across rotations.
      expect(refreshTokens.issue).toHaveBeenCalledWith(
        'user-1',
        {
          userAgent: 'jest',
          ipAddress: '127.0.0.1',
        },
        expect.any(Date)
      );
      expect(result.user).toEqual({
        id: 'user-1',
        email: 'alice@example.com',
        tier: 'PRO',
        role: 'USER',
        isAffiliate: false,
      });

      const claims = await decryptAccessToken(result.accessToken);
      expect(claims).toMatchObject({
        id: 'user-1',
        email: 'alice@example.com',
        tier: 'PRO',
        role: 'USER',
        isAffiliate: false,
      });
    });

    // CODE-02A (WS-4): the token says which version of the account it was minted for, and when the
    // person signed in; the refresh token keeps that time so a rotation cannot make it younger.
    it('stamps the database sessionVersion and the sign-in time on the access token, and the same time on the refresh token', async () => {
      const hashed = await bcrypt.hash('correct-password', 10);
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ password: hashed, sessionVersion: 5 })
      );
      const before = Math.floor(Date.now() / 1000);

      const result = await service.login(
        'alice@example.com',
        'correct-password'
      );

      const claims = await decryptAccessToken(result.accessToken);
      expect(claims['sessionVersion']).toBe(5);
      expect(claims['authTime']).toBeGreaterThanOrEqual(before);
      expect(claims['authTime']).toBeLessThanOrEqual(
        Math.floor(Date.now() / 1000)
      );
      const startedAt = refreshTokens.issue.mock.calls[0][2] as Date;
      expect(Math.floor(startedAt.getTime() / 1000)).toBe(claims['authTime']);
    });

    it('mints an access token that lasts 7 days (D-5)', async () => {
      const hashed = await bcrypt.hash('correct-password', 10);
      prisma.user.findUnique.mockResolvedValue(makeUser({ password: hashed }));

      const result = await service.login(
        'alice@example.com',
        'correct-password'
      );

      const claims = await decryptAccessToken(result.accessToken);
      expect((claims['exp'] as number) - (claims['iat'] as number)).toBe(
        7 * 24 * 60 * 60
      );
    });

    it('completes login via the __2fa_verified__ sentinel with a valid completion token', async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ twoFactorEnabled: true })
      );

      const result = await service.login(
        '__2fa_verified__',
        twoFactorToken('2fa_verified', { payload: { chal: 'chal-1' } })
      );

      expect(result.user.id).toBe('user-1');
      expect(refreshTokens.issue).toHaveBeenCalledTimes(1);
      expect(redis.client.set).toHaveBeenCalledWith(
        '2fa:used:jti-1',
        '1',
        'EX',
        120,
        'NX'
      );
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        select: expect.objectContaining({
          twoFactorEnabled: true,
          isActive: true,
          emailVerified: true,
        }),
      });
    });

    it('does not select the password hash to complete a login', async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ twoFactorEnabled: true })
      );

      await service.login('__2fa_verified__', twoFactorToken('2fa_verified'));

      const args = prisma.user.findUnique.mock.calls[0][0] as {
        select: Record<string, boolean>;
      };
      expect(args.select).not.toHaveProperty('password');
    });

    it('rejects the __2fa_verified__ sentinel with an invalid temp token', async () => {
      await expect(
        service.login('__2fa_verified__', 'not-a-real-jwt')
      ).rejects.toThrow(InvalidCredentialsError);
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    it('rejects a temp token whose purpose does not match', async () => {
      const wrongPurposeToken = jwt.sign(
        { userId: 'user-1', purpose: 'not_2fa' },
        TEST_SECRET,
        { expiresIn: '5m' }
      );
      await expect(
        service.login('__2fa_verified__', wrongPurposeToken)
      ).rejects.toThrow(InvalidCredentialsError);
    });

    it('rejects a 2fa_verification token of an earlier version, whatever else it carries', async () => {
      const oldToken = jwt.sign(
        {
          userId: 'user-1',
          email: 'alice@example.com',
          purpose: '2fa_verification',
        },
        TEST_SECRET,
        { expiresIn: '5m' }
      );
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ twoFactorEnabled: true })
      );

      await expect(service.login('__2fa_verified__', oldToken)).rejects.toThrow(
        InvalidCredentialsError
      );
      expect(refreshTokens.issue).not.toHaveBeenCalled();
    });

    it.each([
      [
        'another issuer',
        () => twoFactorToken('2fa_verified', { options: { issuer: 'other' } }),
      ],
      [
        'an expired completion',
        () => twoFactorToken('2fa_verified', { options: { expiresIn: -10 } }),
      ],
      [
        'another algorithm',
        () =>
          twoFactorToken('2fa_verified', { options: { algorithm: 'HS512' } }),
      ],
      [
        'no jti',
        () =>
          jwt.sign({ purpose: '2fa_verified' }, TEST_SECRET, {
            issuer: 'davintrade-2fa',
            subject: 'user-1',
            expiresIn: 60,
          }),
      ],
    ])('rejects %s', async (_label, make) => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ twoFactorEnabled: true })
      );

      await expect(service.login('__2fa_verified__', make())).rejects.toThrow(
        InvalidCredentialsError
      );
      expect(refreshTokens.issue).not.toHaveBeenCalled();
    });

    it('spends a completion: the same one a second time is refused', async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ twoFactorEnabled: true })
      );
      const completion = twoFactorToken('2fa_verified');

      await service.login('__2fa_verified__', completion);
      await expect(
        service.login('__2fa_verified__', completion)
      ).rejects.toThrow(InvalidCredentialsError);

      expect(refreshTokens.issue).toHaveBeenCalledTimes(1);
    });

    it('refuses a completion for an account without 2FA, an unverified e-mail or a missing user', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(
        makeUser({ twoFactorEnabled: false })
      );
      await expect(
        service.login(
          '__2fa_verified__',
          twoFactorToken('2fa_verified', { payload: { jti: 'a' } })
        )
      ).rejects.toThrow(InvalidCredentialsError);

      prisma.user.findUnique.mockResolvedValueOnce(
        makeUser({ twoFactorEnabled: true, emailVerified: null })
      );
      await expect(
        service.login(
          '__2fa_verified__',
          twoFactorToken('2fa_verified', { payload: { jti: 'b' } })
        )
      ).rejects.toThrow(EmailNotVerifiedError);

      prisma.user.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.login(
          '__2fa_verified__',
          twoFactorToken('2fa_verified', { payload: { jti: 'c' } })
        )
      ).rejects.toThrow(InvalidCredentialsError);

      expect(refreshTokens.issue).not.toHaveBeenCalled();
    });

    it('fails closed with 503 when Redis is down, and issues no session', async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ twoFactorEnabled: true })
      );
      redis.state.down = true;

      await expect(
        service.login('__2fa_verified__', twoFactorToken('2fa_verified'))
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(refreshTokens.issue).not.toHaveBeenCalled();
    });

    it('never grants fixed-credential bypass for admin@tradingalerts.com or admin-test@trading-alerts.test even in development/test', async () => {
      process.env['NODE_ENV'] = 'development';
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.login('admin@tradingalerts.com', 'ChangeMe123!')
      ).rejects.toThrow(InvalidCredentialsError);
      await expect(
        service.login('admin-test@trading-alerts.test', 'AdminPassword123!')
      ).rejects.toThrow(InvalidCredentialsError);

      expect(prisma.user.upsert).not.toHaveBeenCalled();
      expect(prisma.user.findUnique).toHaveBeenCalledTimes(2);
    });

    it('disables FIXED_TEST_ACCOUNTS when NODE_ENV is production or unset', async () => {
      process.env['NODE_ENV'] = 'production';
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.login('free-test@trading-alerts.test', 'TestPassword123!')
      ).rejects.toThrow(InvalidCredentialsError);
      expect(prisma.user.upsert).not.toHaveBeenCalled();

      delete process.env['NODE_ENV'];
      await expect(
        service.login('pro-test@trading-alerts.test', 'TestPassword123!')
      ).rejects.toThrow(InvalidCredentialsError);
      expect(prisma.user.upsert).not.toHaveBeenCalled();
    });

    it('allows non-admin FIXED_TEST_ACCOUNTS in test/development environments', async () => {
      process.env['NODE_ENV'] = 'test';
      prisma.user.upsert.mockResolvedValue(
        makeUser({
          id: 'free-test-id',
          email: 'free-test@trading-alerts.test',
          tier: 'FREE',
          role: 'USER',
        })
      );

      const result = await service.login(
        'free-test@trading-alerts.test',
        'TestPassword123!'
      );

      expect(prisma.user.upsert).toHaveBeenCalledTimes(1);
      expect(result.user.email).toBe('free-test@trading-alerts.test');
      expect(result.user.role).toBe('USER');
    });

    it('hashes the stored test password at bcrypt cost 12 (CODE-13)', async () => {
      process.env['NODE_ENV'] = 'test';
      prisma.user.upsert.mockResolvedValue(
        makeUser({
          id: 'free-test-id',
          email: 'free-test@trading-alerts.test',
          tier: 'FREE',
          role: 'USER',
        })
      );

      await service.login('free-test@trading-alerts.test', 'TestPassword123!');

      const args = prisma.user.upsert.mock.calls[0][0];
      expect(bcrypt.getRounds(args.create.password)).toBe(12);
      expect(bcrypt.getRounds(args.update.password)).toBe(12);
    });

    it('hashes the password of the in-memory fallback user at bcrypt cost 12 when the upsert fails (CODE-13)', async () => {
      process.env['NODE_ENV'] = 'test';
      prisma.user.upsert.mockRejectedValue(new Error('database down'));
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const hash = jest.spyOn(bcrypt, 'hash');

      await service.login('free-test@trading-alerts.test', 'TestPassword123!');

      const costs = hash.mock.calls.map((call) => call[1]);
      hash.mockRestore();
      warn.mockRestore();
      // the upsert's own hash and the in-memory user's
      expect(costs).toEqual([12, 12]);
    });
  });

  // CODE-01B: the account half of the sign-in limits. The client address is limited in the
  // monolith (this service only sees Vercel's address, D-4); the keys below are the ones the
  // monolith's credentials provider writes, so one budget covers both ways in.
  // WS-20 (D-22): `mfa: true` on an access token says a second factor was completed for THIS
  // sign-in. Only the completion of a code sets it; a refresh derives it from the account's flag.
  describe('the mfa claim (WS-20)', () => {
    const rawClaims = async (token: string) => decryptAccessToken(token);

    describe('on sign-in', () => {
      it('stamps the access token of a completed code with mfa: true', async () => {
        prisma.user.findUnique.mockResolvedValue(
          makeUser({ twoFactorEnabled: true })
        );

        const result = await service.login(
          '__2fa_verified__',
          twoFactorToken('2fa_verified', { payload: { chal: 'chal-1' } })
        );

        expect((await rawClaims(result.accessToken))['mfa']).toBe(true);
      });

      it('does not stamp the password sign-in of an account without 2FA', async () => {
        const hashed = await bcrypt.hash('correct-password', 10);
        prisma.user.findUnique.mockResolvedValue(
          makeUser({ password: hashed, twoFactorEnabled: false })
        );

        const result = await service.login(
          'alice@example.com',
          'correct-password'
        );

        expect(await rawClaims(result.accessToken)).not.toHaveProperty('mfa');
      });

      it.each([['USER'], ['ADMIN']])(
        'issues no token, no refresh token and no device for the password path of a %s with 2FA',
        async (role) => {
          const hashed = await bcrypt.hash('correct-password', 10);
          prisma.user.findUnique.mockResolvedValue(
            makeUser({ password: hashed, twoFactorEnabled: true, role })
          );

          await expect(
            service.login('alice@example.com', 'correct-password')
          ).rejects.toBeInstanceOf(TwoFactorRequiredError);

          expect(refreshTokens.issue).not.toHaveBeenCalled();
          expect(prisma.userSession.create).not.toHaveBeenCalled();
        }
      );
    });

    describe('on refresh', () => {
      const rotated = (): void => {
        refreshTokens.rotate.mockResolvedValue({
          userId: 'user-1',
          issued: { rawToken: 'new-raw-token', expiresAt: new Date() },
          sessionStartedAt: new Date(),
        });
      };

      it('derives the claim from the account: 2FA on gives mfa: true', async () => {
        rotated();
        prisma.user.findUnique.mockResolvedValue(
          makeUser({ twoFactorEnabled: true, role: 'ADMIN' })
        );

        const result = await service.refresh('old-raw-token');

        expect((await rawClaims(result.accessToken))['mfa']).toBe(true);
      });

      it.each([[false], [null], [undefined]])(
        'leaves the claim out when the account flag is %s',
        async (flag) => {
          rotated();
          prisma.user.findUnique.mockResolvedValue(
            makeUser({ twoFactorEnabled: flag })
          );

          const result = await service.refresh('old-raw-token');

          expect(await rawClaims(result.accessToken)).not.toHaveProperty('mfa');
        }
      );

      it('reads the flag with the session columns (explicit select)', async () => {
        rotated();
        prisma.user.findUnique.mockResolvedValue(makeUser());

        await service.refresh('old-raw-token');

        expect(prisma.user.findUnique).toHaveBeenCalledWith({
          where: { id: 'user-1' },
          select: expect.objectContaining({ twoFactorEnabled: true }),
        });
      });
    });

    describe('the token encoder', () => {
      const payload = {
        id: 'user-1',
        email: 'alice@example.com',
        tier: 'FREE',
        role: 'ADMIN',
        isAffiliate: false,
      };

      // Cast: the payload type gains `mfa` with the change; the cast keeps the suite compiling before it.
      const withMfa = (mfa: unknown) =>
        ({ ...payload, mfa }) as Parameters<typeof encodeNextAuthToken>[0];

      it('writes mfa: true only for exactly true', async () => {
        const token = await encodeNextAuthToken(withMfa(true), TEST_SECRET);

        expect((await rawClaims(token))['mfa']).toBe(true);
      });

      it.each([[false], [undefined], ['true'], [1]])(
        'writes no claim for %s',
        async (value) => {
          const token = await encodeNextAuthToken(withMfa(value), TEST_SECRET);

          expect(await rawClaims(token)).not.toHaveProperty('mfa');
        }
      );
    });
  });

  describe('login throttling (CODE-01B)', () => {
    let hashed: string;
    let consoleWarn: jest.SpyInstance;

    beforeAll(async () => {
      hashed = await bcrypt.hash('correct-password', 4);
    });

    beforeEach(() => {
      consoleWarn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      prisma.user.findUnique.mockImplementation(
        async ({ where }: { where: { email?: string } }) =>
          where.email === 'alice@example.com'
            ? makeUser({ password: hashed })
            : null
      );
    });

    afterEach(() => {
      consoleWarn.mockRestore();
    });

    async function attempt(email: string, password: string): Promise<string> {
      try {
        await service.login(email, password);
        return 'OK';
      } catch (error) {
        return (error as { code?: string }).code ?? (error as Error).message;
      }
    }

    it('refuses the 6th failed password for one account, even with the right password (8B-8)', async () => {
      for (let i = 0; i < 5; i += 1) {
        expect(await attempt('alice@example.com', 'wrong-password')).toBe(
          'INVALID_CREDENTIALS'
        );
      }
      prisma.user.findUnique.mockClear();

      await expect(
        service.login('alice@example.com', 'correct-password')
      ).rejects.toBeInstanceOf(TooManyAttemptsError);
      // refused before any database or bcrypt work
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
      expect(refreshTokens.issue).not.toHaveBeenCalled();
    });

    it('answers 429 RATE_LIMITED with the time left in the window', async () => {
      for (let i = 0; i < 5; i += 1) {
        await attempt('alice@example.com', 'wrong-password');
      }
      redis.store.get(ALICE_LOGIN_KEY)!.ttl = 600;

      await expect(
        service.login('alice@example.com', 'correct-password')
      ).rejects.toMatchObject({
        code: 'RATE_LIMITED',
        statusCode: 429,
        retryAfter: 600,
      });
    });

    it('shares one budget with the monolith: its counter blocks /auth/login too', async () => {
      redis.store.set(ALICE_LOGIN_KEY, { value: '5', ttl: 600 });

      expect(await attempt('alice@example.com', 'correct-password')).toBe(
        'RATE_LIMITED'
      );
    });

    it('writes the counter the monolith reads: the same key, a 15 minute window', async () => {
      await attempt('alice@example.com', 'wrong-password');
      expect(redis.store.get(ALICE_LOGIN_KEY)).toEqual({
        value: '1',
        ttl: 900,
      });
    });

    it('counts a mixed-case, padded address as the same account', async () => {
      for (let i = 0; i < 5; i += 1) {
        await attempt(' Alice@Example.com ', 'wrong-password');
      }
      expect(await attempt('alice@example.com', 'correct-password')).toBe(
        'RATE_LIMITED'
      );
    });

    it('counts an unknown address like a wrong password (nothing tells the two apart)', async () => {
      for (let i = 0; i < 5; i += 1) {
        expect(await attempt('nobody@example.com', 'whatever')).toBe(
          'INVALID_CREDENTIALS'
        );
      }
      expect(await attempt('nobody@example.com', 'whatever')).toBe(
        'RATE_LIMITED'
      );
    });

    it('a success clears the account counter', async () => {
      for (let i = 0; i < 4; i += 1) {
        await attempt('alice@example.com', 'wrong-password');
      }
      expect(await attempt('alice@example.com', 'correct-password')).toBe('OK');
      expect(redis.store.has(ALICE_LOGIN_KEY)).toBe(false);
      for (let i = 0; i < 5; i += 1) {
        expect(await attempt('alice@example.com', 'wrong-password')).toBe(
          'INVALID_CREDENTIALS'
        );
      }
      expect(await attempt('alice@example.com', 'wrong-password')).toBe(
        'RATE_LIMITED'
      );
    });

    it('a right password clears the counter for a 2FA user too (the code step has its own limits)', async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ password: hashed, twoFactorEnabled: true })
      );
      for (let i = 0; i < 3; i += 1) {
        await attempt('alice@example.com', 'wrong-password');
      }
      await expect(
        service.login('alice@example.com', 'correct-password')
      ).rejects.toBeInstanceOf(TwoFactorRequiredError);
      expect(redis.store.has(ALICE_LOGIN_KEY)).toBe(false);
    });

    it('lets only five of a parallel burst reach the password check', async () => {
      const results = await Promise.all(
        Array.from({ length: 12 }, () =>
          attempt('alice@example.com', 'wrong-password')
        )
      );
      expect(results.filter((r) => r === 'INVALID_CREDENTIALS')).toHaveLength(
        5
      );
      expect(results.filter((r) => r === 'RATE_LIMITED')).toHaveLength(7);
      expect(prisma.user.findUnique).toHaveBeenCalledTimes(5);
    });

    it('a database error is not a failed password: the reservation is given back', async () => {
      prisma.user.findUnique.mockRejectedValueOnce(
        new Error('connection reset')
      );
      await expect(
        service.login('alice@example.com', 'correct-password')
      ).rejects.toThrow('connection reset');
      expect(redis.store.has(ALICE_LOGIN_KEY)).toBe(false);
    });

    it('does not count the 2FA completion step (the 2FA limits cover it)', async () => {
      for (let i = 0; i < 12; i += 1) {
        expect(await attempt('__2fa_verified__', 'not-a-token')).toBe(
          'INVALID_CREDENTIALS'
        );
      }
      expect(
        [...redis.store.keys()].filter((k) => k.startsWith('authfail:'))
      ).toEqual([]);
    });

    it('fails OPEN when Redis is down (D-1): the sign-in works and a warning is logged', async () => {
      redis.state.down = true;
      expect(await attempt('alice@example.com', 'correct-password')).toBe('OK');
      expect(await attempt('alice@example.com', 'wrong-password')).toBe(
        'INVALID_CREDENTIALS'
      );
      expect(consoleWarn).toHaveBeenCalled();
    });
  });

  describe('refresh', () => {
    it('rotates the refresh token and issues a fresh access token', async () => {
      refreshTokens.rotate.mockResolvedValue({
        userId: 'user-1',
        issued: { rawToken: 'new-raw-token', expiresAt: new Date() },
      });
      prisma.user.findUnique.mockResolvedValue(makeUser());

      const result = await service.refresh('old-raw-token', {
        ipAddress: '10.0.0.1',
      });

      expect(refreshTokens.rotate).toHaveBeenCalledWith('old-raw-token', {
        ipAddress: '10.0.0.1',
      });
      expect(result.refreshToken).toBe('new-raw-token');
      const claims = await decryptAccessToken(result.accessToken);
      expect(claims.id).toBe('user-1');
    });

    it('refuses a deactivated account and revokes the token it just rotated in (F21)', async () => {
      refreshTokens.rotate.mockResolvedValue({
        userId: 'user-1',
        issued: { rawToken: 'new-raw-token', expiresAt: new Date() },
      });
      prisma.user.findUnique.mockResolvedValue(makeUser({ isActive: false }));

      await expect(service.refresh('old-raw-token')).rejects.toMatchObject({
        code: 'ACCOUNT_DEACTIVATED',
      });
      expect(refreshTokens.revokeByRawToken).toHaveBeenCalledWith(
        'new-raw-token'
      );
    });

    // CODE-02A (WS-4)
    describe('session version and sign-in time', () => {
      const HOUR_MS = 3600 * 1000;
      const rotated = (sessionStartedAt: Date | null) => ({
        userId: 'user-1',
        issued: { rawToken: 'new-raw-token', expiresAt: new Date() },
        sessionStartedAt,
      });

      it('mints the access token with the CURRENT database sessionVersion, not the one of the old token', async () => {
        refreshTokens.rotate.mockResolvedValue(rotated(new Date()));
        prisma.user.findUnique.mockResolvedValue(
          makeUser({ sessionVersion: 4 })
        );

        const result = await service.refresh('old-raw-token');

        const claims = await decryptAccessToken(result.accessToken);
        expect(claims['sessionVersion']).toBe(4);
      });

      it('sets authTime to the start of the session the refresh token carries, not to now', async () => {
        const started = new Date(Date.now() - 5 * HOUR_MS);
        refreshTokens.rotate.mockResolvedValue(rotated(started));
        prisma.user.findUnique.mockResolvedValue(makeUser());

        const result = await service.refresh('old-raw-token');

        const claims = await decryptAccessToken(result.accessToken);
        expect(claims['authTime']).toBe(Math.floor(started.getTime() / 1000));
      });

      it('leaves authTime out for a token whose session start is unknown, and still refreshes a USER', async () => {
        refreshTokens.rotate.mockResolvedValue(rotated(null));
        prisma.user.findUnique.mockResolvedValue(makeUser());

        const result = await service.refresh('old-raw-token');

        const claims = await decryptAccessToken(result.accessToken);
        expect(claims['authTime']).toBeUndefined();
        expect(result.refreshToken).toBe('new-raw-token');
      });

      it('refuses to rotate for an ADMIN who signed in 13 hours ago, and revokes the token it just issued', async () => {
        refreshTokens.rotate.mockResolvedValue(
          rotated(new Date(Date.now() - 13 * HOUR_MS))
        );
        prisma.user.findUnique.mockResolvedValue(makeUser({ role: 'ADMIN' }));

        await expect(service.refresh('old-raw-token')).rejects.toBeInstanceOf(
          ExpiredTokenError
        );
        expect(refreshTokens.revokeByRawToken).toHaveBeenCalledWith(
          'new-raw-token'
        );
      });

      it('refuses to rotate for an ADMIN whose session start is unknown (D-5: sign in once more)', async () => {
        refreshTokens.rotate.mockResolvedValue(rotated(null));
        prisma.user.findUnique.mockResolvedValue(makeUser({ role: 'ADMIN' }));

        await expect(service.refresh('old-raw-token')).rejects.toBeInstanceOf(
          ExpiredTokenError
        );
        expect(refreshTokens.revokeByRawToken).toHaveBeenCalledWith(
          'new-raw-token'
        );
      });

      it('rotates for an ADMIN who signed in 11 hours ago, and for a USER whose session is 13 hours old', async () => {
        refreshTokens.rotate.mockResolvedValue(
          rotated(new Date(Date.now() - 11 * HOUR_MS))
        );
        prisma.user.findUnique.mockResolvedValue(makeUser({ role: 'ADMIN' }));
        await expect(service.refresh('old-raw-token')).resolves.toMatchObject({
          refreshToken: 'new-raw-token',
        });

        refreshTokens.rotate.mockResolvedValue(
          rotated(new Date(Date.now() - 13 * HOUR_MS))
        );
        prisma.user.findUnique.mockResolvedValue(makeUser({ role: 'USER' }));
        await expect(service.refresh('old-raw-token')).resolves.toMatchObject({
          refreshToken: 'new-raw-token',
        });
      });

      it('reads the user with the sessionVersion column named', async () => {
        refreshTokens.rotate.mockResolvedValue(rotated(new Date()));
        prisma.user.findUnique.mockResolvedValue(makeUser());

        await service.refresh('old-raw-token');

        expect(prisma.user.findUnique).toHaveBeenCalledWith({
          where: { id: 'user-1' },
          select: expect.objectContaining({ sessionVersion: true, role: true }),
        });
      });
    });
  });

  // CODE-02C (WS-12): "log out this device". Every sign-in writes a UserSession row and stamps its
  // id on the access token as `sid`; the row is bound to the refresh token that goes with it (its
  // `sessionToken` holds the hash the refresh token is stored under), so a rotation can carry the
  // `sid` on and a revoked device cannot refresh.
  describe('device sessions (CODE-02C)', () => {
    const sha256 = (value: string): string =>
      createHash('sha256').update(value).digest('hex');

    describe('on sign-in', () => {
      const signIn = async (
        context: { userAgent?: string; ipAddress?: string } = {
          userAgent: 'jest',
          ipAddress: '127.0.0.1',
        }
      ) => {
        const hashed = await bcrypt.hash('correct-password', 10);
        prisma.user.findUnique.mockResolvedValue(
          makeUser({ password: hashed })
        );
        return service.login('alice@example.com', 'correct-password', context);
      };

      it('writes one UserSession row for the sign-in and stamps its id on the access token as sid', async () => {
        const result = await signIn();

        expect(prisma.userSession.create).toHaveBeenCalledTimes(1);
        expect(prisma.userSession.create).toHaveBeenCalledWith({
          data: {
            userId: 'user-1',
            userAgent: 'jest',
            ipAddress: '127.0.0.1',
            expiresAt: expect.any(Date),
          },
          select: { id: true },
        });
        const claims = await decryptAccessToken(result.accessToken);
        expect(claims['sid']).toBe('sess-1');
      });

      it('binds the row to the refresh token it issued, by the hash the refresh token is stored under', async () => {
        await signIn();

        expect(prisma.userSession.updateMany).toHaveBeenCalledWith({
          where: { id: 'sess-1', userId: 'user-1', isActive: true },
          data: {
            sessionToken: sha256('raw-refresh-token'),
            expiresAt: expect.any(Date),
          },
        });
      });

      it('never writes the raw refresh token or the access token to the row', async () => {
        const result = await signIn();

        const written = JSON.stringify([
          prisma.userSession.create.mock.calls,
          prisma.userSession.updateMany.mock.calls,
        ]);
        expect(written).not.toContain('raw-refresh-token');
        expect(written).not.toContain(result.accessToken);
      });

      it('writes the row with null context when the caller gave none', async () => {
        await signIn({});

        expect(prisma.userSession.create).toHaveBeenCalledWith({
          data: expect.objectContaining({ userAgent: null, ipAddress: null }),
          select: { id: true },
        });
      });

      it('gives each sign-in its own row and sid', async () => {
        prisma.userSession.create
          .mockResolvedValueOnce({ id: 'sess-1' })
          .mockResolvedValueOnce({ id: 'sess-2' });

        const first = await signIn();
        const second = await signIn();

        expect((await decryptAccessToken(first.accessToken))['sid']).toBe(
          'sess-1'
        );
        expect((await decryptAccessToken(second.accessToken))['sid']).toBe(
          'sess-2'
        );
      });

      it('gives the completion of a 2FA sign-in a sid too', async () => {
        prisma.user.findUnique.mockResolvedValue(
          makeUser({ twoFactorEnabled: true })
        );

        const result = await service.login(
          '__2fa_verified__',
          twoFactorToken('2fa_verified', { payload: { chal: 'chal-1' } })
        );

        expect((await decryptAccessToken(result.accessToken))['sid']).toBe(
          'sess-1'
        );
      });

      it('refuses the sign-in when the row cannot be written, and issues no refresh token (WS-22, D-18b)', async () => {
        prisma.userSession.create.mockRejectedValue(
          new Error('connection reset')
        );

        await expect(signIn()).rejects.toThrow('connection reset');

        expect(refreshTokens.issue).not.toHaveBeenCalled();
        expect(prisma.userSession.updateMany).not.toHaveBeenCalled();
      });

      it('fails the sign-in and revokes the refresh token when the binding cannot be written', async () => {
        prisma.userSession.updateMany.mockRejectedValue(
          new Error('connection reset')
        );

        await expect(signIn()).rejects.toThrow('connection reset');

        expect(refreshTokens.revokeByRawToken).toHaveBeenCalledWith(
          'raw-refresh-token'
        );
      });
    });

    describe('on refresh', () => {
      const bound = { id: 'sess-1', userId: 'user-1', isActive: true };
      const rotated = () => ({
        userId: 'user-1',
        issued: { rawToken: 'new-raw-token', expiresAt: new Date() },
        sessionStartedAt: new Date(),
      });

      it('looks the device up by the hash of the refresh token that was presented', async () => {
        refreshTokens.rotate.mockResolvedValue(rotated());
        prisma.user.findUnique.mockResolvedValue(makeUser());

        await service.refresh('old-raw-token');

        expect(prisma.userSession.findUnique).toHaveBeenCalledWith({
          where: { sessionToken: sha256('old-raw-token') },
          select: { id: true, userId: true, isActive: true },
        });
      });

      it('carries the sid of the bound device into the new access token and rebinds the row to the new refresh token', async () => {
        prisma.userSession.findUnique.mockResolvedValue(bound);
        refreshTokens.rotate.mockResolvedValue(rotated());
        prisma.user.findUnique.mockResolvedValue(makeUser());

        const result = await service.refresh('old-raw-token');

        const claims = await decryptAccessToken(result.accessToken);
        expect(claims['sid']).toBe('sess-1');
        expect(prisma.userSession.updateMany).toHaveBeenCalledWith({
          where: { id: 'sess-1', userId: 'user-1', isActive: true },
          data: {
            sessionToken: sha256('new-raw-token'),
            expiresAt: expect.any(Date),
          },
        });
      });

      it('never records a use: a silent refresh is not activity (WS-12b, D-21)', async () => {
        prisma.userSession.findUnique.mockResolvedValue(bound);
        refreshTokens.rotate.mockResolvedValue(rotated());
        prisma.user.findUnique.mockResolvedValue(makeUser());

        await service.refresh('old-raw-token');

        expect(prisma.userSession.updateMany).toHaveBeenCalled();
        expect(
          JSON.stringify(prisma.userSession.updateMany.mock.calls)
        ).not.toContain('lastActiveAt');
      });

      it('refuses a refresh token bound to a revoked device, without rotating it, and revokes the token', async () => {
        prisma.userSession.findUnique.mockResolvedValue({
          ...bound,
          isActive: false,
        });

        await expect(service.refresh('old-raw-token')).rejects.toBeInstanceOf(
          InvalidTokenError
        );

        expect(refreshTokens.rotate).not.toHaveBeenCalled();
        expect(refreshTokens.revokeByRawToken).toHaveBeenCalledWith(
          'old-raw-token'
        );
      });

      it('gives a refresh token bound to no device a new row, and its sid (WS-22, D-20)', async () => {
        refreshTokens.rotate.mockResolvedValue(rotated());
        prisma.user.findUnique.mockResolvedValue(makeUser());

        const result = await service.refresh('old-raw-token', {
          userAgent: 'jest',
          ipAddress: '127.0.0.1',
        });

        expect(prisma.userSession.create).toHaveBeenCalledWith({
          data: {
            userId: 'user-1',
            userAgent: 'jest',
            ipAddress: '127.0.0.1',
            expiresAt: expect.any(Date),
          },
          select: { id: true },
        });
        const claims = await decryptAccessToken(result.accessToken);
        expect(claims['sid']).toBe('sess-1');
        expect(result.refreshToken).toBe('new-raw-token');
      });

      it("does not take the sid of another user's row: it gets a row of its own", async () => {
        prisma.userSession.findUnique.mockResolvedValue({
          ...bound,
          id: 'sess-theirs',
          userId: 'user-2',
        });
        refreshTokens.rotate.mockResolvedValue(rotated());
        prisma.user.findUnique.mockResolvedValue(makeUser());

        const result = await service.refresh('old-raw-token');

        const claims = await decryptAccessToken(result.accessToken);
        expect(claims['sid']).toBe('sess-1');
        expect(
          JSON.stringify(prisma.userSession.updateMany.mock.calls)
        ).not.toContain('sess-theirs');
      });

      it('fails closed when the device lookup fails: nothing is rotated', async () => {
        prisma.userSession.findUnique.mockRejectedValue(
          new Error('connection reset')
        );

        await expect(service.refresh('old-raw-token')).rejects.toThrow(
          'connection reset'
        );

        expect(refreshTokens.rotate).not.toHaveBeenCalled();
      });

      it('revokes the new refresh token and fails when the rebinding cannot be written', async () => {
        prisma.userSession.findUnique.mockResolvedValue(bound);
        refreshTokens.rotate.mockResolvedValue(rotated());
        prisma.user.findUnique.mockResolvedValue(makeUser());
        prisma.userSession.updateMany.mockRejectedValue(
          new Error('connection reset')
        );

        await expect(service.refresh('old-raw-token')).rejects.toThrow(
          'connection reset'
        );

        expect(refreshTokens.revokeByRawToken).toHaveBeenCalledWith(
          'new-raw-token'
        );
      });
    });
  });

  describe('logout: the device behind the refresh token (CODE-02C)', () => {
    it('ends the device row the refresh token is bound to, so the sessions list does not keep it', async () => {
      await service.logout('some-raw-token');

      expect(prisma.userSession.updateMany).toHaveBeenCalledWith({
        where: {
          sessionToken: createHash('sha256')
            .update('some-raw-token')
            .digest('hex'),
        },
        data: { isActive: false },
      });
      expect(refreshTokens.revokeByRawToken).toHaveBeenCalledWith(
        'some-raw-token'
      );
    });

    it('still succeeds, and still revokes the refresh token, when the row cannot be written', async () => {
      const consoleError = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      prisma.userSession.updateMany.mockRejectedValue(
        new Error('connection reset')
      );

      await expect(service.logout('some-raw-token')).resolves.toBeUndefined();

      expect(refreshTokens.revokeByRawToken).toHaveBeenCalledWith(
        'some-raw-token'
      );
      consoleError.mockRestore();
    });
  });

  describe('logout: this instance forgets the device (WS-12b)', () => {
    it('refuses the access token of the signed-out device on the very next request', async () => {
      clearUserActiveCache();
      let isActive = true;
      prisma.user.findUnique.mockResolvedValue(makeUser());
      prisma.userSession.findUnique.mockImplementation(
        async ({ where }: { where: { id?: string } }) =>
          where.id === undefined
            ? { id: 'sess-1' }
            : { userId: 'user-1', isActive, lastActiveAt: new Date() }
      );
      prisma.userSession.updateMany.mockImplementation(async () => {
        isActive = false;
        return { count: 1 };
      });
      const token = await encodeNextAuthToken(
        {
          id: 'user-1',
          email: 'alice@example.com',
          tier: 'PRO',
          role: 'USER',
          isAffiliate: false,
          sid: 'sess-1',
        } as never,
        TEST_SECRET
      );
      const guard = new JwtAuthGuard(prisma as unknown as PrismaService);
      const request = (): Promise<boolean> =>
        guard.canActivate({
          switchToHttp: () => ({
            getRequest: () => ({
              headers: { authorization: `Bearer ${token}` },
            }),
          }),
        } as never);
      await expect(request()).resolves.toBe(true); // cached as active for 30 s

      await service.logout('some-raw-token');

      await expect(request()).rejects.toMatchObject({
        response: expect.objectContaining({ error: 'SESSION_REVOKED' }),
      });
      expect(prisma.userSession.findUnique).toHaveBeenCalledWith({
        where: {
          sessionToken: createHash('sha256')
            .update('some-raw-token')
            .digest('hex'),
        },
        select: { id: true },
      });
    });
  });

  describe('logout', () => {
    it('delegates to RefreshTokenService.revokeByRawToken', async () => {
      await service.logout('some-raw-token');
      expect(refreshTokens.revokeByRawToken).toHaveBeenCalledWith(
        'some-raw-token'
      );
    });
  });
});

// WS-22 (D-19, D-20, D-18b): at most two devices, every role. A new sign-in succeeds and signs out
// the least recently active one, whose refresh token is deleted. Run against an in-memory
// `user_sessions` and `RefreshToken` with the real RefreshTokenService; the row lock itself is
// only real in PostgreSQL (see the scratch concurrency run of the order).
describe('the two-device limit (WS-22)', () => {
  type Row = {
    id: string;
    userId: string;
    userAgent: string | null;
    ipAddress: string | null;
    sessionToken: string | null;
    isActive: boolean;
    lastActiveAt: Date;
    createdAt: Date;
    expiresAt: Date;
  };
  type TokenRow = {
    id: string;
    hashedToken: string;
    userId: string;
    expiresAt: Date;
    revokedAt: Date | null;
    sessionStartedAt: Date | null;
  };
  type Where = Record<string, unknown>;
  type OrderBy = Record<string, 'asc' | 'desc'>;

  const MINUTE = 60_000;
  const ago = (minutes: number): Date =>
    new Date(Date.now() - minutes * MINUTE);
  const sha256 = (value: string): string =>
    createHash('sha256').update(value).digest('hex');
  const CHROME_ON_WINDOWS =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

  function matches(row: object, where: Where): boolean {
    return Object.entries(where).every(([key, cond]) => {
      // As Prisma: a condition of undefined filters nothing.
      if (cond === undefined) return true;
      const value = (row as Where)[key];
      if (cond !== null && typeof cond === 'object') {
        const c = cond as { not?: unknown; in?: unknown[]; gt?: Date };
        if ('not' in c) return value !== null && value !== c.not;
        if (c.gt)
          return value instanceof Date && value.getTime() > c.gt.getTime();
        if (c.in) return c.in.includes(value);
      }
      return value === cond;
    });
  }

  function makeDeviceDb() {
    const sessions = new Map<string, Row>();
    const tokens = new Map<string, TokenRow>();
    const log: string[] = [];
    const state = {
      role: 'USER',
      isActive: true,
      nextId: 1,
      /** Runs after the transaction callback and before the commit. */
      beforeCommit: null as (() => Promise<void>) | null,
    };
    const hashed = bcrypt.hashSync('correct-password', 4);

    const findMany = (args: {
      where: Where;
      orderBy?: OrderBy[];
      skip?: number;
      select: Record<string, boolean>;
    }): Where[] =>
      [...sessions.values()]
        .filter((row) => matches(row, args.where))
        .sort((a, b) => {
          for (const entry of args.orderBy ?? []) {
            const [column, direction] = Object.entries(entry)[0]!;
            const x = (a as unknown as Record<string, Date | string>)[column]!;
            const y = (b as unknown as Record<string, Date | string>)[column]!;
            const left = x instanceof Date ? x.getTime() : x;
            const right = y instanceof Date ? y.getTime() : y;
            if (left === right) continue;
            return (left < right ? -1 : 1) * (direction === 'asc' ? 1 : -1);
          }
          return 0;
        })
        .slice(args.skip ?? 0)
        .map((row) =>
          Object.fromEntries(
            Object.keys(args.select).map((key) => [
              key,
              (row as unknown as Where)[key],
            ])
          )
        );

    const seed = (data: Partial<Row>): Row => {
      const id = data.id ?? `sess-${state.nextId++}`;
      const row: Row = {
        id,
        userId: 'user-1',
        userAgent: null,
        ipAddress: null,
        sessionToken: null,
        isActive: true,
        lastActiveAt: new Date(),
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 86_400_000),
        ...data,
      };
      sessions.set(id, row);
      return row;
    };

    const userSession = {
      create: jest.fn(async ({ data }: { data: Partial<Row> }) => ({
        id: seed(data).id,
      })),
      findUnique: jest.fn(async ({ where }: { where: Where }) => {
        const row = [...sessions.values()].find((r) => matches(r, where));
        return row ? { ...row } : null;
      }),
      findFirst: jest.fn(async (args: Parameters<typeof findMany>[0]) => {
        const [row] = findMany(args);
        return row ?? null;
      }),
      findMany: jest.fn(async (args: Parameters<typeof findMany>[0]) =>
        findMany(args)
      ),
      updateMany: jest.fn(
        async ({ where, data }: { where: Where; data: Partial<Row> }) => {
          const rows = [...sessions.values()].filter((r) => matches(r, where));
          for (const row of rows) Object.assign(row, data);
          return { count: rows.length };
        }
      ),
    };

    const refreshToken = {
      create: jest.fn(async ({ data }: { data: Partial<TokenRow> }) => {
        const row = {
          id: `rt-${state.nextId++}`,
          revokedAt: null,
          ...data,
        } as TokenRow;
        tokens.set(row.hashedToken, row);
        return row;
      }),
      findUnique: jest.fn(
        async ({ where }: { where: { hashedToken: string } }) =>
          tokens.get(where.hashedToken) ?? null
      ),
      update: jest.fn(
        async ({ where, data }: { where: Where; data: Partial<TokenRow> }) => {
          const row = [...tokens.values()].find((r) => matches(r, where))!;
          return Object.assign(row, data);
        }
      ),
      updateMany: jest.fn(
        async ({ where, data }: { where: Where; data: Partial<TokenRow> }) => {
          const rows = [...tokens.values()].filter((r) => matches(r, where));
          for (const row of rows) Object.assign(row, data);
          return { count: rows.length };
        }
      ),
      deleteMany: jest.fn(async ({ where }: { where: Where }) => {
        let count = 0;
        for (const [key, row] of tokens) {
          if (matches(row, where) && tokens.delete(key)) count += 1;
        }
        return { count };
      }),
    };

    const $queryRaw = jest.fn(
      async (..._query: unknown[]): Promise<unknown[]> => []
    );

    const logged = <T extends Record<string, unknown>>(
      name: string,
      table: T
    ): T =>
      Object.fromEntries(
        Object.entries(table).map(([method, run]) => [
          method,
          async (args: unknown) => {
            log.push(`tx:${name}.${method}`);
            return (run as (a: unknown) => unknown)(args);
          },
        ])
      ) as T;

    // One transaction at a time, and a throw puts every row back.
    let queue: Promise<unknown> = Promise.resolve();
    const $transaction = jest.fn((callback: (tx: unknown) => unknown) => {
      const run = async (): Promise<unknown> => {
        const before = [...sessions.values()].map((row) => ({ ...row }));
        const tokensBefore = [...tokens.values()].map((row) => ({ ...row }));
        try {
          const result = await callback({
            $queryRaw: async (...query: unknown[]) => {
              log.push('tx:$queryRaw');
              return $queryRaw(...query);
            },
            userSession: logged('userSession', userSession),
            refreshToken: logged('refreshToken', refreshToken),
          });
          await state.beforeCommit?.();
          log.push('tx:commit');
          return result;
        } catch (error) {
          for (const saved of before) {
            Object.assign(sessions.get(saved.id)!, saved);
          }
          for (const saved of tokensBefore) {
            tokens.set(saved.hashedToken, saved);
          }
          throw error;
        }
      };
      const next = queue.then(run, run);
      queue = next.catch(() => undefined);
      return next;
    });

    const user = {
      findUnique: jest.fn(async () =>
        makeUser({
          password: hashed,
          role: state.role,
          isActive: state.isActive,
        })
      ),
    };

    return {
      client: { user, userSession, refreshToken, $queryRaw, $transaction },
      sessions,
      tokens,
      log,
      state,
      seed,
    };
  }

  let db: ReturnType<typeof makeDeviceDb>;
  let alerts: { alert: jest.Mock };
  let service: AuthService;
  const originalSecret = process.env['NEXTAUTH_SECRET'];

  beforeEach(() => {
    process.env['NEXTAUTH_SECRET'] = TEST_SECRET;
    clearUserActiveCache();
    db = makeDeviceDb();
    alerts = { alert: jest.fn().mockResolvedValue(undefined) };
    service = new AuthService(
      db.client as unknown as PrismaService,
      new RefreshTokenService(db.client as unknown as PrismaService),
      makeRedis().service,
      alerts as never
    );
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    process.env['NEXTAUTH_SECRET'] = originalSecret;
  });

  const signIn = () =>
    service.login('alice@example.com', 'correct-password', {
      userAgent: CHROME_ON_WINDOWS,
      ipAddress: '203.0.113.7',
    });

  const sidOf = async (accessToken: string): Promise<string> =>
    (await decryptAccessToken(accessToken))['sid'] as string;

  /** A device last used `idle` minutes ago. */
  const device = (idle: number, data: Partial<Row> = {}): Row =>
    db.seed({ lastActiveAt: ago(idle), createdAt: ago(idle + 1), ...data });

  /** A refresh token the RefreshTokenService accepts, stored as it stores one. */
  const token = async (raw: string): Promise<string> => {
    await db.client.refreshToken.create({
      data: {
        hashedToken: sha256(raw),
        userId: 'user-1',
        expiresAt: new Date(Date.now() + 86_400_000),
        sessionStartedAt: new Date(),
      },
    });
    db.client.refreshToken.create.mockClear();
    return sha256(raw);
  };

  const activeIds = (userId = 'user-1'): string[] =>
    [...db.sessions.values()]
      .filter((row) => row.userId === userId && row.isActive)
      .map((row) => row.id)
      .sort();

  const usableTokens = (): string[] =>
    [...db.tokens.values()]
      .filter((row) => row.revokedAt === null)
      .map((row) => row.hashedToken);

  const asPrisma = (): PrismaService => db.client as unknown as PrismaService;

  it('is two, as in the monolith', () => {
    expect(MAX_ACTIVE_DEVICES).toBe(2);
  });

  it('a third sign-in signs out the least recently active device and deletes its refresh token', async () => {
    const laptop = device(1, {
      createdAt: ago(10_000),
      sessionToken: await token('laptop'),
    });
    const phone = device(60, { sessionToken: await token('phone') });

    const result = await signIn();
    const sid = await sidOf(result.accessToken);

    expect(activeIds()).toEqual([laptop.id, sid].sort());
    expect(db.sessions.get(phone.id)!.isActive).toBe(false);
    expect(db.tokens.has(sha256('phone'))).toBe(false);
    expect(db.tokens.has(sha256('laptop'))).toBe(true);
  });

  it('refuses the refresh of the evicted device, and the survivors still refresh', async () => {
    device(1, { sessionToken: await token('laptop') });
    device(60, { sessionToken: await token('phone') });
    await signIn();

    await expect(service.refresh('phone')).rejects.toBeInstanceOf(
      InvalidTokenError
    );
    await expect(service.refresh('laptop')).resolves.toMatchObject({
      refreshToken: expect.any(String),
    });
    expect(activeIds()).toHaveLength(2);
  });

  it('a second sign-in signs out nobody', async () => {
    const laptop = device(60);

    const result = await signIn();

    expect(activeIds()).toEqual(
      [laptop.id, await sidOf(result.accessToken)].sort()
    );
    expect(db.client.refreshToken.deleteMany).not.toHaveBeenCalled();
  });

  it('the signing-in device is not evicted by its own run, however idle its row looks', async () => {
    const mine = device(500);
    const other = device(1);
    const third = device(2);

    const evicted = await enforceDeviceCap(asPrisma(), 'user-1', mine.id);

    expect(evicted.map((row) => row.id)).toEqual([third.id]);
    expect(activeIds()).toEqual([mine.id, other.id].sort());
  });

  it('a revoked and an expired row do not count; other users are left alone', async () => {
    const laptop = device(30);
    const expired = device(1, { expiresAt: ago(1) });
    const theirs = [
      device(100, { userId: 'user-2' }),
      device(101, { userId: 'user-2' }),
      device(102, { userId: 'user-2' }),
    ];
    device(2, { isActive: false });

    await signIn();

    expect(db.sessions.get(laptop.id)!.isActive).toBe(true);
    expect(db.sessions.get(expired.id)!.isActive).toBe(true);
    expect(activeIds('user-2')).toEqual(theirs.map((row) => row.id).sort());
  });

  it('a ghost row goes once it is the oldest, and ties go by the newer sign-in then the higher id', async () => {
    const ghost = device(600);
    device(5);
    await signIn();
    expect(db.sessions.get(ghost.id)!.isActive).toBe(false);

    const at = ago(10);
    const run = async (rows: Partial<Row>[]): Promise<string[]> => {
      db.sessions.clear();
      for (const row of rows) db.seed({ lastActiveAt: at, ...row });
      db.seed({ id: 'mine' });
      await enforceDeviceCap(asPrisma(), 'user-1', 'mine');
      return activeIds();
    };

    await expect(
      run([
        { id: 'z-older', createdAt: ago(90) },
        { id: 'a-newer', createdAt: ago(80) },
      ])
    ).resolves.toEqual(['a-newer', 'mine']);

    const createdAt = ago(80);
    await expect(
      run([
        { id: 'b-low', createdAt },
        { id: 'c-high', createdAt },
      ])
    ).resolves.toEqual(['c-high', 'mine']);
  });

  it('counts an ADMIN like everyone else (on the password path, without 2FA)', async () => {
    db.state.role = 'ADMIN';
    device(30);
    device(40);

    await signIn();

    expect(activeIds()).toHaveLength(2);
  });

  it('three sign-ins at once leave one or two devices', async () => {
    device(30);
    device(40);

    const outcomes = await Promise.allSettled([signIn(), signIn(), signIn()]);

    expect(outcomes.some((o) => o.status === 'fulfilled')).toBe(true);
    expect(activeIds().length).toBeGreaterThanOrEqual(1);
    expect(activeIds().length).toBeLessThanOrEqual(2);
  });

  it.each([
    ['revoked', { isActive: false }],
    ["somebody else's", { userId: 'user-2' }],
  ])('a run whose own row is %s changes nothing', async (_what, data) => {
    const mine = device(0, data);
    const others = [device(10), device(20), device(30)];

    await expect(
      enforceDeviceCap(asPrisma(), 'user-1', mine.id)
    ).resolves.toEqual([]);

    for (const row of others) expect(row.isActive).toBe(true);
    expect(db.client.userSession.updateMany).not.toHaveBeenCalled();
    expect(db.client.refreshToken.deleteMany).not.toHaveBeenCalled();
  });

  it('locks the account row first, and does everything on that one transaction', async () => {
    device(1);
    const gone = device(20, { sessionToken: 'hash-gone' });
    const mine = device(0);

    await expect(
      enforceDeviceCap(asPrisma(), 'user-1', mine.id)
    ).resolves.toEqual([{ id: gone.id, userAgent: null }]);

    expect(db.log).toEqual([
      'tx:$queryRaw',
      'tx:userSession.findFirst',
      'tx:userSession.findMany',
      'tx:userSession.updateMany',
      'tx:userSession.findMany',
      'tx:refreshToken.deleteMany',
      'tx:commit',
    ]);
    const [strings, ...values] = db.client.$queryRaw.mock.calls[0] as [
      string[],
      ...unknown[],
    ];
    expect(strings.join('?')).toBe(
      'SELECT 1 FROM "User" WHERE "id" = ? FOR UPDATE'
    );
    expect(values).toEqual(['user-1']);
  });

  it('writes nothing when the account is within the limit', async () => {
    device(1);
    const mine = device(0);

    await enforceDeviceCap(asPrisma(), 'user-1', mine.id);

    expect(db.client.userSession.updateMany).not.toHaveBeenCalled();
    expect(db.client.refreshToken.deleteMany).not.toHaveBeenCalled();
  });

  it('deletes the token bound after the rows were listed (a rotation in flight)', async () => {
    device(1);
    const phone = device(20, { sessionToken: await token('old') });
    const mine = device(0);
    const newer = await token('newer');
    const apply = db.client.userSession.updateMany.getMockImplementation()!;
    // The device rotates between the listing and the ending of its row.
    db.client.userSession.updateMany.mockImplementationOnce(async (args) => {
      phone.sessionToken = newer;
      return apply(args);
    });

    await enforceDeviceCap(asPrisma(), 'user-1', mine.id);

    expect(db.tokens.has(newer)).toBe(false);
  });

  it('deletes no refresh token when no evicted row holds one', async () => {
    device(1);
    device(20);

    await signIn();

    expect(db.client.refreshToken.deleteMany).not.toHaveBeenCalled();
  });

  it('forgets an evicted device only after the commit, so a read in between cannot bring it back', async () => {
    const phone = device(60);
    device(1);
    const read = () => getDeviceSessionState(asPrisma(), 'user-1', phone.id);
    await read(); // cached as active for 30 s
    db.state.beforeCommit = async () => {
      // Another request reads the row before the commit: it still sees it active.
      phone.isActive = true;
      await read();
      phone.isActive = false;
    };

    await signIn();

    await expect(read()).resolves.toEqual({ isActive: false });
  });

  describe('a sign-in that cannot be completed leaves nothing usable', () => {
    let laptop: Row;
    let phone: Row;

    beforeEach(() => {
      laptop = device(1);
      phone = device(20);
    });

    const expectNothingLeft = (): void => {
      expect(activeIds()).toEqual([laptop.id, phone.id].sort());
      expect(usableTokens()).toEqual([]);
      expect(alerts.alert).not.toHaveBeenCalled();
    };

    it('when the row cannot be written', async () => {
      db.client.userSession.create.mockRejectedValue(new Error('row failed'));

      await expect(signIn()).rejects.toThrow('row failed');

      expectNothingLeft();
      expect(db.client.refreshToken.create).not.toHaveBeenCalled();
    });

    it('when the refresh token cannot be written', async () => {
      db.client.refreshToken.create.mockRejectedValue(new Error('rt failed'));

      await expect(signIn()).rejects.toThrow('rt failed');

      expectNothingLeft();
    });

    it('when the binding fails, evicting nobody', async () => {
      db.client.userSession.updateMany.mockRejectedValueOnce(
        new Error('bind failed')
      );

      await expect(signIn()).rejects.toThrow('bind failed');

      expectNothingLeft();
      expect(db.client.$transaction).not.toHaveBeenCalled();
    });

    it('when the row ended before it could be bound, evicting nobody', async () => {
      db.client.userSession.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(signIn()).rejects.toThrow('device session');

      expectNothingLeft();
      expect(db.client.$transaction).not.toHaveBeenCalled();
    });

    it('when the limit cannot be applied', async () => {
      db.client.$queryRaw.mockRejectedValue(new Error('lock timeout'));

      await expect(signIn()).rejects.toThrow('lock timeout');

      expectNothingLeft();
    });

    it('when a later statement of the limit fails, keeping every other device', async () => {
      phone.sessionToken = 'hash-phone';
      db.client.refreshToken.deleteMany.mockRejectedValue(
        new Error('delete failed')
      );

      await expect(signIn()).rejects.toThrow('delete failed');

      expectNothingLeft();
    });

    it('and reports the first failure when the cleanup fails too', async () => {
      db.client.$queryRaw.mockRejectedValue(new Error('lock timeout'));
      db.client.refreshToken.updateMany.mockRejectedValue(
        new Error('revoke failed')
      );
      db.client.userSession.updateMany
        .mockResolvedValueOnce({ count: 1 }) // the binding
        .mockRejectedValue(new Error('end failed'));

      await expect(signIn()).rejects.toThrow('lock timeout');

      // Both cleanups were tried, though the first of them failed.
      expect(db.client.refreshToken.updateMany).toHaveBeenCalled();
      expect(db.client.userSession.updateMany).toHaveBeenCalledTimes(2);
    });
  });

  describe('refresh', () => {
    it('counts a refresh token bound to no device: a new row, a sid, and the oldest goes', async () => {
      const laptop = device(1);
      const phone = device(60, { sessionToken: await token('phone') });
      await token('unbound');

      const result = await service.refresh('unbound', {
        userAgent: CHROME_ON_WINDOWS,
      });
      const sid = await sidOf(result.accessToken);

      expect(activeIds()).toEqual([laptop.id, sid].sort());
      expect(db.sessions.get(phone.id)!.isActive).toBe(false);
      expect(db.sessions.get(sid)).toMatchObject({
        userId: 'user-1',
        userAgent: CHROME_ON_WINDOWS,
        sessionToken: sha256(result.refreshToken),
      });
    });

    it('binds a row it found with a fresh expiry, and applies no limit', async () => {
      const mine = device(1, {
        sessionToken: await token('mine'),
        expiresAt: new Date(Date.now() + MINUTE),
      });
      device(2);
      device(3);
      const before = Date.now();

      await service.refresh('mine');

      expect(mine.expiresAt.getTime()).toBeGreaterThanOrEqual(
        before + 30 * 24 * 60 * MINUTE
      );
      expect(db.client.$transaction).not.toHaveBeenCalled();
      expect(activeIds()).toHaveLength(3);
    });

    it('refuses a device revoked between the look-up and the binding, and keeps no token', async () => {
      const mine = device(1, { sessionToken: await token('mine') });
      db.client.user.findUnique.mockImplementationOnce(async () => {
        mine.isActive = false; // revoked while the account was being read
        return makeUser();
      });

      await expect(service.refresh('mine')).rejects.toBeInstanceOf(
        InvalidTokenError
      );

      expect(usableTokens()).toEqual([]);
      expect(db.client.userSession.create).not.toHaveBeenCalled();
    });

    it('writes no row for an account that may not refresh', async () => {
      await token('unbound');
      db.state.isActive = false;

      await expect(service.refresh('unbound')).rejects.toBeInstanceOf(
        AccountDeactivatedError
      );

      expect(db.client.userSession.create).not.toHaveBeenCalled();
    });

    it.each(['the row', 'the binding', 'the limit'])(
      'of an unbound token fails closed when %s fails: no token, no new device',
      async (what) => {
        const laptop = device(1);
        await token('unbound');
        const failing = {
          'the row': db.client.userSession.create,
          'the binding': db.client.userSession.updateMany,
          'the limit': db.client.$queryRaw,
        }[what as 'the row' | 'the binding' | 'the limit'] as jest.Mock;
        failing.mockRejectedValueOnce(new Error('db failed'));

        await expect(service.refresh('unbound')).rejects.toThrow('db failed');

        expect(usableTokens()).toEqual([]);
        expect(activeIds()).toEqual([laptop.id]);
      }
    );
  });

  describe('the alert names the signed-out devices', () => {
    const options = (): unknown => alerts.alert.mock.calls[0]![3];

    it('at a sign-in that evicted one', async () => {
      device(1);
      device(60, { userAgent: CHROME_ON_WINDOWS });

      await signIn();

      expect(options()).toEqual({
        provider: 'credentials',
        signedOutDevices: ['Chrome on Windows'],
      });
    });

    it('with an empty list when nothing was evicted', async () => {
      await signIn();

      expect(options()).toEqual({
        provider: 'credentials',
        signedOutDevices: [],
      });
    });

    it('at a refresh that counted an unbound token and evicted one', async () => {
      device(1);
      device(60);
      await token('unbound');

      await service.refresh('unbound');

      expect(alerts.alert).toHaveBeenCalledTimes(1);
      expect(options()).toEqual({
        provider: 'credentials',
        signedOutDevices: ['Unknown device'],
      });
    });

    it('not at a refresh that evicted nobody', async () => {
      await token('unbound');
      device(1, { sessionToken: await token('mine') });

      await service.refresh('unbound');
      await service.refresh('mine');

      expect(alerts.alert).not.toHaveBeenCalled();
    });
  });

  // The same table is literal in the monolith's __tests__/lib/security/sign-in-alerts.test.ts.
  it.each([
    [CHROME_ON_WINDOWS, 'Chrome on Windows'],
    [
      'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0',
      'Firefox on Linux',
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      'Chrome on Android',
    ],
    ['Mozilla/5.0 (Windows NT 10.0)', 'Windows'],
    ['Firefox/127.0', 'Firefox'],
    ['curl/8.4.0', 'Unknown device'],
    ['', 'Unknown device'],
    [null, 'Unknown device'],
  ])('names %s as %s', (userAgent, name) => {
    expect(describeDevice(userAgent)).toBe(name);
  });
});
