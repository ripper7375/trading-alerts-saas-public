/**
 * Order UB-6d1 in a real Nest app: the real guards, throttler, error filter and realtime gateway.
 * Each answers as it did without the signals, and what is published becomes the engine's rows.
 */

import {
  Controller,
  Get,
  Global,
  INestApplication,
  Module,
  UseGuards,
  type Type,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { AddressInfo } from 'net';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';

import {
  createDetectionDb,
  FakeDetectionRedis,
} from '../../../test/detection-fakes';
import { createSignalDb, FakeSignalRedis } from '../../../test/signal-fakes';
import { AdminGuard } from '../../auth/admin.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { encodeNextAuthToken } from '../../auth/next-auth-jwt-encode.util';
import { clearUserActiveCache } from '../../auth/user-active.util';
import { AllExceptionsFilter } from '../../common/filters/all-exceptions.filter';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { RedisService } from '../../redis/redis.service';
import { DetectionEngine } from '../detection/detection.engine';

import { SecuritySignalsModule } from './signals.module';

const SECRET = 'test-nextauth-secret-value-not-real';
// A real app is started in each test.
jest.setTimeout(30_000);

const SHADOW = { 'user_ban.mode': 'shadow' };
const KEYRING = JSON.stringify({
  active: 'k1',
  keys: { k1: Buffer.alloc(32, 7).toString('base64') },
});

@Controller('admin-things')
@UseGuards(JwtAuthGuard, AdminGuard)
class AdminThingsController {
  @Get('list/all')
  list(): { ok: true } {
    return { ok: true };
  }

  @Get('stats/all')
  stats(): { ok: true } {
    return { ok: true };
  }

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
}

interface Booted {
  app: INestApplication;
  url: string;
  redis: FakeSignalRedis;
  accounts: ReturnType<typeof createSignalDb>['accounts'];
}

const apps: INestApplication[] = [];
const sockets: ClientSocket[] = [];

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
      RealtimeGateway,
      { provide: APP_GUARD, useClass: ThrottlerGuard },
      { provide: APP_FILTER, useClass: AllExceptionsFilter },
    ],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.listen(0);
  apps.push(app);
  const url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  return { app, url, redis, accounts };
}

let sequence = 0;

/** A new account and a token of it. */
async function account(
  booted: Booted,
  row: { role?: string; sessionVersion?: number; isActive?: boolean } = {},
  claims: { role?: string; mfa?: boolean } = {}
): Promise<{ id: string; bearer: string; token: string }> {
  sequence += 1;
  const id = `account-${sequence}`;
  booted.accounts.set(id, { role: 'USER', ...row });
  const token = await encodeNextAuthToken(
    {
      id,
      email: `${id}@example.com`,
      tier: 'FREE',
      role: claims.role ?? row.role ?? 'USER',
      isAffiliate: false,
      mfa: claims.mfa ?? false,
      // An administrator's session is refused without one.
      authTime: Math.floor(Date.now() / 1000),
    },
    SECRET
  );
  return { id, token, bearer: `Bearer ${token}` };
}

/** Lets what runs after a response finish. */
const settle = (): Promise<unknown> =>
  new Promise((resolve) => setTimeout(resolve, 60));

async function get(booted: Booted, path: string, bearer?: string) {
  const call = request(booted.app.getHttpServer()).get(path);
  const response = await (bearer ? call.set('Authorization', bearer) : call);
  await settle();
  const { timestamp, ...body } = response.body as Record<string, unknown>;
  return { status: response.status, body };
}

const originalSecret = process.env['NEXTAUTH_SECRET'];

beforeAll(() => {
  process.env['NEXTAUTH_SECRET'] = SECRET;
  process.env['UB_KEYRING'] = KEYRING;
});

afterAll(() => {
  if (originalSecret === undefined) delete process.env['NEXTAUTH_SECRET'];
  else process.env['NEXTAUTH_SECRET'] = originalSecret;
  delete process.env['UB_KEYRING'];
});

beforeEach(() => clearUserActiveCache());

afterEach(async () => {
  sockets.splice(0).forEach((socket) => socket.close());
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('an account refused at an admin route (UB-AUTHZ-001)', () => {
  it('is reported with the route template, and answered as before', async () => {
    const booted = await boot();
    const plain = await boot(SHADOW, false);
    const user = await account(booted);
    plain.accounts.set(user.id, { role: 'USER' });

    const answer = await get(booted, '/admin-things/42', user.bearer);

    expect(answer).toEqual(await get(plain, '/admin-things/42', user.bearer));
    expect(answer.status).toBe(403);
    expect(plain.redis.added).toHaveLength(0);
    expect(booted.redis.signals()).toEqual([
      expect.objectContaining({
        src: 'operation-service',
        ruleId: 'UB-AUTHZ-001',
        userId: user.id,
        attributable: true,
        authKind: 'bearer',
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
    const answer = await get(booted, '/admin-things/42', admin.bearer);
    expect(answer.status).toBe(status);
    expect(booted.redis.added).toHaveLength(0);
  });

  it('is not reported for a call with no token', async () => {
    const booted = await boot();
    expect((await get(booted, '/admin-things/42')).status).toBe(401);
    expect(booted.redis.added).toHaveLength(0);
  });

  it.each([
    ['off', { 'user_ban.mode': 'off' }],
    ['never set', {}],
  ])('publishes nothing while the mode is %s', async (_name, config) => {
    const booted = await boot(config);
    const user = await account(booted);
    expect((await get(booted, '/admin-things/42', user.bearer)).status).toBe(
      403
    );
    expect(booted.redis.added).toHaveLength(0);
    expect(booted.redis.counters.size).toBe(0);
  });

  it('is answered the same while Redis is down', async () => {
    const booted = await boot();
    const user = await account(booted);
    booted.redis.down = true;
    expect((await get(booted, '/admin-things/42', user.bearer)).status).toBe(
      403
    );
    expect(booted.redis.added).toHaveLength(0);
  });

  it.each([
    [2, ['/admin-things/1', '/admin-things/list/all'], 'none'],
    [
      3,
      ['/admin-things/1', '/admin-things/list/all', '/admin-things/stats/all'],
      'watch',
    ],
  ])(
    'with %i distinct routes reaches the verdict of the engine',
    async (_count, paths, verdict) => {
      const booted = await boot();
      const user = await account(booted);
      for (const path of paths) await get(booted, path, user.bearer);

      const { db, rows } = createDetectionDb(SHADOW);
      const redis = new FakeDetectionRedis();
      const engine = new DetectionEngine(
        db as unknown as PrismaService,
        { getClient: () => redis } as unknown as RedisService
      );
      for (const entry of booted.redis.entries()) await engine.process(entry);

      expect(rows).toHaveLength(paths.length);
      expect(rows.at(-1)!.evidence.verdict).toBe(verdict);
    }
  );
});

describe('a request refused for its rate (UB-API-001)', () => {
  it('is reported for the account of the token, and answered as before', async () => {
    const booted = await boot();
    const plain = await boot(SHADOW, false);
    const user = await account(booted);
    plain.accounts.set(user.id, { role: 'USER' });

    await get(booted, '/things/limited/7', user.bearer);
    await get(plain, '/things/limited/7', user.bearer);
    expect(booted.redis.added).toHaveLength(0);
    const answer = await get(booted, '/things/limited/7', user.bearer);

    expect(answer.status).toBe(429);
    const before = await get(plain, '/things/limited/7', user.bearer);
    expect(answer).toEqual(before);
    expect(booted.redis.signals()).toEqual([
      expect.objectContaining({
        ruleId: 'UB-API-001',
        userId: user.id,
        ctx: { method: 'GET', route: '/things/limited/:id', status: 429 },
      }),
    ]);
  });

  /** Uses up the limit of the route, then asks once more. */
  async function refused(booted: Booted, bearer?: string) {
    await get(booted, '/things/limited/7', bearer);
    return get(booted, '/things/limited/7', bearer);
  }

  it('names nobody for a call with no token', async () => {
    const booted = await boot();
    expect((await refused(booted)).status).toBe(429);
    expect(booted.redis.added).toHaveLength(0);
  });

  it('names nobody for a token that does not verify', async () => {
    const booted = await boot();
    const victim = await account(booted);
    const forged = await encodeNextAuthToken(
      {
        id: victim.id,
        email: 'someone@example.com',
        tier: 'FREE',
        role: 'USER',
        isAffiliate: false,
      },
      'another-secret-that-is-not-this-one'
    );
    expect((await refused(booted, `Bearer ${forged}`)).status).toBe(429);
    expect(booted.redis.added).toHaveLength(0);
  });

  it.each([
    ['a session that was ended', { sessionVersion: 3 }],
    ['a deactivated account', { isActive: false }],
  ])('names nobody for %s', async (_name, row) => {
    const booted = await boot();
    const user = await account(booted, row);
    expect((await refused(booted, user.bearer)).status).toBe(429);
    expect(booted.redis.added).toHaveLength(0);
  });

  it('is not reported for an administrator', async () => {
    const booted = await boot();
    const admin = await account(booted, { role: 'ADMIN' });
    expect((await refused(booted, admin.bearer)).status).toBe(429);
    expect(booted.redis.added).toHaveLength(0);
  });

  it('publishes nothing while the mode is off', async () => {
    const booted = await boot({ 'user_ban.mode': 'off' });
    const user = await account(booted);
    expect((await refused(booted, user.bearer)).status).toBe(429);
    expect(booted.redis.added).toHaveLength(0);
  });
});

describe('a client event on the realtime socket (UB-API-004)', () => {
  function connect(booted: Booted, token: string): ClientSocket {
    const socket = io(booted.url, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
    });
    sockets.push(socket);
    return socket;
  }

  const once = (socket: ClientSocket, event: string): Promise<unknown> =>
    new Promise((resolve) => socket.once(event, resolve));

  it('is reported once for a socket, with the name of the event', async () => {
    const booted = await boot();
    const user = await account(booted);
    const socket = connect(booted, user.token);
    await once(socket, 'authenticated');

    socket.emit('join', 'user:someone-else');
    socket.emit('join', 'user:another');
    await settle();

    expect(booted.redis.signals()).toEqual([
      expect.objectContaining({
        ruleId: 'UB-API-004',
        userId: user.id,
        authKind: 'bearer',
        ctx: { method: 'GET', route: '/socket.io' },
        evidence: { matchClass: 'realtime.client-event', excerpt: 'join' },
      }),
    ]);
    expect(socket.connected).toBe(true);
  });

  it('is reported for an event sent as soon as the socket connects', async () => {
    const booted = await boot();
    const user = await account(booted);
    const socket = connect(booted, user.token);
    socket.emit('subscribe', {});
    await once(socket, 'authenticated');
    await settle();

    expect(booted.redis.signals()).toEqual([
      expect.objectContaining({ ruleId: 'UB-API-004', userId: user.id }),
    ]);
  });

  it('is nothing for a socket that only listens', async () => {
    const booted = await boot();
    const user = await account(booted);
    const socket = connect(booted, user.token);
    await once(socket, 'authenticated');
    await settle();
    expect(booted.redis.added).toHaveLength(0);
  });

  it('names nobody for a token that does not verify', async () => {
    const booted = await boot();
    const socket = connect(booted, 'not-a-token');
    socket.emit('join', 'anything');
    await once(socket, 'disconnect');
    await settle();
    expect(booted.redis.added).toHaveLength(0);
  });

  it('is not reported for an administrator', async () => {
    const booted = await boot();
    const admin = await account(booted, { role: 'ADMIN' });
    const socket = connect(booted, admin.token);
    await once(socket, 'authenticated');
    socket.emit('join', 'anything');
    await settle();
    expect(booted.redis.added).toHaveLength(0);
  });
});
