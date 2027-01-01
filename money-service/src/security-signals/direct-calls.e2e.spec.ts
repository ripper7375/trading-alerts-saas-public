/**
 * Order UB-6d2 in a real Nest app: the real recipient and analytics controllers, their guards and
 * the error filter. Every answer is the same with the signals and without them.
 */

import {
  Controller,
  Get,
  Global,
  INestApplication,
  Module,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import hkdf from '@panva/hkdf';
import { EncryptJWT, SignJWT } from 'jose';
import { createHash, createHmac, hkdfSync } from 'node:crypto';
import request from 'supertest';

import { AdminAnalyticsController } from '../admin/admin-analytics.controller';
import { AffiliateConfigService } from '../affiliate/affiliate-config.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  PAYOUT_STEP_UP_AUDIENCE_WISE_RECIPIENT,
  PAYOUT_STEP_UP_HEADER,
  PAYOUT_STEP_UP_ISSUER,
  PAYOUT_STEP_UP_PURPOSE,
} from '../auth/step-up.guard';
import { clearUserActiveCache } from '../auth/user-active.util';
import { AllExceptionsFilter } from '../common/filters/all-exceptions.filter';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { createSignalDb, FakeSignalRedis } from '../test-utils/signal-fakes';
import { WiseRecipientService } from '../wise/wise-recipient.service';
import { WiseRecipientsController } from '../wise/wise-recipients.controller';
import { WiseConfig } from '../wise/wise.config';

import { SecuritySignalsModule } from './security-signals.module';

const SECRET = 'test-nextauth-secret-value-not-real';
// A real app is started in each test.
jest.setTimeout(30_000);

const SHADOW = { 'user_ban.mode': 'shadow' };

/** What the web app puts on a call, computed here from the rule itself. */
const webHeader = (token: string): Record<string, string> => ({
  'x-davintrade-web': createHmac(
    'sha256',
    Buffer.from(hkdfSync('sha256', SECRET, '', 'davintrade:web-call:v1', 32))
  )
    .update(token)
    .digest('hex'),
});

const sha256 = (value: string): string =>
  createHash('sha256').update(value).digest('hex');

@Controller('limited-things')
@UseGuards(JwtAuthGuard)
class LimitedController {
  @Get()
  @Throttle({ default: { limit: 1, ttl: 60_000 } })
  limited(): { ok: true } {
    return { ok: true };
  }
}

/** The single-use store of the payout approval, beside what the emitter uses. */
class ApprovalRedis extends FakeSignalRedis {
  async set(key: string): Promise<'OK' | null> {
    if (this.keys.has(key)) return null;
    this.keys.add(key);
    return 'OK';
  }
}

interface Booted {
  app: INestApplication;
  redis: ApprovalRedis;
  accounts: ReturnType<typeof createSignalDb>['accounts'];
}

const apps: INestApplication[] = [];

async function boot(
  config: Record<string, string> = SHADOW,
  withSignals = true
): Promise<Booted> {
  const { db, accounts } = createSignalDb(config);
  const redis = new ApprovalRedis();
  const prisma = {
    ...db,
    affiliateProfile: {
      findUnique: async ({ where }: { where: { userId: string } }) =>
        where.userId.startsWith('no-profile') ? null : { id: 'own-profile' },
    },
    affiliateWiseRecipient: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id.startsWith('missing')
          ? null
          : { id: where.id, affiliateProfileId: 'another-profile' },
    },
  };

  @Global()
  @Module({
    providers: [
      { provide: PrismaService, useValue: prisma },
      { provide: RedisService, useValue: { getClient: () => redis } },
    ],
    exports: [PrismaService, RedisService],
  })
  class Stores {}

  const moduleRef = await Test.createTestingModule({
    imports: [
      Stores,
      ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1_000 }]),
      ...(withSignals ? [SecuritySignalsModule] : []),
    ],
    controllers: [
      WiseRecipientsController,
      AdminAnalyticsController,
      LimitedController,
    ],
    providers: [
      { provide: WiseRecipientService, useValue: {} },
      { provide: WiseConfig, useValue: {} },
      { provide: AffiliateConfigService, useValue: {} },
      { provide: ConfigService, useValue: {} },
      { provide: APP_GUARD, useClass: ThrottlerGuard },
      { provide: APP_FILTER, useClass: AllExceptionsFilter },
    ],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  // As main.ts sets it, so the route templates are those of production.
  app.setGlobalPrefix('v1');
  await app.init();
  apps.push(app);
  return { app, redis, accounts };
}

let sequence = 0;

interface Account {
  id: string;
  token: string;
}

async function account(
  booted: Booted,
  row: { role?: string; twoFactorEnabled?: boolean } = {},
  id = `account-${(sequence += 1)}`,
  claims: Record<string, unknown> = {}
): Promise<Account> {
  booted.accounts.set(id, { role: 'USER', ...row });
  const key = await hkdf(
    'sha256',
    SECRET,
    '',
    'NextAuth.js Generated Encryption Key',
    32
  );
  const token = await new EncryptJWT({
    id,
    email: `${id}@example.com`,
    tier: 'FREE',
    role: row.role ?? 'USER',
    isAffiliate: true,
    authTime: Math.floor(Date.now() / 1000),
    ...claims,
  })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + 3600)
    .encrypt(key);
  return { id, token };
}

async function approval(userId: string): Promise<string> {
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
  new Promise((resolve) => setTimeout(resolve, 40));

async function send(
  booted: Booted,
  method: 'get' | 'post' | 'delete',
  path: string,
  who: Account,
  headers: Record<string, string> = {}
) {
  const response = await request(booted.app.getHttpServer())
    [method](path)
    .set('Authorization', `Bearer ${who.token}`)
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

type Case = ['post' | 'delete', string, string];

const CASES: Case[] = [
  ['post', 'recipient-of-another', '/revalidate'],
  ['post', 'missing-recipient', '/revalidate'],
  ['delete', 'recipient-of-another', ''],
  ['delete', 'missing-recipient', ''],
];

describe('a payout recipient refused (UB-AUTHZ-002)', () => {
  const ask = async (
    booted: Booted,
    [method, id, tail]: Case,
    who: Account,
    headers: Record<string, string> = {}
  ) =>
    send(booted, method, `/v1/wise/recipients/${id}${tail}`, who, {
      // Removing a recipient takes an approval, used once.
      ...(method === 'delete' && {
        [PAYOUT_STEP_UP_HEADER]: await approval(who.id),
      }),
      ...headers,
    });

  it.each(CASES)(
    '%s %s%s is reported for a direct call, with a digest of the id',
    async (...entry: Case) => {
      const [method, id, tail] = entry;
      const booted = await boot();
      const plain = await boot(SHADOW, false);
      const user = await account(booted);
      plain.accounts.set(user.id, { role: 'USER' });

      const answer = await ask(booted, entry, user);

      expect(answer.status).toBe(404);
      expect(answer.body['error']).toBe('Recipient not found');
      expect(answer).toEqual(await ask(plain, entry, user));
      expect(booted.redis.signals()).toEqual([
        expect.objectContaining({
          src: 'money-service',
          ruleId: 'UB-AUTHZ-002',
          userId: user.id,
          ctx: {
            method: method.toUpperCase(),
            route: `/v1/wise/recipients/:id${tail}`,
            status: 404,
          },
          evidence: { field: 'payout-recipient', valueSha256: sha256(id) },
        }),
      ]);
      expect(JSON.stringify(booted.redis.added)).not.toContain(id);
    }
  );

  it.each(CASES)(
    '%s %s%s is not reported for the web app',
    async (...entry: Case) => {
      const booted = await boot();
      const user = await account(booted);

      const answer = await ask(booted, entry, user, webHeader(user.token));

      expect(answer.status).toBe(404);
      expect(booted.redis.added).toHaveLength(0);
    }
  );

  it('is reported when the header does not fit the token', async () => {
    const booted = await boot();
    const user = await account(booted);

    await ask(booted, CASES[0], user, webHeader('another.token'));

    expect(booted.redis.signals()).toHaveLength(1);
  });

  it('is not an account with no affiliate profile', async () => {
    const booted = await boot();
    const user = await account(booted, {}, 'no-profile-1');

    const answer = await ask(booted, CASES[0], user);

    expect(answer.status).toBe(404);
    expect(booted.redis.added).toHaveLength(0);
  });

  it('is not reported for an administrator', async () => {
    const booted = await boot();
    const admin = await account(booted, { role: 'ADMIN' });
    await ask(booted, CASES[0], admin);
    expect(booted.redis.added).toHaveLength(0);
  });

  it('publishes nothing and counts nothing while the mode is off', async () => {
    const booted = await boot({ 'user_ban.mode': 'off' });
    const user = await account(booted);

    await ask(booted, CASES[0], user);

    expect(booted.redis.added).toHaveLength(0);
    expect(booted.redis.counters.size).toBe(0);
  });
});

describe('the admin analytics refusal (UB-AUTHZ-001)', () => {
  const path = '/v1/admin/analytics';

  it.each([
    ['sent directly', (): Record<string, string> => ({})],
    ['sent by the web app', (token: string) => webHeader(token)],
  ])('is reported when %s, and answered as before', async (_name, headers) => {
    const booted = await boot();
    const plain = await boot(SHADOW, false);
    const user = await account(booted);
    plain.accounts.set(user.id, { role: 'USER' });

    const answer = await send(booted, 'get', path, user, headers(user.token));

    expect(answer.status).toBe(403);
    expect(answer.body['message']).toBe('Forbidden Exception');
    expect(answer).toEqual(
      await send(plain, 'get', path, user, headers(user.token))
    );
    expect(booted.redis.signals()).toEqual([
      expect.objectContaining({
        ruleId: 'UB-AUTHZ-001',
        userId: user.id,
        ctx: { method: 'GET', route: '/v1/admin/analytics', status: 403 },
      }),
    ]);
  });

  it('is not reported for an admin without a second factor', async () => {
    const booted = await boot();
    const admin = await account(booted, { role: 'ADMIN' });
    expect((await send(booted, 'get', path, admin)).status).toBe(403);
    expect(booted.redis.added).toHaveLength(0);
  });
});

describe('a request refused for its rate (UB-API-001)', () => {
  it('is counted for a direct call and not for the web app', async () => {
    const booted = await boot();
    const user = await account(booted);
    const path = '/v1/limited-things';

    await send(booted, 'get', path, user, webHeader(user.token));
    const refused = await send(
      booted,
      'get',
      path,
      user,
      webHeader(user.token)
    );

    expect(refused.status).toBe(429);
    expect(booted.redis.added).toHaveLength(0);

    await send(booted, 'get', path, user);
    expect(booted.redis.signals()).toEqual([
      expect.objectContaining({ ruleId: 'UB-API-001', userId: user.id }),
    ]);
  });
});
