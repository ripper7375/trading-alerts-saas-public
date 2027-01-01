/**
 * Order UB-6d1 in a real Nest app: the real admin guard, step-up guard, throttler and error
 * filter, each answering as it did without the signals.
 */

import {
  Controller,
  Get,
  Global,
  INestApplication,
  Module,
  Post,
  UseGuards,
  type Type,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import hkdf from '@panva/hkdf';
import { EncryptJWT, SignJWT } from 'jose';
import request from 'supertest';

import { AdminGuard } from '../admin/admin.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  PAYOUT_STEP_UP_AUDIENCE_WISE_RECIPIENT,
  PAYOUT_STEP_UP_HEADER,
  PAYOUT_STEP_UP_ISSUER,
  PAYOUT_STEP_UP_PURPOSE,
  RequireStepUp,
  StepUpGuard,
} from '../auth/step-up.guard';
import { clearUserActiveCache } from '../auth/user-active.util';
import { AllExceptionsFilter } from '../common/filters/all-exceptions.filter';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { createSignalDb, FakeSignalRedis } from '../test-utils/signal-fakes';

import { SecuritySignalsModule } from './security-signals.module';

const SECRET = 'test-nextauth-secret-value-not-real';
// A real app is started in each test.
jest.setTimeout(30_000);

const SHADOW = { 'user_ban.mode': 'shadow' };

@Controller('admin-things')
@UseGuards(JwtAuthGuard, AdminGuard)
class AdminThingsController {
  @Get(':id')
  one(): { ok: true } {
    return { ok: true };
  }
}

@Controller('things')
@UseGuards(JwtAuthGuard)
class ThingsController {
  @Get('limited/:id')
  @Throttle({ default: { limit: 1, ttl: 60_000 } })
  limited(): { ok: true } {
    return { ok: true };
  }

  @Post('recipient')
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_WISE_RECIPIENT)
  recipient(): { ok: true } {
    return { ok: true };
  }
}

interface Booted {
  app: INestApplication;
  redis: FakeSignalRedis;
  accounts: ReturnType<typeof createSignalDb>['accounts'];
}

const apps: INestApplication[] = [];

async function boot(
  config: Record<string, string> = SHADOW,
  withSignals = true
): Promise<Booted> {
  const { db, accounts } = createSignalDb(config);
  const redis = new FakeSignalRedis();

  @Global()
  @Module({
    providers: [
      { provide: PrismaService, useValue: db },
      { provide: RedisService, useValue: { getClient: () => redis } },
    ],
    exports: [PrismaService, RedisService],
  })
  class Stores {}

  const imports: Array<
    Type<unknown> | ReturnType<typeof ThrottlerModule.forRoot>
  > = [Stores, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }])];
  if (withSignals) imports.push(SecuritySignalsModule);

  const moduleRef = await Test.createTestingModule({
    imports,
    controllers: [AdminThingsController, ThingsController],
    providers: [
      { provide: APP_GUARD, useClass: ThrottlerGuard },
      { provide: APP_FILTER, useClass: AllExceptionsFilter },
    ],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  apps.push(app);
  return { app, redis, accounts };
}

async function sessionToken(
  claims: Record<string, unknown>,
  secret = SECRET
): Promise<string> {
  const key = await hkdf(
    'sha256',
    secret,
    '',
    'NextAuth.js Generated Encryption Key',
    32
  );
  return new EncryptJWT(claims)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + 3600)
    .encrypt(key);
}

let sequence = 0;

/** A new account and a token of it. */
async function account(
  booted: Booted,
  row: {
    role?: string;
    sessionVersion?: number;
    isActive?: boolean;
    twoFactorEnabled?: boolean;
  } = {},
  claims: Record<string, unknown> = {}
): Promise<{ id: string; bearer: string }> {
  sequence += 1;
  const id = `account-${sequence}`;
  booted.accounts.set(id, { role: 'USER', ...row });
  const token = await sessionToken({
    id,
    email: `${id}@example.com`,
    tier: 'FREE',
    role: row.role ?? 'USER',
    isAffiliate: false,
    // An administrator's session is refused without one.
    authTime: Math.floor(Date.now() / 1000),
    ...claims,
  });
  return { id, bearer: `Bearer ${token}` };
}

async function stepUp(userId: string): Promise<string> {
  sequence += 1;
  return new SignJWT({ purpose: PAYOUT_STEP_UP_PURPOSE })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(PAYOUT_STEP_UP_ISSUER)
    .setAudience(PAYOUT_STEP_UP_AUDIENCE_WISE_RECIPIENT)
    .setSubject(userId)
    .setJti(`jti-${sequence}`)
    .setIssuedAt()
    .setExpirationTime('100s')
    .sign(new TextEncoder().encode(SECRET));
}

/** Lets what runs after a response finish. */
const settle = (): Promise<unknown> =>
  new Promise((resolve) => setTimeout(resolve, 60));

async function call(
  booted: Booted,
  method: 'get' | 'post',
  path: string,
  headers: Record<string, string> = {}
) {
  const response = await request(booted.app.getHttpServer())
    [method](path)
    .set(headers);
  await settle();
  const { timestamp, ...body } = response.body as Record<string, unknown>;
  return { status: response.status, body };
}

const originalSecret = process.env['NEXTAUTH_SECRET'];

beforeAll(() => {
  process.env['NEXTAUTH_SECRET'] = SECRET;
});

afterAll(() => {
  if (originalSecret === undefined) delete process.env['NEXTAUTH_SECRET'];
  else process.env['NEXTAUTH_SECRET'] = originalSecret;
});

beforeEach(() => clearUserActiveCache());

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('an account refused at an admin route (UB-AUTHZ-001)', () => {
  it('is reported with the route template, and answered as before', async () => {
    const booted = await boot();
    const plain = await boot(SHADOW, false);
    const user = await account(booted);
    plain.accounts.set(user.id, { role: 'USER' });
    const headers = { Authorization: user.bearer };

    const answer = await call(booted, 'get', '/admin-things/42', headers);

    expect(answer).toEqual(
      await call(plain, 'get', '/admin-things/42', headers)
    );
    expect(answer.status).toBe(403);
    expect(plain.redis.added).toHaveLength(0);
    expect(booted.redis.signals()).toEqual([
      expect.objectContaining({
        src: 'money-service',
        ruleId: 'UB-AUTHZ-001',
        userId: user.id,
        ctx: { method: 'GET', route: '/admin-things/:id', status: 403 },
      }),
    ]);
  });

  it.each([
    ['an admin without a second factor', { role: 'ADMIN' }, {}, 403],
    [
      'an admin who may pass',
      { role: 'ADMIN', twoFactorEnabled: true },
      { mfa: true },
      200,
    ],
  ])('is not reported for %s', async (_name, row, claims, status) => {
    const booted = await boot();
    const admin = await account(booted, row, claims);
    const answer = await call(booted, 'get', '/admin-things/42', {
      Authorization: admin.bearer,
    });
    expect(answer.status).toBe(status);
    expect(booted.redis.added).toHaveLength(0);
  });

  it.each([
    ['off', { 'user_ban.mode': 'off' }],
    ['never set', {}],
  ])('publishes nothing while the mode is %s', async (_name, config) => {
    const booted = await boot(config);
    const user = await account(booted);
    const answer = await call(booted, 'get', '/admin-things/42', {
      Authorization: user.bearer,
    });
    expect(answer.status).toBe(403);
    expect(booted.redis.added).toHaveLength(0);
  });

  it('is answered the same while Redis is down', async () => {
    const booted = await boot();
    const user = await account(booted);
    booted.redis.down = true;
    const answer = await call(booted, 'get', '/admin-things/42', {
      Authorization: user.bearer,
    });
    expect(answer.status).toBe(403);
  });
});

describe('a spent payout approval used again (UB-AUTH-002)', () => {
  it('is reported on the second use, and answered as before', async () => {
    const booted = await boot();
    const plain = await boot(SHADOW, false);
    const user = await account(booted);
    plain.accounts.set(user.id, { role: 'USER' });
    const headers = {
      Authorization: user.bearer,
      [PAYOUT_STEP_UP_HEADER]: await stepUp(user.id),
    };

    const first = await call(booted, 'post', '/things/recipient', headers);
    await call(plain, 'post', '/things/recipient', headers);
    expect(first.status).toBe(201);
    expect(booted.redis.added).toHaveLength(0);

    const again = await call(booted, 'post', '/things/recipient', headers);

    expect(again.status).toBe(403);
    expect(again).toEqual(
      await call(plain, 'post', '/things/recipient', headers)
    );
    expect(booted.redis.signals()).toEqual([
      expect.objectContaining({
        ruleId: 'UB-AUTH-002',
        userId: user.id,
        ctx: { method: 'POST', route: '/things/recipient', status: 403 },
        evidence: { matchClass: 'replay.payout-approval' },
      }),
    ]);
  });

  it.each([
    ['no approval', undefined],
    ['one that does not verify', 'not-a-token'],
  ])('is not reported for %s', async (_name, token) => {
    const booted = await boot();
    const user = await account(booted);
    const answer = await call(booted, 'post', '/things/recipient', {
      Authorization: user.bearer,
      ...(token && { [PAYOUT_STEP_UP_HEADER]: token }),
    });
    expect(answer.status).toBe(403);
    expect(booted.redis.added).toHaveLength(0);
  });

  it('is not reported for an administrator', async () => {
    const booted = await boot();
    const admin = await account(booted, { role: 'ADMIN' });
    const headers = {
      Authorization: admin.bearer,
      [PAYOUT_STEP_UP_HEADER]: await stepUp(admin.id),
    };
    await call(booted, 'post', '/things/recipient', headers);
    const again = await call(booted, 'post', '/things/recipient', headers);
    expect(again.status).toBe(403);
    expect(booted.redis.added).toHaveLength(0);
  });
});

describe('a request refused for its rate (UB-API-001)', () => {
  /** Uses up the limit of the route, then asks once more. */
  async function refused(booted: Booted, headers: Record<string, string> = {}) {
    await call(booted, 'get', '/things/limited/7', headers);
    return call(booted, 'get', '/things/limited/7', headers);
  }

  it('is reported for the account of the token, and answered as before', async () => {
    const booted = await boot();
    const plain = await boot(SHADOW, false);
    const user = await account(booted);
    plain.accounts.set(user.id, { role: 'USER' });
    const headers = { Authorization: user.bearer };

    const answer = await refused(booted, headers);

    expect(answer.status).toBe(429);
    expect(answer).toEqual(await refused(plain, headers));
    expect(booted.redis.signals()).toEqual([
      expect.objectContaining({
        ruleId: 'UB-API-001',
        userId: user.id,
        ctx: { method: 'GET', route: '/things/limited/:id', status: 429 },
      }),
    ]);
  });

  it('names nobody for a call with no token', async () => {
    const booted = await boot();
    expect((await refused(booted)).status).toBe(429);
    expect(booted.redis.added).toHaveLength(0);
  });

  it('names nobody for a token that does not verify', async () => {
    const booted = await boot();
    const victim = await account(booted);
    const forged = await sessionToken(
      { id: victim.id, email: 'someone@example.com', role: 'USER' },
      'another-secret-that-is-not-this-one'
    );
    const answer = await refused(booted, { Authorization: `Bearer ${forged}` });
    expect(answer.status).toBe(429);
    expect(booted.redis.added).toHaveLength(0);
  });

  it.each([
    ['a session that was ended', { sessionVersion: 3 }],
    ['a deactivated account', { isActive: false }],
    ['an administrator', { role: 'ADMIN' }],
  ])('names nobody for %s', async (_name, row) => {
    const booted = await boot();
    const user = await account(booted, row);
    const answer = await refused(booted, { Authorization: user.bearer });
    expect(answer.status).toBe(429);
    expect(booted.redis.added).toHaveLength(0);
  });
});
