import {
  BadRequestException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { authenticator } from 'otplib';

import { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';
import * as twoFactorUtil from '../two-factor/two-factor.util';
import {
  createAccountDbFake,
  type AccountDbFake,
} from '../../test/account-db-fake';

jest.mock('../email/email.util', () => ({
  sendTwoFactorEnabledEmail: jest.fn().mockResolvedValue({ success: true }),
  sendTwoFactorDisabledEmail: jest.fn().mockResolvedValue({ success: true }),
}));
jest.mock('../security/geo-location.util', () => ({
  getGeoLocation: jest.fn().mockResolvedValue({
    country: 'Unknown',
    city: 'Unknown',
    region: 'Unknown',
  }),
  formatLocation: jest.fn().mockReturnValue('Unknown location'),
}));

import { AuthService } from './auth.service';
import { TwoFactorRequiredError } from './errors';
import { TwoFactorService } from './two-factor.service';

const TEST_SECRET = 'test-nextauth-secret-value-not-real';

function makeUser(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'user-1',
    email: 'alice@example.com',
    name: 'Alice',
    password: null,
    twoFactorEnabled: false,
    twoFactorSecret: null,
    twoFactorBackupCodes: null,
    twoFactorVerifiedAt: null,
    ...overrides,
  };
}

/**
 * An in-memory stand-in for the Redis the 2FA markers live in: SET ... EX ... NX, EXISTS, INCR,
 * DECR, TTL, EXPIRE, DEL. `failPrefix` makes only the keys that start with it fail.
 */
function makeRedis() {
  const store = new Map<string, { value: string; ttl: number | null }>();
  const state = { down: false, failPrefix: null as string | null };
  const guard = (key: string): void => {
    if (state.down) throw new Error('redis down');
    if (state.failPrefix && key.startsWith(state.failPrefix)) {
      throw new Error('redis failed on this key');
    }
  };
  const client = {
    set: jest.fn(async (key: string, value: string, ...args: unknown[]) => {
      guard(key);
      if (args.includes('NX') && store.has(key)) return null;
      store.set(key, {
        value,
        ttl: args[0] === 'EX' ? (args[1] as number) : null,
      });
      return 'OK';
    }),
    exists: jest.fn(async (key: string) => {
      guard(key);
      return store.has(key) ? 1 : 0;
    }),
    incr: jest.fn(async (key: string) => {
      guard(key);
      const next = Number(store.get(key)?.value ?? '0') + 1;
      store.set(key, {
        value: String(next),
        ttl: store.get(key)?.ttl ?? null,
      });
      return next;
    }),
    expire: jest.fn(async (key: string, ttl: number) => {
      guard(key);
      const entry = store.get(key);
      if (entry) entry.ttl = ttl;
      return entry ? 1 : 0;
    }),
    decr: jest.fn(async (key: string) => {
      guard(key);
      const next = Number(store.get(key)?.value ?? '0') - 1;
      store.set(key, {
        value: String(next),
        ttl: store.get(key)?.ttl ?? null,
      });
      return next;
    }),
    ttl: jest.fn(async (key: string) => {
      guard(key);
      const entry = store.get(key);
      if (!entry) return -2;
      return entry.ttl ?? -1;
    }),
    del: jest.fn(async (...keys: string[]) => {
      let removed = 0;
      for (const key of keys) {
        guard(key);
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

/** A token as the monolith's or this service's password step mints it (the contract's literals). */
function twoFactorToken(
  purpose: string,
  overrides: {
    payload?: Record<string, unknown>;
    options?: jwt.SignOptions;
  } = {}
): string {
  return jwt.sign(
    {
      purpose,
      email: 'alice@example.com',
      jti: 'chal-1',
      ...overrides.payload,
    },
    TEST_SECRET,
    {
      algorithm: 'HS256',
      issuer: 'davintrade-2fa',
      subject: 'user-1',
      expiresIn: 300,
      ...overrides.options,
    }
  );
}

describe('TwoFactorService', () => {
  const originalSecret = process.env['NEXTAUTH_SECRET'];
  const originalEncryptionKey = process.env['TWO_FACTOR_ENCRYPTION_KEY'];

  let prisma: {
    user: { findUnique: jest.Mock; update: jest.Mock; updateMany: jest.Mock };
    securityAlert: { create: jest.Mock };
    refreshToken: { deleteMany: jest.Mock };
    userSession: { updateMany: jest.Mock };
    $transaction: jest.Mock;
  };
  let redis: ReturnType<typeof makeRedis>;
  let service: TwoFactorService;

  beforeEach(() => {
    process.env['NEXTAUTH_SECRET'] = TEST_SECRET;
    process.env['TWO_FACTOR_ENCRYPTION_KEY'] = 'test-encryption-key-not-real';
    prisma = {
      user: {
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      securityAlert: { create: jest.fn().mockResolvedValue({}) },
      refreshToken: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      userSession: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      // CODE-02B: enabling and disabling 2FA commit together with the session-version bump; the
      // callback gets the same delegates as its client (the atomicity itself is shown at the end).
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation(
      async (callback: (tx: typeof prisma) => Promise<unknown>) =>
        callback(prisma)
    );
    redis = makeRedis();
    service = new TwoFactorService(
      prisma as unknown as PrismaService,
      redis.service
    );
  });

  afterAll(() => {
    process.env['NEXTAUTH_SECRET'] = originalSecret;
    process.env['TWO_FACTOR_ENCRYPTION_KEY'] = originalEncryptionKey;
  });

  describe('setup', () => {
    it('rejects when 2FA is already enabled', async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ twoFactorEnabled: true })
      );
      await expect(service.setup('user-1')).rejects.toThrow(
        BadRequestException
      );
    });

    it('generates and stores an encrypted secret without enabling 2FA yet', async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser());
      const result = await service.setup('user-1');

      expect(result.success).toBe(true);
      expect(result.secret).toEqual(expect.any(String));
      expect(result.qrCode).toMatch(/^data:image\/png;base64,/);

      const updateArgs = prisma.user.update.mock.calls[0][0];
      expect(updateArgs.data.twoFactorSecret).toEqual(expect.any(String));
      expect(updateArgs.data.twoFactorSecret).not.toBe(result.secret);
      expect(updateArgs.data.twoFactorEnabled).toBeUndefined();
    });

    // F58 (DECISION-LOG.md): resolveUserId's email fallback.
    it('falls back to an email lookup when the id lookup misses', async () => {
      prisma.user.findUnique
        .mockResolvedValueOnce(null) // resolveUserId's id lookup
        .mockResolvedValueOnce({ id: 'user-1' }) // resolveUserId's email lookup
        .mockResolvedValueOnce(makeUser()); // setup()'s own lookup

      const result = await service.setup('user-1', 'alice@example.com');
      expect(result.success).toBe(true);
      expect(prisma.user.findUnique).toHaveBeenNthCalledWith(2, {
        where: { email: 'alice@example.com' },
        select: { id: true },
      });
    });

    it('throws NotFoundException when both id and email lookups miss', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(
        service.setup('user-1', 'nobody@example.com')
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('verifySetup', () => {
    it('rejects an invalid TOTP code', async () => {
      const encrypted = twoFactorUtil.encryptSecret(
        twoFactorUtil.generateTOTPSecret()
      );
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ twoFactorSecret: encrypted })
      );
      await expect(service.verifySetup('user-1', '000000')).rejects.toThrow(
        BadRequestException
      );
    });

    it('enables 2FA and returns backup codes for a valid code', async () => {
      const secret = twoFactorUtil.generateTOTPSecret();
      const encrypted = twoFactorUtil.encryptSecret(secret);
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ twoFactorSecret: encrypted })
      );
      const validCode = authenticator.generate(secret);

      const result = await service.verifySetup('user-1', validCode, {
        ipAddress: '127.0.0.1',
      });

      expect(result.success).toBe(true);
      expect(result.backupCodes).toHaveLength(10);
      const updateArgs = prisma.user.update.mock.calls[0][0];
      expect(updateArgs.data.twoFactorEnabled).toBe(true);
      expect(updateArgs.data.twoFactorVerifiedAt).toBeInstanceOf(Date);
      expect(prisma.securityAlert.create).toHaveBeenCalled();
    });
  });

  describe('verify (login-time, unauthenticated)', () => {
    /** A user with 2FA on, and a code that is right at this moment. */
    function enrolledUser(extra: Record<string, unknown> = {}) {
      const secret = twoFactorUtil.generateTOTPSecret();
      const user = makeUser({
        twoFactorEnabled: true,
        twoFactorSecret: twoFactorUtil.encryptSecret(secret),
        ...extra,
      });
      return { user, validCode: () => authenticator.generate(secret) };
    }

    it('rejects an invalid/expired temp token', async () => {
      await expect(service.verify('123456', 'not-a-jwt')).rejects.toThrow(
        UnauthorizedException
      );
    });

    it('rejects when the user has no 2FA enabled', async () => {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({ twoFactorEnabled: false })
      );
      await expect(
        service.verify('123456', twoFactorToken('2fa_challenge'))
      ).rejects.toThrow(BadRequestException);
    });

    it('verifies a valid TOTP code and returns a completion for that challenge', async () => {
      const { user, validCode } = enrolledUser();
      prisma.user.findUnique.mockResolvedValue(user);

      const result = await service.verify(
        validCode(),
        twoFactorToken('2fa_challenge')
      );

      expect(result).toMatchObject({
        success: true,
        verified: true,
        method: 'totp',
      });
      const completion = jwt.verify(
        (result as { completionToken: string }).completionToken,
        TEST_SECRET,
        { algorithms: ['HS256'], issuer: 'davintrade-2fa' }
      ) as jwt.JwtPayload;
      expect(completion['purpose']).toBe('2fa_verified');
      expect(completion.sub).toBe('user-1');
      expect(completion['chal']).toBe('chal-1');
      expect((completion.exp ?? 0) - (completion.iat ?? 0)).toBe(60);
      expect(redis.store.get('2fa:used:chal-1')?.ttl).toBe(300);
    });

    it('verifies a valid backup code, marks it used and returns a completion', async () => {
      const secret = twoFactorUtil.generateTOTPSecret();
      const encrypted = twoFactorUtil.encryptSecret(secret);
      const { plainCodes, hashedCodes } =
        await twoFactorUtil.generateBackupCodes();
      prisma.user.findUnique.mockResolvedValue(
        makeUser({
          twoFactorEnabled: true,
          twoFactorSecret: encrypted,
          twoFactorBackupCodes: JSON.stringify(hashedCodes),
        })
      );

      const result = await service.verify(
        plainCodes[0]!,
        twoFactorToken('2fa_challenge')
      );
      expect(result.method).toBe('backup_code');
      expect(
        (result as { remainingBackupCodes: number }).remainingBackupCodes
      ).toBe(9);
      expect(result).toHaveProperty('completionToken');

      const updateArgs = prisma.user.update.mock.calls[0][0];
      const storedCodes: string[] = JSON.parse(
        updateArgs.data.twoFactorBackupCodes
      );
      expect(storedCodes[0]).toBe('');
    });

    it('spends the challenge: the same one a second time is a 401', async () => {
      const { user, validCode } = enrolledUser();
      prisma.user.findUnique.mockResolvedValue(user);
      const challenge = twoFactorToken('2fa_challenge');
      await service.verify(validCode(), challenge);

      await expect(
        service.verify(validCode(), challenge)
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('a wrong code is a 400 with no completion, and the challenge stays usable', async () => {
      const { user, validCode } = enrolledUser();
      prisma.user.findUnique.mockResolvedValue(user);
      const challenge = twoFactorToken('2fa_challenge');

      await expect(service.verify('000000', challenge)).rejects.toThrow(
        BadRequestException
      );
      expect(redis.store.has('2fa:totp:user-1:000000')).toBe(false);

      await expect(
        service.verify(validCode(), challenge)
      ).resolves.toHaveProperty('completionToken');
    });

    it('the 6th attempt is a 429 and burns the challenge, even if the code is then right', async () => {
      const { user, validCode } = enrolledUser();
      prisma.user.findUnique.mockResolvedValue(user);
      const challenge = twoFactorToken('2fa_challenge');

      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await expect(service.verify('000000', challenge)).rejects.toThrow(
          BadRequestException
        );
      }
      expect(redis.store.get('2fa:attempts:chal-1')?.value).toBe('5');
      expect(redis.store.get('2fa:attempts:chal-1')?.ttl).toBe(300);

      const sixth = await service
        .verify('000000', challenge)
        .catch((error: unknown) => error);
      expect(sixth).toBeInstanceOf(HttpException);
      expect((sixth as HttpException).getStatus()).toBe(429);
      expect((sixth as HttpException).message).toBe(
        'Too many attempts. Please log in again.'
      );
      expect((sixth as HttpException).getResponse()).toEqual({
        error: 'Too many attempts. Please log in again.',
        message: 'Too many attempts. Please log in again.',
        reason: 'CHALLENGE_EXPIRED',
      });
      expect(redis.store.has('2fa:used:chal-1')).toBe(true);

      await expect(
        service.verify(validCode(), challenge)
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('the 5th attempt can still succeed', async () => {
      const { user, validCode } = enrolledUser();
      prisma.user.findUnique.mockResolvedValue(user);
      const challenge = twoFactorToken('2fa_challenge');
      for (let attempt = 1; attempt < 5; attempt += 1) {
        await expect(service.verify('000000', challenge)).rejects.toThrow(
          BadRequestException
        );
      }

      await expect(
        service.verify(validCode(), challenge)
      ).resolves.toHaveProperty('completionToken');
    });

    it('refuses a completion presented as the challenge (401), without touching the user', async () => {
      await expect(
        service.verify(
          '123456',
          twoFactorToken('2fa_verified', { payload: { chal: 'x' } })
        )
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    it('refuses a 2fa_verification token of an earlier version', async () => {
      const oldToken = jwt.sign(
        {
          userId: 'user-1',
          email: 'alice@example.com',
          purpose: '2fa_verification',
        },
        TEST_SECRET,
        { expiresIn: '5m' }
      );

      await expect(service.verify('123456', oldToken)).rejects.toBeInstanceOf(
        UnauthorizedException
      );
    });

    it('refuses any other JWT signed with the secret (no purpose, no jti)', async () => {
      const other = jwt.sign({ userId: 'user-1' }, TEST_SECRET, {
        expiresIn: '5m',
      });

      await expect(service.verify('123456', other)).rejects.toBeInstanceOf(
        UnauthorizedException
      );
    });

    it('accepts one TOTP code once: the same code on a second challenge is a 400', async () => {
      const { user, validCode } = enrolledUser();
      prisma.user.findUnique.mockResolvedValue(user);
      const code = validCode();

      await service.verify(
        code,
        twoFactorToken('2fa_challenge', { payload: { jti: 'chal-a' } })
      );
      await expect(
        service.verify(
          code,
          twoFactorToken('2fa_challenge', { payload: { jti: 'chal-b' } })
        )
      ).rejects.toThrow(BadRequestException);
      expect(redis.store.get(`2fa:totp:user-1:${code}`)?.ttl).toBe(90);
    });

    it('a concurrent request that spends the challenge first wins: this one is a 401', async () => {
      const { user, validCode } = enrolledUser();
      prisma.user.findUnique.mockImplementation(async () => {
        redis.store.set('2fa:used:chal-1', { value: '1', ttl: 300 });
        return user;
      });
      // isConsumed has already passed by the time the user is read.
      redis.client.exists.mockImplementationOnce(async () => 0);

      await expect(
        service.verify(validCode(), twoFactorToken('2fa_challenge'))
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('Redis down: 503, and the code is never checked', async () => {
      const { user, validCode } = enrolledUser();
      prisma.user.findUnique.mockResolvedValue(user);
      redis.state.down = true;

      const error = await service
        .verify(validCode(), twoFactorToken('2fa_challenge'))
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ServiceUnavailableException);
      expect((error as ServiceUnavailableException).message).toBe(
        'Verification is temporarily unavailable. Please try again.'
      );
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('Redis failing at the used-marker after a right code: 503 and no completion', async () => {
      const { user, validCode } = enrolledUser();
      prisma.user.findUnique.mockResolvedValue(user);
      redis.state.failPrefix = '2fa:used:';
      redis.client.exists.mockImplementationOnce(async () => 0);

      await expect(
        service.verify(validCode(), twoFactorToken('2fa_challenge'))
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
    });

    it('a missing NEXTAUTH_SECRET is a 401', async () => {
      const challenge = twoFactorToken('2fa_challenge');
      delete process.env['NEXTAUTH_SECRET'];

      await expect(service.verify('123456', challenge)).rejects.toBeInstanceOf(
        UnauthorizedException
      );
    });

    // ── WS-8b: the budget of wrong codes of one USER, across challenges ───────

    describe('per-user budget of wrong codes (WS-8b)', () => {
      const FAILURES = '2fa:fail:user-1';
      const TOO_MANY = 'Too many attempts. Please log in again.';

      function challenge(jti: string): string {
        return twoFactorToken('2fa_challenge', { payload: { jti } });
      }

      /** `count` wrong codes against one challenge; every one must be a plain 400. */
      async function wrongCodes(
        jti: string,
        count: number,
        code = '000000'
      ): Promise<void> {
        const token = challenge(jti);
        for (let attempt = 1; attempt <= count; attempt += 1) {
          await expect(service.verify(code, token)).rejects.toThrow(
            BadRequestException
          );
        }
      }

      /** A user with 2FA on, a right TOTP code and one right backup code. */
      async function enrolled() {
        const { user, validCode } = enrolledUser({
          twoFactorBackupCodes: JSON.stringify([
            await bcrypt.hash('abcd-1234', 4),
          ]),
        });
        prisma.user.findUnique.mockResolvedValue(user);
        return { validCode };
      }

      it('10 wrong codes across 3 challenges, then the 11th on a new one is a 429 that burns it', async () => {
        const { validCode } = await enrolled();
        await wrongCodes('c1', 4);
        await wrongCodes('c2', 4);
        await wrongCodes('c3', 2);

        const eleventh = await service
          .verify(validCode(), challenge('c4'))
          .catch((e: unknown) => e);

        expect(eleventh).toBeInstanceOf(HttpException);
        expect((eleventh as HttpException).getStatus()).toBe(429);
        expect((eleventh as HttpException).getResponse()).toEqual({
          error: TOO_MANY,
          message: TOO_MANY,
          reason: 'USER_COOLDOWN',
          retryAfterSeconds: 900,
        });
        expect(redis.store.has('2fa:used:c4')).toBe(true);
        expect(redis.store.get(FAILURES)).toEqual({ value: '11', ttl: 900 });
        // The burned challenge stays dead even if the budget comes back.
        redis.store.delete(FAILURES);
        await expect(
          service.verify(validCode(), challenge('c4'))
        ).rejects.toBeInstanceOf(UnauthorizedException);
      });

      it('wrong backup codes and wrong TOTP codes share the budget, and a blocked request spends nothing', async () => {
        await enrolled();
        await wrongCodes('c1', 4);
        await wrongCodes('c2', 4, 'ffff-9999');
        await wrongCodes('c3', 2);

        const eleventh = await service
          .verify('abcd-1234', challenge('c4'))
          .catch((e: unknown) => e);

        expect((eleventh as HttpException).getStatus()).toBe(429);
        expect(prisma.user.update).not.toHaveBeenCalled();
      });

      it('a right TOTP code on attempt 10 succeeds and forgets the failures', async () => {
        const { validCode } = await enrolled();
        await wrongCodes('c1', 5);
        await wrongCodes('c2', 4);
        expect(redis.store.get(FAILURES)?.value).toBe('9');

        await expect(
          service.verify(validCode(), challenge('c3'))
        ).resolves.toHaveProperty('completionToken');

        expect(redis.store.has(FAILURES)).toBe(false);
        await wrongCodes('c4', 1);
        expect(redis.store.get(FAILURES)?.value).toBe('1');
      });

      it('a right backup code on attempt 10 succeeds and forgets the failures', async () => {
        await enrolled();
        await wrongCodes('c1', 5);
        await wrongCodes('c2', 4);
        expect(redis.store.get(FAILURES)?.value).toBe('9');

        await expect(
          service.verify('abcd-1234', challenge('c3'))
        ).resolves.toMatchObject({ method: 'backup_code' });

        expect(redis.store.has(FAILURES)).toBe(false);
      });

      it('a code already used (TOTP replay) is refused, counted and clears nothing', async () => {
        const { validCode } = await enrolled();
        const code = validCode();
        await service.verify(code, challenge('c1'));

        await expect(service.verify(code, challenge('c2'))).rejects.toThrow(
          BadRequestException
        );

        expect(redis.store.get(FAILURES)).toEqual({ value: '1', ttl: 900 });
      });

      it('a right code that loses the race for its challenge clears nothing', async () => {
        const { validCode } = await enrolled();
        redis.store.set(FAILURES, { value: '3', ttl: 500 });
        redis.store.set('2fa:used:c1', { value: '1', ttl: 300 });
        // Spent between the first look and the spend.
        redis.client.exists.mockImplementationOnce(async () => 0);

        await expect(
          service.verify(validCode(), challenge('c1'))
        ).rejects.toBeInstanceOf(UnauthorizedException);

        expect(redis.store.get(FAILURES)).toEqual({ value: '4', ttl: 500 });
      });

      it('a right backup code that loses the race for its challenge clears nothing', async () => {
        await enrolled();
        redis.store.set(FAILURES, { value: '3', ttl: 500 });
        redis.store.set('2fa:used:c1', { value: '1', ttl: 300 });
        redis.client.exists.mockImplementationOnce(async () => 0);

        await expect(
          service.verify('abcd-1234', challenge('c1'))
        ).rejects.toBeInstanceOf(UnauthorizedException);

        expect(redis.store.get(FAILURES)).toEqual({ value: '4', ttl: 500 });
      });

      it('a request with no usable challenge neither counts against the user nor clears', async () => {
        const { validCode } = await enrolled();
        redis.store.set(FAILURES, { value: '3', ttl: 500 });
        redis.store.set('2fa:used:spent', { value: '1', ttl: 300 });
        redis.store.set('2fa:attempts:worn', { value: '5', ttl: 300 });

        await expect(service.verify(validCode(), 'not-a-jwt')).rejects.toThrow(
          UnauthorizedException
        );
        await expect(
          service.verify(validCode(), challenge('spent'))
        ).rejects.toThrow(UnauthorizedException);
        await expect(
          service.verify(validCode(), challenge('worn'))
        ).rejects.toThrow(HttpException);

        expect(redis.store.get(FAILURES)).toEqual({ value: '3', ttl: 500 });
      });

      it('creates no counter for a user that does not exist or has 2FA off', async () => {
        prisma.user.findUnique.mockResolvedValue(null);
        await expect(
          service.verify('123456', challenge('c1'))
        ).rejects.toBeInstanceOf(NotFoundException);
        prisma.user.findUnique.mockResolvedValue(
          makeUser({ twoFactorEnabled: false })
        );
        await expect(
          service.verify('123456', challenge('c2'))
        ).rejects.toBeInstanceOf(BadRequestException);
        prisma.user.findUnique.mockResolvedValue(
          makeUser({ twoFactorEnabled: true, twoFactorSecret: null })
        );
        await expect(
          service.verify('123456', challenge('c3'))
        ).rejects.toBeInstanceOf(BadRequestException);

        expect(redis.store.has(FAILURES)).toBe(false);
      });

      it('counts against the resolved account when the id lookup misses (F58)', async () => {
        const { user } = enrolledUser({ id: 'user-real' });
        prisma.user.findUnique
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'user-real' })
          .mockResolvedValueOnce(user);

        await expect(service.verify('000000', challenge('c1'))).rejects.toThrow(
          BadRequestException
        );

        expect(redis.store.get('2fa:fail:user-real')?.value).toBe('1');
        expect(redis.store.has(FAILURES)).toBe(false);
      });

      it('Redis failing on the budget: 503, the code is never checked and nothing is written', async () => {
        const { validCode } = await enrolled();
        redis.state.failPrefix = '2fa:fail:';

        await expect(
          service.verify('abcd-1234', challenge('c1'))
        ).rejects.toBeInstanceOf(ServiceUnavailableException);
        await expect(
          service.verify(validCode(), challenge('c2'))
        ).rejects.toBeInstanceOf(ServiceUnavailableException);

        expect(prisma.user.update).not.toHaveBeenCalled();
        expect(
          redis.client.set.mock.calls.filter(([key]) =>
            key.startsWith('2fa:totp:')
          )
        ).toEqual([]);
      });

      it('Redis failing while the failures are forgotten: 503 and no completion', async () => {
        const { validCode } = await enrolled();
        redis.client.del.mockRejectedValueOnce(new Error('redis down'));

        await expect(
          service.verify(validCode(), challenge('c1'))
        ).rejects.toBeInstanceOf(ServiceUnavailableException);
      });

      it('a right password gives no budget back: the password step leaves the counter alone', async () => {
        const secret = twoFactorUtil.generateTOTPSecret();
        prisma.user.findUnique.mockResolvedValue(
          makeUser({
            password: await bcrypt.hash('correct-password', 4),
            isActive: true,
            emailVerified: new Date('2026-01-01'),
            twoFactorEnabled: true,
            twoFactorSecret: twoFactorUtil.encryptSecret(secret),
          })
        );
        redis.store.set(FAILURES, { value: '10', ttl: 900 });
        const authService = new AuthService(
          prisma as unknown as PrismaService,
          {} as never,
          redis.service
        );

        const signIn = await authService
          .login('alice@example.com', 'correct-password')
          .catch((e: unknown) => e);

        expect(signIn).toBeInstanceOf(TwoFactorRequiredError);
        expect(redis.store.get(FAILURES)).toEqual({ value: '10', ttl: 900 });
        // The fresh challenge that sign-in gave is refused all the same.
        const refused = await service
          .verify(
            authenticator.generate(secret),
            (signIn as TwoFactorRequiredError).twoFactorToken
          )
          .catch((e: unknown) => e);
        expect(refused).toBeInstanceOf(HttpException);
        expect((refused as HttpException).getStatus()).toBe(429);
      });
    });
  });

  describe('disable', () => {
    it('rejects an incorrect password', async () => {
      const hashed = await bcrypt.hash('correct-password', 10);
      prisma.user.findUnique.mockResolvedValue(
        makeUser({
          twoFactorEnabled: true,
          twoFactorSecret: twoFactorUtil.encryptSecret(
            twoFactorUtil.generateTOTPSecret()
          ),
          password: hashed,
        })
      );
      await expect(
        service.disable('user-1', 'wrong-password', '123456')
      ).rejects.toThrow(UnauthorizedException);
    });

    it('disables 2FA and clears all related fields on success', async () => {
      const secret = twoFactorUtil.generateTOTPSecret();
      const encrypted = twoFactorUtil.encryptSecret(secret);
      const hashed = await bcrypt.hash('correct-password', 10);
      prisma.user.findUnique.mockResolvedValue(
        makeUser({
          twoFactorEnabled: true,
          twoFactorSecret: encrypted,
          password: hashed,
        })
      );
      const validCode = authenticator.generate(secret);

      const result = await service.disable(
        'user-1',
        'correct-password',
        validCode,
        { ipAddress: '127.0.0.1' }
      );

      expect(result.success).toBe(true);
      const updateArgs = prisma.user.update.mock.calls[0][0];
      expect(updateArgs.data).toEqual({
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorBackupCodes: null,
        twoFactorVerifiedAt: null,
      });
      expect(prisma.securityAlert.create).toHaveBeenCalled();
    });
  });

  // ── The budget of one USER's attempts to switch 2FA off (WS-8b Deviation 8(d)) ──

  describe('disable: per-user attempt budget', () => {
    const KEY = '2fa:disable:fail:user-1';
    const BLOCKED = 'Too many failed attempts. Please try again later.';
    const UNAVAILABLE =
      'Service temporarily unavailable. Please try again later.';
    let secret: string;
    let passwordHash: string;

    beforeAll(async () => {
      passwordHash = await bcrypt.hash('correct-password', 4);
    });

    afterEach(() => jest.restoreAllMocks());

    function enrolled(overrides: Record<string, unknown> = {}): void {
      secret = twoFactorUtil.generateTOTPSecret();
      prisma.user.findUnique.mockResolvedValue(
        makeUser({
          twoFactorEnabled: true,
          twoFactorSecret: twoFactorUtil.encryptSecret(secret),
          password: passwordHash,
          ...overrides,
        })
      );
    }

    /** What the call threw, as status and body; 200 when it switched 2FA off. */
    async function disable(
      password = 'correct-password',
      code = authenticator.generate(secret)
    ): Promise<{ status: number; body: unknown; retryAfter?: number }> {
      try {
        await service.disable('user-1', password, code);
        return { status: 200, body: null };
      } catch (error) {
        const http = error as HttpException & { retryAfterSeconds?: number };
        return {
          status: http.getStatus(),
          body: http.getResponse(),
          retryAfter: http.retryAfterSeconds,
        };
      }
    }

    const wrongPassword = () => disable('wrong-password');
    // Seven digits never match a six digit code.
    const wrongCode = () => disable('correct-password', '0000000');

    async function times(
      count: number,
      attempt: () => Promise<{ status: number }>
    ): Promise<number[]> {
      const statuses: number[] = [];
      for (let i = 0; i < count; i += 1) {
        statuses.push((await attempt()).status);
      }
      return statuses;
    }

    it.each([
      ['wrong passwords', wrongPassword, 401],
      ['wrong codes', wrongCode, 400],
    ])(
      'answers 5 %s as before, then 429 with the seconds left',
      async (_label, attempt, status) => {
        enrolled();

        expect(await times(5, attempt)).toEqual(Array(5).fill(status));

        expect(await attempt()).toEqual({
          status: 429,
          body: { error: BLOCKED, message: BLOCKED },
          retryAfter: 900,
        });
      }
    );

    it('spends one budget on passwords and codes together', async () => {
      enrolled();
      await times(3, wrongPassword);
      await times(2, wrongCode);

      expect((await wrongPassword()).status).toBe(429);
    });

    it('refuses a right password and code once blocked, without looking at them', async () => {
      enrolled();
      await times(5, wrongPassword);
      const compare = jest.spyOn(bcrypt, 'compare');
      const totp = jest.spyOn(twoFactorUtil, 'verifyTOTP');

      expect((await disable()).status).toBe(429);
      expect(compare).not.toHaveBeenCalled();
      expect(totp).not.toHaveBeenCalled();
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('counts before it checks, so a parallel burst gets 5 looks at the password', async () => {
      enrolled();
      const compare = jest.spyOn(bcrypt, 'compare');

      const statuses = (
        await Promise.all(Array.from({ length: 8 }, () => wrongPassword()))
      ).map((result) => result.status);

      expect(statuses.filter((s) => s === 401)).toHaveLength(5);
      expect(statuses.filter((s) => s === 429)).toHaveLength(3);
      expect(compare).toHaveBeenCalledTimes(5);
    });

    it('starts a 15 minute window on the first attempt and does not extend it', async () => {
      enrolled();
      await times(3, wrongPassword);

      expect(redis.store.get(KEY)).toEqual({ value: '3', ttl: 900 });
      expect(redis.client.expire).toHaveBeenCalledTimes(1);
    });

    it('gives a counter that lost its lifetime a new one, so it cannot lock for good', async () => {
      enrolled();
      redis.store.set(KEY, { value: '9', ttl: null });

      expect(await disable()).toMatchObject({ status: 429, retryAfter: 900 });
      expect(redis.store.get(KEY)?.ttl).toBe(900);
    });

    it.each([
      [37, 37],
      [0, 1],
    ])(
      'says how long is left of the window (ttl %s gives %s)',
      async (ttl, retryAfter) => {
        enrolled();
        redis.store.set(KEY, { value: '5', ttl });

        expect(await disable()).toMatchObject({ status: 429, retryAfter });
      }
    );

    it('clears the budget when 2FA is switched off', async () => {
      enrolled();
      await times(4, wrongPassword);

      expect((await disable()).status).toBe(200);
      expect(redis.store.has(KEY)).toBe(false);
      expect(prisma.user.update).toHaveBeenCalledTimes(1);
    });

    it('is separate from the sign-in budget of wrong codes, both ways', async () => {
      enrolled();
      redis.store.set('2fa:fail:user-1', { value: '10', ttl: 900 });

      expect((await wrongPassword()).status).toBe(401);
      await times(5, wrongPassword);

      expect(redis.store.get('2fa:fail:user-1')).toEqual({
        value: '10',
        ttl: 900,
      });
    });

    it('is one budget per user', async () => {
      enrolled();
      await times(6, wrongPassword);
      enrolled({ id: 'user-2' });

      await expect(
        service.disable('user-2', 'wrong-password', '0000000')
      ).rejects.toThrow(UnauthorizedException);
    });

    it.each([
      ['2FA already off', { twoFactorEnabled: false }, 400],
      ['an OAuth-only account', { password: null }, 400],
      ['no stored secret', { twoFactorSecret: null }, 500],
      ['a secret that does not decrypt', { twoFactorSecret: 'garbage' }, 500],
    ])('spends nothing for %s', async (_label, overrides, status) => {
      enrolled(overrides);

      expect((await disable('correct-password', '0000000')).status).toBe(
        status
      );
      expect(redis.client.incr).not.toHaveBeenCalled();
    });

    it('answers 503 without looking at the password or the code when Redis is down', async () => {
      enrolled();
      redis.state.down = true;
      const compare = jest.spyOn(bcrypt, 'compare');
      const totp = jest.spyOn(twoFactorUtil, 'verifyTOTP');

      expect(await disable()).toMatchObject({
        status: 503,
        body: { error: UNAVAILABLE, message: UNAVAILABLE },
      });
      expect(compare).not.toHaveBeenCalled();
      expect(totp).not.toHaveBeenCalled();
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('keeps 2FA on when the budget cannot be cleared', async () => {
      enrolled();
      redis.client.del.mockRejectedValueOnce(new Error('redis down'));

      expect((await disable()).status).toBe(503);
      expect(prisma.user.update).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  // ── The budget of one USER's failed passwords when replacing the backup codes ──

  describe('regenerateBackupCodes: per-user failed-password budget', () => {
    const KEY = '2fa:backup-codes:fail:user-1';
    const BLOCKED = 'Too many failed attempts. Please try again later.';
    const UNAVAILABLE =
      'Service temporarily unavailable. Please try again later.';
    let passwordHash: string;

    beforeAll(async () => {
      passwordHash = await bcrypt.hash('correct-password', 4);
    });

    afterEach(() => jest.restoreAllMocks());

    function enrolled(overrides: Record<string, unknown> = {}): void {
      prisma.user.findUnique.mockResolvedValue(
        makeUser({
          twoFactorEnabled: true,
          password: passwordHash,
          ...overrides,
        })
      );
    }

    /** What the call threw, as status and body; 200 when it replaced the codes. */
    async function regenerate(
      password = 'correct-password'
    ): Promise<{ status: number; body: unknown; retryAfter?: number }> {
      try {
        await service.regenerateBackupCodes('user-1', password);
        return { status: 200, body: null };
      } catch (error) {
        const http = error as HttpException & { retryAfterSeconds?: number };
        return {
          status: http.getStatus(),
          body: http.getResponse(),
          retryAfter: http.retryAfterSeconds,
        };
      }
    }

    const wrongPassword = () => regenerate('wrong-password');

    async function times(
      count: number,
      attempt: () => Promise<{ status: number }>
    ): Promise<number[]> {
      const statuses: number[] = [];
      for (let i = 0; i < count; i += 1) {
        statuses.push((await attempt()).status);
      }
      return statuses;
    }

    it('answers 5 wrong passwords with 401, then 429 with the seconds left', async () => {
      enrolled();

      expect(await times(5, wrongPassword)).toEqual(Array(5).fill(401));

      expect(await wrongPassword()).toEqual({
        status: 429,
        body: { error: BLOCKED, message: BLOCKED },
        retryAfter: 900,
      });
    });

    it('refuses the right password once blocked, without looking at it', async () => {
      enrolled();
      await times(5, wrongPassword);
      const compare = jest.spyOn(bcrypt, 'compare');
      const generate = jest.spyOn(twoFactorUtil, 'generateBackupCodes');

      expect((await regenerate()).status).toBe(429);
      expect(compare).not.toHaveBeenCalled();
      expect(generate).not.toHaveBeenCalled();
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('counts before it checks, so a parallel burst gets 5 looks at the password', async () => {
      enrolled();
      const compare = jest.spyOn(bcrypt, 'compare');

      const statuses = (
        await Promise.all(Array.from({ length: 8 }, () => wrongPassword()))
      ).map((result) => result.status);

      expect(statuses.filter((s) => s === 401)).toHaveLength(5);
      expect(statuses.filter((s) => s === 429)).toHaveLength(3);
      expect(compare).toHaveBeenCalledTimes(5);
    });

    it('starts a 15 minute window on the first attempt and does not extend it', async () => {
      enrolled();
      await times(3, wrongPassword);

      expect(redis.store.get(KEY)).toEqual({ value: '3', ttl: 900 });
      expect(redis.client.expire).toHaveBeenCalledTimes(1);
    });

    it('gives a counter that lost its lifetime a new one, so it cannot lock for good', async () => {
      enrolled();
      redis.store.set(KEY, { value: '9', ttl: null });

      expect(await regenerate()).toMatchObject({
        status: 429,
        retryAfter: 900,
      });
      expect(redis.store.get(KEY)?.ttl).toBe(900);
    });

    it.each([
      [37, 37],
      [0, 1],
    ])(
      'says how long is left of the window (ttl %s gives %s)',
      async (ttl, retryAfter) => {
        enrolled();
        redis.store.set(KEY, { value: '5', ttl });

        expect(await regenerate()).toMatchObject({ status: 429, retryAfter });
      }
    );

    it('clears the budget BEFORE it replaces the codes', async () => {
      enrolled();
      await times(4, wrongPassword);
      const generate = jest.spyOn(twoFactorUtil, 'generateBackupCodes');

      expect((await regenerate()).status).toBe(200);
      expect(redis.store.has(KEY)).toBe(false);
      expect(prisma.user.update).toHaveBeenCalledTimes(1);
      expect(redis.client.del.mock.invocationCallOrder[0]).toBeLessThan(
        generate.mock.invocationCallOrder[0]!
      );
      expect((await wrongPassword()).status).toBe(401);
    });

    it('is separate from the sign-in and switch-off budgets, both ways', async () => {
      enrolled();
      redis.store.set('2fa:fail:user-1', { value: '10', ttl: 900 });
      redis.store.set('2fa:disable:fail:user-1', { value: '5', ttl: 900 });

      expect((await wrongPassword()).status).toBe(401);
      expect((await regenerate()).status).toBe(200);

      expect(redis.store.get('2fa:fail:user-1')?.value).toBe('10');
      expect(redis.store.get('2fa:disable:fail:user-1')?.value).toBe('5');
    });

    it('is one budget per user', async () => {
      enrolled();
      await times(6, wrongPassword);
      enrolled({ id: 'user-2' });

      await expect(
        service.regenerateBackupCodes('user-2', 'wrong-password')
      ).rejects.toThrow(UnauthorizedException);
    });

    it.each([
      ['2FA not enabled', { twoFactorEnabled: false }],
      ['an OAuth-only account', { password: null }],
    ])('spends nothing for %s', async (_label, overrides) => {
      enrolled(overrides);

      expect((await regenerate()).status).toBe(400);
      expect(redis.client.incr).not.toHaveBeenCalled();
    });

    it('spends nothing for a user that does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      expect((await regenerate()).status).toBe(404);
      expect(redis.client.incr).not.toHaveBeenCalled();
    });

    it('answers 503 without looking at the password when Redis is down', async () => {
      enrolled();
      redis.state.down = true;
      const compare = jest.spyOn(bcrypt, 'compare');

      expect(await regenerate()).toMatchObject({
        status: 503,
        body: { error: UNAVAILABLE, message: UNAVAILABLE },
      });
      expect(compare).not.toHaveBeenCalled();
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('keeps the old codes when the budget cannot be cleared', async () => {
      enrolled();
      redis.client.del.mockRejectedValueOnce(new Error('redis down'));
      const generate = jest.spyOn(twoFactorUtil, 'generateBackupCodes');

      expect(await regenerate()).toMatchObject({
        status: 503,
        body: { error: UNAVAILABLE, message: UNAVAILABLE },
      });
      expect(generate).not.toHaveBeenCalled();
      expect(prisma.user.update).not.toHaveBeenCalled();
    });
  });

  describe('getStatus / getBackupCodesStatus', () => {
    it('getStatus throws NotFoundException for a missing user', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(service.getStatus('missing')).rejects.toThrow(
        NotFoundException
      );
    });

    it('getBackupCodesStatus counts only unused codes', async () => {
      const codes = ['h1', '', 'h2', '', '', 'h3', 'h4', 'h5', 'h6', 'h7'];
      prisma.user.findUnique.mockResolvedValue(
        makeUser({
          twoFactorEnabled: true,
          twoFactorBackupCodes: JSON.stringify(codes),
        })
      );
      const result = await service.getBackupCodesStatus('user-1');
      expect(result).toEqual({
        enabled: true,
        remainingCodes: 7,
        totalCodes: 10,
      });
    });
  });
});

// CODE-02B (WS-5): switching 2FA on or off ends every session of the account. The version is
// raised and the refresh tokens are deleted IN THE SAME TRANSACTION as the change; a failed write
// leaves the version alone, a failed bump leaves 2FA as it was.
describe('TwoFactorService: session version (CODE-02B)', () => {
  const originalSecret = process.env['NEXTAUTH_SECRET'];
  const originalEncryptionKey = process.env['TWO_FACTOR_ENCRYPTION_KEY'];
  let fake: AccountDbFake;
  let service: TwoFactorService;
  let secret: string;

  async function seed(on: boolean): Promise<void> {
    secret = twoFactorUtil.generateTOTPSecret();
    fake = createAccountDbFake({
      users: [
        {
          id: 'user-1',
          email: 'alice@example.com',
          name: 'Alice',
          password: await bcrypt.hash('correct-password', 4),
          twoFactorEnabled: on,
          twoFactorSecret: twoFactorUtil.encryptSecret(secret),
          twoFactorBackupCodes: on ? '["h1"]' : null,
          twoFactorVerifiedAt: null,
          sessionVersion: 2,
        },
        {
          id: 'user-2',
          email: 'bob@example.com',
          name: 'Bob',
          password: 'bob-hash',
          twoFactorEnabled: true,
          twoFactorSecret: 'bob-secret',
          twoFactorBackupCodes: '["x"]',
          twoFactorVerifiedAt: null,
          sessionVersion: 8,
        },
      ],
      refreshTokens: [
        { id: 'rt-1', userId: 'user-1', hashedToken: 'a' },
        { id: 'rt-2', userId: 'user-1', hashedToken: 'b' },
        { id: 'rt-3', userId: 'user-2', hashedToken: 'c' },
      ],
    });
    service = new TwoFactorService(
      {
        user: fake.client.user,
        refreshToken: fake.client.refreshToken,
        $transaction: fake.$transaction,
        securityAlert: { create: jest.fn().mockResolvedValue({}) },
      } as unknown as PrismaService,
      makeRedis().service
    );
  }

  beforeEach(() => {
    process.env['NEXTAUTH_SECRET'] = TEST_SECRET;
    process.env['TWO_FACTOR_ENCRYPTION_KEY'] = 'test-encryption-key-not-real';
  });

  afterAll(() => {
    process.env['NEXTAUTH_SECRET'] = originalSecret;
    process.env['TWO_FACTOR_ENCRYPTION_KEY'] = originalEncryptionKey;
  });

  describe('verifySetup (switch 2FA on)', () => {
    it('enables 2FA, raises the version and deletes the refresh tokens together', async () => {
      await seed(false);

      await service.verifySetup('user-1', authenticator.generate(secret));

      const alice = fake.user('user-1');
      expect(alice['twoFactorEnabled']).toBe(true);
      expect(alice['sessionVersion']).toBe(3);
      expect(fake.refreshTokensOf('user-1')).toEqual([]);
      expect(fake.writesOutsideTransaction()).toEqual([]);
    });

    it('leaves every other account alone', async () => {
      await seed(false);

      await service.verifySetup('user-1', authenticator.generate(secret));

      expect(fake.user('user-2')['sessionVersion']).toBe(8);
      expect(fake.refreshTokensOf('user-2')).toHaveLength(1);
    });

    it('keeps 2FA off and the version alone when the write fails', async () => {
      await seed(false);
      fake.failNext('user.update');

      await expect(
        service.verifySetup('user-1', authenticator.generate(secret))
      ).rejects.toThrow('user.update failed');

      expect(fake.user('user-1')['twoFactorEnabled']).toBe(false);
      expect(fake.user('user-1')['sessionVersion']).toBe(2);
      expect(fake.refreshTokensOf('user-1')).toHaveLength(2);
    });

    it('keeps 2FA off when the sessions cannot be ended', async () => {
      await seed(false);
      fake.failNext('refreshToken.deleteMany');

      await expect(
        service.verifySetup('user-1', authenticator.generate(secret))
      ).rejects.toThrow('refreshToken.deleteMany failed');

      expect(fake.user('user-1')['twoFactorEnabled']).toBe(false);
      expect(fake.user('user-1')['twoFactorBackupCodes']).toBeNull();
      expect(fake.user('user-1')['sessionVersion']).toBe(2);
    });

    it('ends nothing for a wrong code', async () => {
      await seed(false);

      await expect(service.verifySetup('user-1', '000000')).rejects.toThrow(
        BadRequestException
      );

      expect(fake.log).not.toContain('begin');
      expect(fake.user('user-1')['sessionVersion']).toBe(2);
      expect(fake.refreshTokensOf('user-1')).toHaveLength(2);
    });
  });

  describe('disable (switch 2FA off)', () => {
    it('disables 2FA, raises the version and deletes the refresh tokens together', async () => {
      await seed(true);

      await service.disable(
        'user-1',
        'correct-password',
        authenticator.generate(secret)
      );

      const alice = fake.user('user-1');
      expect(alice['twoFactorEnabled']).toBe(false);
      expect(alice['twoFactorSecret']).toBeNull();
      expect(alice['sessionVersion']).toBe(3);
      expect(fake.refreshTokensOf('user-1')).toEqual([]);
      expect(fake.writesOutsideTransaction()).toEqual([]);
    });

    it('leaves every other account alone', async () => {
      await seed(true);

      await service.disable(
        'user-1',
        'correct-password',
        authenticator.generate(secret)
      );

      expect(fake.user('user-2')['twoFactorEnabled']).toBe(true);
      expect(fake.user('user-2')['sessionVersion']).toBe(8);
      expect(fake.refreshTokensOf('user-2')).toHaveLength(1);
    });

    it('keeps 2FA on and the version alone when the write fails', async () => {
      await seed(true);
      fake.failNext('user.update');

      await expect(
        service.disable(
          'user-1',
          'correct-password',
          authenticator.generate(secret)
        )
      ).rejects.toThrow('user.update failed');

      expect(fake.user('user-1')['twoFactorEnabled']).toBe(true);
      expect(fake.user('user-1')['sessionVersion']).toBe(2);
      expect(fake.refreshTokensOf('user-1')).toHaveLength(2);
    });

    it('keeps 2FA on when the sessions cannot be ended', async () => {
      await seed(true);
      fake.failNext('refreshToken.deleteMany');

      await expect(
        service.disable(
          'user-1',
          'correct-password',
          authenticator.generate(secret)
        )
      ).rejects.toThrow('refreshToken.deleteMany failed');

      expect(fake.user('user-1')['twoFactorEnabled']).toBe(true);
      expect(fake.user('user-1')['twoFactorSecret']).not.toBeNull();
      expect(fake.user('user-1')['sessionVersion']).toBe(2);
    });

    it('ends nothing for a wrong password', async () => {
      await seed(true);

      await expect(
        service.disable(
          'user-1',
          'wrong-password',
          authenticator.generate(secret)
        )
      ).rejects.toThrow(UnauthorizedException);

      expect(fake.log).not.toContain('begin');
      expect(fake.user('user-1')['sessionVersion']).toBe(2);
    });
  });
});
