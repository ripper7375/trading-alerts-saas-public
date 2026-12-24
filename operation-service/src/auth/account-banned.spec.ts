/**
 * UB-2a: a `BANNED` or `TERMINATED` account gets no token and passes no guard in operation-service,
 * and it cannot cancel its deletion request (UB-F4). The verdict itself, and the gate's Redis
 * contract, are pinned across the three services by the root test
 * `__tests__/lib/user-ban/session-verdict-contract.test.ts`.
 */

jest.mock('ioredis', () =>
  jest.fn().mockImplementation(() => ({
    status: 'ready',
    on: jest.fn(),
    quit: jest.fn(),
    exists: jest.fn(async (...keys: string[]) =>
      keys.includes('ub:ban:shut-user') ? 1 : 0
    ),
  }))
);
jest.mock('../email/email.util', () => ({
  sendPasswordResetEmail: jest.fn(),
  sendVerificationEmail: jest.fn(),
  sendWelcomeEmail: jest.fn(),
}));

import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import bcrypt from 'bcryptjs';

import type { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import { AccountBannedError, InvalidCredentialsError } from './errors';
import { JwtAuthGuard } from './jwt-auth.guard';
import { encodeNextAuthToken } from './next-auth-jwt-encode.util';
import type { RefreshTokenService } from './refresh-token.service';
import {
  clearUserActiveCache,
  isGateClosed,
  setGateRedis,
} from './user-active.util';

const SECRET = 'test-nextauth-secret-value-not-real';

const SHUT: Array<[string, Record<string, unknown>]> = [
  ['banned', { accountStatus: 'BANNED' }],
  ['terminated', { accountStatus: 'TERMINATED', isActive: false }],
];

function userRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'user-1',
    email: 'alice@example.com',
    name: 'Alice',
    image: null,
    password: bcrypt.hashSync('correct-password', 4),
    tier: 'PRO',
    role: 'USER',
    isAffiliate: false,
    isActive: true,
    deletedAt: null,
    accountStatus: 'ACTIVE',
    sessionVersion: 0,
    emailVerified: new Date('2026-01-01'),
    twoFactorEnabled: false,
    ...overrides,
  };
}

const originalSecret = process.env['NEXTAUTH_SECRET'];
const originalNodeEnv = process.env['NODE_ENV'];

beforeEach(() => {
  process.env['NEXTAUTH_SECRET'] = SECRET;
  process.env['NODE_ENV'] = 'production';
  setGateRedis(undefined);
  clearUserActiveCache();
});

afterAll(() => {
  process.env['NEXTAUTH_SECRET'] = originalSecret;
  process.env['NODE_ENV'] = originalNodeEnv;
});

describe('RedisService', () => {
  it('gives its client to the ban gate', async () => {
    await expect(isGateClosed('shut-user')).resolves.toBe(false);

    new RedisService();

    clearUserActiveCache();
    await expect(isGateClosed('shut-user')).resolves.toBe(true);
    await expect(isGateClosed('user-1')).resolves.toBe(false);
  });
});

describe('JwtAuthGuard', () => {
  const findUnique = jest.fn();

  async function canActivate(userId = 'user-1'): Promise<boolean> {
    const token = await encodeNextAuthToken(
      {
        id: userId,
        email: 'alice@example.com',
        name: 'Alice',
        picture: null,
        tier: 'PRO',
        role: 'USER',
        isAffiliate: false,
        sessionVersion: 0,
        authTime: Math.floor(Date.now() / 1000),
        mfa: false,
      },
      SECRET
    );
    const request = { headers: { authorization: `Bearer ${token}` } };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return new JwtAuthGuard({
      user: { findUnique },
    } as unknown as PrismaService).canActivate(context);
  }

  beforeEach(() => findUnique.mockReset());

  it.each(SHUT)(
    'answers 403 ACCOUNT_BANNED for a %s account',
    async (_name, status) => {
      findUnique.mockResolvedValue(userRow(status));

      const attempt = canActivate();

      await expect(attempt).rejects.toBeInstanceOf(ForbiddenException);
      await expect(attempt).rejects.toMatchObject({
        response: {
          statusCode: 403,
          error: 'ACCOUNT_BANNED',
          code: 'ACCOUNT_BANNED',
        },
      });
    }
  );

  it('lets an active account through', async () => {
    findUnique.mockResolvedValue(userRow());

    await expect(canActivate()).resolves.toBe(true);
  });

  it('refuses on the tombstone without reading the database', async () => {
    new RedisService();

    await expect(canActivate('shut-user')).rejects.toMatchObject({
      response: { code: 'ACCOUNT_BANNED' },
    });
    expect(findUnique).not.toHaveBeenCalled();
  });
});

describe('AuthService', () => {
  const findUnique = jest.fn();
  const rotate = jest.fn();
  const revokeByRawToken = jest.fn();
  const issue = jest.fn();

  function makeService(): AuthService {
    const redis = {
      getClient: () => ({
        incr: jest.fn(async () => 1),
        expire: jest.fn(async () => 1),
        ttl: jest.fn(async () => 1),
        del: jest.fn(async () => 1),
        decr: jest.fn(async () => 0),
      }),
    } as unknown as RedisService;
    return new AuthService(
      {
        user: { findUnique },
        userSession: { findUnique: jest.fn(async () => null) },
      } as unknown as PrismaService,
      {
        issue,
        rotate,
        revokeByRawToken,
      } as unknown as RefreshTokenService,
      redis
    );
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each(SHUT)(
    'refuses the right password of a %s account and issues nothing',
    async (_name, status) => {
      findUnique.mockResolvedValue(userRow(status));

      await expect(
        makeService().login('alice@example.com', 'correct-password')
      ).rejects.toThrow(AccountBannedError);
      expect(issue).not.toHaveBeenCalled();
    }
  );

  it('says nothing about a banned account to a wrong password', async () => {
    findUnique.mockResolvedValue(userRow({ accountStatus: 'BANNED' }));

    await expect(
      makeService().login('alice@example.com', 'wrong-password')
    ).rejects.toThrow(InvalidCredentialsError);
  });

  it('refuses before the 2FA challenge', async () => {
    findUnique.mockResolvedValue(
      userRow({ accountStatus: 'BANNED', twoFactorEnabled: true })
    );

    await expect(
      makeService().login('alice@example.com', 'correct-password')
    ).rejects.toThrow(AccountBannedError);
  });

  it.each(SHUT)(
    'refuses to refresh for a %s account and revokes the new token',
    async (_name, status) => {
      rotate.mockResolvedValue({
        userId: 'user-1',
        issued: { rawToken: 'new-raw-token', expiresAt: new Date() },
        sessionStartedAt: new Date(),
      });
      findUnique.mockResolvedValue(userRow(status));

      await expect(makeService().refresh('old-raw-token')).rejects.toThrow(
        AccountBannedError
      );
      expect(revokeByRawToken).toHaveBeenCalledWith('new-raw-token');
      expect(findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          select: expect.objectContaining({ accountStatus: true }),
        })
      );
    }
  );

  it('answers ACCOUNT_BANNED with status 403 and no wording of its own', () => {
    expect(new AccountBannedError()).toMatchObject({
      code: 'ACCOUNT_BANNED',
      message: 'ACCOUNT_BANNED',
      statusCode: 403,
    });
  });
});

describe('UsersService.cancelDeletion', () => {
  const userFindUnique = jest.fn();
  const transaction = jest.fn();

  function makeService(): UsersService {
    return new UsersService(
      {
        user: { findUnique: userFindUnique },
        accountDeletionRequest: {
          findUnique: jest.fn(async () => ({
            id: 'req-1',
            userId: 'user-1',
            status: 'PENDING',
            confirmedAt: null,
          })),
        },
        $transaction: transaction,
      } as never,
      {} as never,
      {} as never
    );
  }

  beforeEach(() => jest.clearAllMocks());

  it.each(SHUT)(
    'refuses a %s account and changes nothing',
    async (_name, status) => {
      userFindUnique.mockResolvedValue({ role: 'USER', ...status });

      await expect(
        makeService().cancelDeletion('tok-1', undefined)
      ).rejects.toMatchObject({ response: { code: 'ACCOUNT_BANNED' } });
      expect(userFindUnique).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        select: { role: true, accountStatus: true },
      });
      expect(transaction).not.toHaveBeenCalled();
    }
  );

  it('cancels as before for an active account', async () => {
    userFindUnique.mockResolvedValue({ role: 'USER', accountStatus: 'ACTIVE' });
    transaction.mockResolvedValue(true);

    await expect(
      makeService().cancelDeletion('tok-1', undefined)
    ).resolves.toMatchObject({ success: true });
  });
});
