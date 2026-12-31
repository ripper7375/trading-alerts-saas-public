/**
 * UB-5b: the sign-up guard on e-mail sign-up. The scoring and the rules of the guard are covered in
 * the monolith (`__tests__/lib/user-ban/signup-guard.test.ts`); here, the store over this service's
 * database and Redis, and what `AuthService.register` does with the answer.
 */

import { randomBytes } from 'crypto';

import { identityValue } from '@trading-alerts/types/user-ban';
import { parseKeyring } from '@trading-alerts/types/user-ban-server';

import {
  createFakeRedis,
  createUserBanDbFake,
} from '../../test/user-ban-db-fake';
import { AuthModule } from '../auth/auth.module';
import { AuthService } from '../auth/auth.service';
import { SignupBlockedError } from '../auth/errors';
import type { RefreshTokenService } from '../auth/refresh-token.service';
import { sendVerificationEmail } from '../email/email.util';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';

import { SignupGuardModule } from './signup-guard.module';
import { SignupGuardService } from './signup-guard.service';

jest.mock('../email/email.util', () => ({
  sendVerificationEmail: jest.fn().mockResolvedValue({ success: true }),
}));

const KEYRING = JSON.stringify({
  active: 'k1',
  keys: { k1: randomBytes(32).toString('base64') },
});
const hashOf = (value: string): string =>
  parseKeyring({ UB_KEYRING: KEYRING }).hmacIdentifier(value).hash;

const PASSWORD = 'Str0ng!pass';

function harness(mode: string | null = 'enforce', rows: object[] = []) {
  const db = createUserBanDbFake({
    systemConfig: mode ? [{ key: 'user_ban.signup_guard', value: mode }] : [],
    blockedIdentity: [
      {
        caseId: 'case-1',
        kind: 'EMAIL',
        valueHash: hashOf(identityValue('email', 'jane@gmail.com')),
        shared: false,
        createdAt: new Date(),
        expiresAt: null,
        revokedAt: null,
      },
      ...(rows as never[]),
    ],
  });
  const redis = createFakeRedis();
  const prisma = db.prisma as unknown as PrismaService;
  const guard = new SignupGuardService(
    prisma,
    redis.service as unknown as RedisService
  );
  const auth = new AuthService(
    prisma,
    {} as RefreshTokenService,
    redis.service as unknown as RedisService,
    undefined,
    guard
  );
  return { db, redis: redis.client, guard, auth };
}

const register = (
  auth: AuthService,
  email = 'j.ane+x@googlemail.com',
  context = {}
) => auth.register(email, PASSWORD, 'Jane', context);

beforeEach(() => {
  process.env['UB_KEYRING'] = KEYRING;
  jest.mocked(sendVerificationEmail).mockClear();
});

afterAll(() => {
  delete process.env['UB_KEYRING'];
});

describe('e-mail sign-up with the guard off', () => {
  it.each([null, 'off'])('signs up as before (%j)', async (mode) => {
    const h = harness(mode);

    await expect(register(h.auth)).resolves.toMatchObject({
      autoVerified: false,
    });

    expect(h.db.rows('user')).toHaveLength(1);
    expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
    expect(h.db.log).not.toContain('blockedIdentity.findMany');
    expect(h.db.rows('signupBlockEvent')).toEqual([]);
  });
});

describe('e-mail sign-up with the guard on', () => {
  it('refuses before a user row or a verification e-mail exists', async () => {
    const h = harness('enforce');

    const failure = await register(h.auth).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SignupBlockedError);
    const [event] = h.db.rows('signupBlockEvent');
    expect(failure).toMatchObject({
      code: 'SIGNUP_BLOCKED',
      statusCode: 400,
      reference: event!['ref'],
    });
    expect((failure as Error).message).toContain(event!['ref'] as string);
    expect((failure as Error).message).not.toMatch(/mail|device|address/i);
    expect(h.db.rows('user')).toEqual([]);
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('records and lets through in shadow, and links the new account', async () => {
    const h = harness('shadow');

    const result = await register(h.auth);

    expect(h.db.rows('signupBlockEvent')).toEqual([
      expect.objectContaining({
        decision: 'BLOCK',
        provider: 'credentials',
        userId: result.userId,
      }),
    ]);
    expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
  });

  it('uses the two cookies and what the web app says about the browser', async () => {
    const ring = parseKeyring({ UB_KEYRING: KEYRING });
    const deviceId = 'AbCdEfGhIjKlMnOpQrStUv';
    const h = harness('enforce', [
      {
        caseId: 'case-2',
        kind: 'DEVICE_ID',
        valueHash: hashOf(identityValue('did', deviceId)),
        shared: false,
        createdAt: new Date(),
        expiresAt: null,
        revokedAt: null,
      },
    ]);

    await expect(
      register(h.auth, 'fresh@example.com', {
        deviceCookie: ring.signCookieValue(deviceId),
        ip: '203.0.113.9',
        osFamily: 'windows',
        browser: 'chrome',
      })
    ).rejects.toBeInstanceOf(SignupBlockedError);
    expect(h.db.rows('signupBlockEvent')[0]).toMatchObject({
      score: 100,
      ipHash: hashOf(identityValue('ip', '203.0.113.9')),
    });
  });

  it('does not refuse while the kill switch is set', async () => {
    const h = harness('enforce');
    h.redis.keys.set('ub:kill', '1');

    await expect(register(h.auth)).resolves.toBeDefined();
    expect(h.db.rows('user')).toHaveLength(1);
  });

  it('does not refuse when Redis cannot be asked about the switch', async () => {
    const h = harness('enforce');
    h.redis.exists = async () => {
      throw new Error('down');
    };

    await expect(register(h.auth)).resolves.toBeDefined();
  });

  it.each([
    'systemConfig.findMany',
    'blockedIdentity.findMany',
    'signupAllowance.findFirst',
    'signupBlockEvent.create',
  ])('lets the sign-up on when %s fails', async (statement) => {
    const h = harness('enforce');
    h.db.failNext(statement);

    await expect(register(h.auth)).resolves.toBeDefined();
    expect(h.db.rows('user')).toHaveLength(1);
  });

  it('lets the sign-up on when the new account cannot be linked', async () => {
    const h = harness('shadow');
    h.db.failNext('signupBlockEvent.updateMany');

    await expect(register(h.auth)).resolves.toBeDefined();
  });

  it('ignores a revoked entry and an ended one', async () => {
    const h = harness('enforce');
    const [entry] = h.db.rows('blockedIdentity');
    entry!['revokedAt'] = new Date();
    await expect(register(h.auth)).resolves.toBeDefined();

    const other = harness('enforce');
    other.db.rows('blockedIdentity')[0]!['expiresAt'] = new Date(0);
    await expect(register(other.auth)).resolves.toBeDefined();
  });

  it('still says an existing address is registered before it looks at the list', async () => {
    const h = harness('enforce');
    h.db.rows('user').push({ id: 'u0', email: 'j.ane+x@googlemail.com' });

    await expect(register(h.auth)).rejects.toMatchObject({
      code: 'ACCOUNT_EXISTS',
    });
    expect(h.db.rows('signupBlockEvent')).toEqual([]);
  });
});

describe('e-mail sign-up after an admin allowed it (UB-5c)', () => {
  const allowance = (expiresAt: Date, email = 'jane@gmail.com') => ({
    eventId: 'event-0',
    emailHash: hashOf(identityValue('email', email)),
    didHash: null,
    kid: 'k1',
    expiresAt,
  });
  const tomorrow = () => new Date(Date.now() + 86_400_000);

  it('signs up, is recorded as allowed and names the new account', async () => {
    const h = harness('enforce');
    h.db.rows('signupAllowance').push(allowance(tomorrow()));

    const result = await register(h.auth);

    expect(h.db.rows('user')).toHaveLength(1);
    expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
    expect(h.db.rows('signupBlockEvent')).toEqual([
      expect.objectContaining({
        decision: 'BLOCK',
        status: 'ALLOWED',
        userId: result.userId,
      }),
    ]);
  });

  it('ignores an allowance that has ended', async () => {
    const h = harness('enforce');
    h.db.rows('signupAllowance').push(allowance(new Date(Date.now() - 1)));

    await expect(register(h.auth)).rejects.toBeInstanceOf(SignupBlockedError);
    expect(h.db.rows('user')).toEqual([]);
  });

  it('ignores an allowance for another address', async () => {
    const h = harness('enforce');
    h.db.rows('signupAllowance').push(allowance(tomorrow(), 'other@gmail.com'));

    await expect(register(h.auth)).rejects.toBeInstanceOf(SignupBlockedError);
  });
});

describe('wiring', () => {
  it('is provided to the sign-up route', () => {
    const imports = Reflect.getMetadata('imports', AuthModule) as unknown[];
    expect(imports).toContain(SignupGuardModule);
    expect(Reflect.getMetadata('exports', SignupGuardModule)).toContain(
      SignupGuardService
    );
  });
});
