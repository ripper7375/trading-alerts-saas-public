/**
 * UB-2a: a `BANNED` or `TERMINATED` account passes neither guard of money-service. The verdict
 * itself, and the gate's Redis contract, are pinned across the three services by the root test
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

import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import hkdf from '@panva/hkdf';
import { EncryptJWT } from 'jose';

import { AdminGuard } from '../admin/admin.guard';
import type { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import {
  clearUserActiveCache,
  isGateClosed,
  setGateRedis,
} from './user-active.util';

const SECRET = 'test-nextauth-secret-value-not-real';

const findUnique = jest.fn();
const prisma = { user: { findUnique } } as unknown as PrismaService;

function userRow(overrides: Record<string, unknown> = {}) {
  return {
    isActive: true,
    deletedAt: null,
    sessionVersion: 0,
    role: 'USER',
    tier: 'PRO',
    twoFactorEnabled: false,
    accountStatus: 'ACTIVE',
    ...overrides,
  };
}

function contextOf(request: unknown): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

async function authenticate(userId = 'user-1'): Promise<boolean> {
  const key = await hkdf(
    'sha256',
    SECRET,
    '',
    'NextAuth.js Generated Encryption Key',
    32
  );
  const token = await new EncryptJWT({
    id: userId,
    email: 'alice@example.com',
    sessionVersion: 0,
  })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt()
    .setExpirationTime('1h')
    .encrypt(key);
  return new JwtAuthGuard(prisma).canActivate(
    contextOf({ headers: { authorization: `Bearer ${token}` } })
  );
}

const SHUT: Array<[string, Record<string, unknown>]> = [
  ['banned', { accountStatus: 'BANNED' }],
  ['terminated', { accountStatus: 'TERMINATED', isActive: false }],
];

const originalSecret = process.env['NEXTAUTH_SECRET'];

beforeEach(() => {
  process.env['NEXTAUTH_SECRET'] = SECRET;
  findUnique.mockReset();
  setGateRedis(undefined);
  clearUserActiveCache();
});

afterAll(() => {
  process.env['NEXTAUTH_SECRET'] = originalSecret;
});

describe('money-service guards and a banned account', () => {
  it('RedisService gives its client to the ban gate', async () => {
    await expect(isGateClosed('shut-user')).resolves.toBe(false);

    new RedisService();

    clearUserActiveCache();
    await expect(isGateClosed('shut-user')).resolves.toBe(true);
    await expect(isGateClosed('user-1')).resolves.toBe(false);
  });

  it.each(SHUT)(
    'JwtAuthGuard answers 403 ACCOUNT_BANNED for a %s account',
    async (_name, status) => {
      findUnique.mockResolvedValue(userRow(status));

      const attempt = authenticate();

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

  it('JwtAuthGuard lets an active account through', async () => {
    findUnique.mockResolvedValue(userRow());

    await expect(authenticate()).resolves.toBe(true);
  });

  it('JwtAuthGuard refuses on the tombstone without reading the database', async () => {
    new RedisService();

    await expect(authenticate('shut-user')).rejects.toMatchObject({
      response: { code: 'ACCOUNT_BANNED' },
    });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('AdminGuard refuses a closed gate with ACCOUNT_BANNED', async () => {
    new RedisService();

    await expect(
      new AdminGuard(prisma).canActivate(
        contextOf({ user: { id: 'shut-user', role: 'ADMIN', mfa: true } })
      )
    ).rejects.toMatchObject({ response: { code: 'ACCOUNT_BANNED' } });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('AdminGuard passes an admin as before, whatever the status column says', async () => {
    findUnique.mockResolvedValue(
      userRow({
        role: 'ADMIN',
        twoFactorEnabled: true,
        accountStatus: 'BANNED',
      })
    );

    await expect(
      new AdminGuard(prisma).canActivate(
        contextOf({ user: { id: 'admin-1', role: 'ADMIN', mfa: true } })
      )
    ).resolves.toBe(true);
  });
});
