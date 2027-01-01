/**
 * Order UB-6d2 in a real Nest app: the real controllers, services, sign-in guard and error filter.
 * Every answer is the same with the signals and without them.
 */

import {
  Controller,
  Get,
  Global,
  INestApplication,
  Module,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { UB_SECRET_REFUSALS } from '@trading-alerts/types/user-ban';
import bcrypt from 'bcryptjs';
import { createHash, createHmac, hkdfSync } from 'node:crypto';
import request from 'supertest';

import {
  createDetectionDb,
  FakeDetectionRedis,
} from '../../../test/detection-fakes';
import { createSignalDb, FakeSignalRedis } from '../../../test/signal-fakes';
import { AlertsController } from '../../alerts/alerts.controller';
import { AlertsService } from '../../alerts/alerts.service';
import { LineAlertsController } from '../../alerts/line-alerts.controller';
import { LineAlertsService } from '../../alerts/line-alerts.service';
import { AdminGuard } from '../../auth/admin.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { encodeNextAuthToken } from '../../auth/next-auth-jwt-encode.util';
import { TwoFactorController } from '../../auth/two-factor.controller';
import { TwoFactorService } from '../../auth/two-factor.service';
import { clearUserActiveCache } from '../../auth/user-active.util';
import { AllExceptionsFilter } from '../../common/filters/all-exceptions.filter';
import { DrawingsController } from '../../drawings/drawings.controller';
import { DrawingsService } from '../../drawings/drawings.service';
import { NotificationsController } from '../../notifications/notifications.controller';
import { NotificationsService } from '../../notifications/notifications.service';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { encryptSecret } from '../../two-factor/two-factor.util';
import { UsersController } from '../../users/users.controller';
import { UsersService } from '../../users/users.service';
import { DetectionEngine } from '../detection/detection.engine';

import { SecuritySignalsModule } from './signals.module';

const SECRET = 'test-nextauth-secret-value-not-real';
const ENCRYPTION_KEY = 'test-encryption-key-not-real';
const KEYRING = JSON.stringify({
  active: 'k1',
  keys: { k1: Buffer.alloc(32, 7).toString('base64') },
});
// A real app is started in each test.
jest.setTimeout(30_000);

const SHADOW = { 'user_ban.mode': 'shadow' };
const PASSWORD = 'Right-Password-1';
const TYPED = 'Wrong-Password-1';
const OTHER = 'someone-else';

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

@Controller('admin-things')
@UseGuards(JwtAuthGuard, AdminGuard)
class AdminThingsController {
  @Get('all')
  all(): { ok: true } {
    return { ok: true };
  }
}

@Controller('limited-things')
@UseGuards(JwtAuthGuard)
class LimitedController {
  @Get()
  @Throttle({ default: { limit: 1, ttl: 60_000 } })
  limited(): { ok: true } {
    return { ok: true };
  }
}

/** The counters of the password and code budgets, beside what the emitter uses. */
class BudgetRedis extends FakeSignalRedis {
  readonly budgets = new Map<string, number>();

  async incr(key: string): Promise<number> {
    const next = (this.budgets.get(key) ?? 0) + 1;
    this.budgets.set(key, next);
    return next;
  }

  async ttl(): Promise<number> {
    return 600;
  }

  async expire(): Promise<number> {
    return 1;
  }

  async del(key: string): Promise<number> {
    return this.budgets.delete(key) ? 1 : 0;
  }
}

/** Every object is another account's, or missing when its id says so. */
const objects = <T>(theirs: T) => ({
  findUnique: async ({ where }: { where: { id: string } }) =>
    where.id.startsWith('cmissing') ? null : theirs,
});

interface Booted {
  app: INestApplication;
  redis: BudgetRedis;
  accounts: ReturnType<typeof createSignalDb>['accounts'];
}

const apps: INestApplication[] = [];
let passwordHash = '';

async function boot(
  config: Record<string, string> = SHADOW,
  withSignals = true
): Promise<Booted> {
  const { db, accounts } = createSignalDb(config);
  const redis = new BudgetRedis();
  const prisma = {
    ...db,
    alert: objects({ userId: OTHER, condition: '{}' }),
    drawing: objects({ userId: OTHER }),
    drawingAlert: objects({ drawing: { userId: OTHER } }),
    notification: objects({ userId: OTHER }),
    userSession: { updateMany: async () => ({ count: 0 }) },
    securityAlert: {
      updateMany: async () => ({ count: 0 }),
      findFirst: async () => null,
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
    // The order the application registers them in.
    controllers: [
      AlertsController,
      LineAlertsController,
      DrawingsController,
      NotificationsController,
      UsersController,
      TwoFactorController,
      AdminThingsController,
      LimitedController,
    ],
    providers: [
      AlertsService,
      LineAlertsService,
      DrawingsService,
      NotificationsService,
      UsersService,
      TwoFactorService,
      { provide: APP_GUARD, useClass: ThrottlerGuard },
      { provide: APP_FILTER, useClass: AllExceptionsFilter },
    ],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })
  );
  await app.init();
  apps.push(app);
  return { app, redis, accounts };
}

interface Account {
  id: string;
  token: string;
}

let sequence = 0;

async function account(
  booted: Booted,
  row: Record<string, unknown> = {}
): Promise<Account> {
  sequence += 1;
  const id = `account-${sequence}`;
  const stored = {
    id,
    role: 'USER',
    tier: 'PRO',
    email: `${id}@example.com`,
    password: passwordHash,
    twoFactorEnabled: true,
    twoFactorSecret: encryptSecret('JBSWY3DPEHPK3PXP'),
    ...row,
  };
  booted.accounts.set(id, stored as never);
  const token = await encodeNextAuthToken(
    {
      id,
      email: `${id}@example.com`,
      tier: 'PRO',
      role: stored.role,
      isAffiliate: false,
      authTime: Math.floor(Date.now() / 1000),
    },
    SECRET
  );
  return { id, token };
}

/** Lets what runs after a response finish. */
const settle = (): Promise<unknown> =>
  new Promise((resolve) => setTimeout(resolve, 40));

type Method = 'get' | 'post' | 'patch' | 'delete';

interface Call {
  method: Method;
  path: string;
  body?: Record<string, unknown>;
}

async function send(
  booted: Booted,
  call: Call,
  who: Account,
  headers: Record<string, string> = {}
) {
  let sent = request(booted.app.getHttpServer())
    [call.method](call.path)
    .set('Authorization', `Bearer ${who.token}`)
    .set(headers);
  if (call.body) sent = sent.send(call.body);
  const response = await sent;
  await settle();
  const { timestamp, ...body } = response.body as Record<string, unknown>;
  return { status: response.status, body };
}

interface SecretCase extends Call {
  status: number;
  route: string;
  row?: Record<string, unknown>;
}

const NOT_YET = { twoFactorEnabled: false };
const newPassword = {
  currentPassword: TYPED,
  newPassword: 'Another-Password-2',
};

const SECRET_CASES: SecretCase[] = [
  {
    method: 'post',
    path: '/user/password',
    route: '/user/password',
    body: newPassword,
    status: 401,
  },
  ...['/user/2fa', '/auth/2fa'].flatMap((base): SecretCase[] => [
    {
      method: 'post',
      path: `${base}/verify-setup`,
      route: `${base}/verify-setup`,
      body: { code: '000000' },
      status: 400,
      row: NOT_YET,
    },
    {
      method: 'post',
      path: `${base}/backup-codes`,
      route: `${base}/backup-codes`,
      body: { password: TYPED },
      status: 401,
    },
    {
      method: 'post',
      path: `${base}/disable`,
      route: `${base}/disable`,
      body: { password: TYPED, code: '000000' },
      status: 401,
    },
    {
      method: 'post',
      path: `${base}/disable`,
      route: `${base}/disable`,
      body: { password: PASSWORD, code: '000000' },
      status: 400,
    },
  ]),
];

interface ObjectCase extends Call {
  route: string;
  kind: string;
  id: string;
  status: number;
}

const attach = (drawingId: string) => ({
  drawingId,
  targetLevel: 'price',
});

const objectCases = (
  id: string,
  status: number
): Array<Omit<ObjectCase, 'id' | 'status'> & Partial<ObjectCase>> =>
  [
    ['get', `/alerts/${id}`, '/alerts/:id', 'alert'],
    ['patch', `/alerts/${id}`, '/alerts/:id', 'alert', { isActive: false }],
    ['delete', `/alerts/${id}`, '/alerts/:id', 'alert'],
    ['post', '/alerts/line', '/alerts/line', 'drawing', attach(id)],
    [
      'patch',
      `/alerts/line/${id}`,
      '/alerts/line/:id',
      'line-alert',
      { oneShot: true },
    ],
    ['delete', `/alerts/line/${id}`, '/alerts/line/:id', 'line-alert'],
    [
      'patch',
      `/drawings/${id}`,
      '/drawings/:id',
      'drawing',
      { anchors: [{ time: 1, price: 2 }] },
    ],
    ['delete', `/drawings/${id}`, '/drawings/:id', 'drawing'],
    ['get', `/notifications/${id}`, '/notifications/:id', 'notification'],
    ['delete', `/notifications/${id}`, '/notifications/:id', 'notification'],
    [
      'post',
      `/notifications/${id}/read`,
      '/notifications/:id/read',
      'notification',
    ],
  ].map(([method, path, route, kind, body]) => ({
    method: method as Method,
    path: path as string,
    route: route as string,
    kind: kind as string,
    body: body as Record<string, unknown> | undefined,
    id,
    status,
  }));

const OBJECT_CASES: ObjectCase[] = [
  ...(objectCases('cotherobject1', 403) as ObjectCase[]),
  ...(objectCases('cmissingobject1', 404) as ObjectCase[]),
  // These two answer the same for another account's id and a missing one.
  {
    method: 'post',
    path: '/user/security-alerts/cotherobject1/read',
    route: '/user/security-alerts/:id/read',
    kind: 'security-alert',
    id: 'cotherobject1',
    status: 404,
  },
  {
    method: 'delete',
    path: '/user/sessions/cotherobject1',
    route: '/user/sessions/:id',
    kind: 'session',
    id: 'cotherobject1',
    status: 404,
  },
];

const original = {
  NEXTAUTH_SECRET: process.env['NEXTAUTH_SECRET'],
  TWO_FACTOR_ENCRYPTION_KEY: process.env['TWO_FACTOR_ENCRYPTION_KEY'],
  UB_KEYRING: process.env['UB_KEYRING'],
};

beforeAll(async () => {
  process.env['NEXTAUTH_SECRET'] = SECRET;
  process.env['TWO_FACTOR_ENCRYPTION_KEY'] = ENCRYPTION_KEY;
  process.env['UB_KEYRING'] = KEYRING;
  passwordHash = await bcrypt.hash(PASSWORD, 4);
});

afterAll(() => {
  for (const [name, value] of Object.entries(original)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

beforeEach(() => {
  clearUserActiveCache();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  jest.restoreAllMocks();
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('a wrong password or code sent to the service (UB-AUTH-001)', () => {
  it.each(SECRET_CASES)(
    '$path answers $status and is reported',
    async (entry) => {
      const booted = await boot();
      const plain = await boot(SHADOW, false);
      const user = await account(booted, entry.row);
      plain.accounts.set(user.id, booted.accounts.get(user.id)!);

      const answer = await send(booted, entry, user);

      expect(answer.status).toBe(entry.status);
      expect(answer).toEqual(await send(plain, entry, user));
      expect(booted.redis.signals()).toEqual([
        expect.objectContaining({
          src: 'operation-service',
          ruleId: 'UB-AUTH-001',
          userId: user.id,
          attributable: true,
          authKind: 'bearer',
          ctx: { method: 'POST', route: entry.route, status: entry.status },
        }),
      ]);
      const published = booted.redis.entries().join('');
      expect(published).not.toContain(TYPED);
      expect(published).not.toContain(PASSWORD);
      expect(published).not.toContain('000000');
    }
  );

  it.each(SECRET_CASES)(
    '$path answering $status to the web app is not reported',
    async (entry) => {
      const booted = await boot();
      const user = await account(booted, entry.row);

      const answer = await send(booted, entry, user, webHeader(user.token));

      expect(answer.status).toBe(entry.status);
      expect(booted.redis.added).toHaveLength(0);
    }
  );

  it('is worded as the shared list says, and no entry of it is unused', async () => {
    const booted = await boot();
    const answers = new Set<string>();
    const note = (answer: { status: number; body: Record<string, unknown> }) =>
      answers.add(`${answer.status} ${String(answer.body['message'])}`);
    for (const entry of SECRET_CASES) {
      note(await send(booted, entry, await account(booted, entry.row)));
    }
    const limited = await account(booted);
    for (let i = 0; i < 6; i += 1) {
      note(await send(booted, SECRET_CASES[0]!, limited));
    }

    expect([...answers].sort()).toEqual(
      UB_SECRET_REFUSALS.map(
        (refusal) => `${refusal.status} ${refusal.message}`
      ).sort()
    );
  });

  it.each([
    ['made up', 'a'.repeat(64)],
    ['made for another token', webHeader('another.token')['x-davintrade-web']!],
  ])('is reported when the header is %s', async (_case, value) => {
    const booted = await boot();
    const user = await account(booted);

    await send(booted, SECRET_CASES[0]!, user, { 'x-davintrade-web': value });

    expect(booted.redis.signals()).toHaveLength(1);
  });

  it('is reported when the limit refuses the try, and for the web app never', async () => {
    const booted = await boot();
    const direct = await account(booted);
    const viaWeb = await account(booted);
    const guess = SECRET_CASES[0]!;

    for (let i = 0; i < 6; i += 1) {
      await send(booted, guess, viaWeb, webHeader(viaWeb.token));
    }
    expect(booted.redis.added).toHaveLength(0);

    let last = 0;
    for (let i = 0; i < 6; i += 1) {
      last = (await send(booted, guess, direct)).status;
    }
    expect(last).toBe(429);
    expect(
      booted.redis
        .signals()
        .filter((signal) => signal['ruleId'] === 'UB-AUTH-001')
        .map((signal) => signal['ctx'].status)
    ).toEqual([401, 401, 401, 401, 401, 429]);
  });

  it.each([
    ['a right password', { ...newPassword, currentPassword: PASSWORD }],
    ['a request the schema refuses', { currentPassword: TYPED }],
  ])('is nothing for %s', async (_case, body) => {
    const booted = await boot();
    const user = await account(booted);
    booted.accounts.set(user.id, {
      ...booted.accounts.get(user.id)!,
      password: await bcrypt.hash('Another-Password-2', 4),
    } as never);

    await send(booted, { ...SECRET_CASES[0]!, body }, user);

    expect(
      booted.redis.signals().filter((signal) => signal['ctx'].status !== 401)
    ).toHaveLength(0);
  });

  it('is not reported for an administrator', async () => {
    const booted = await boot();
    const admin = await account(booted, { role: 'ADMIN' });
    await send(booted, SECRET_CASES[0]!, admin);
    expect(booted.redis.added).toHaveLength(0);
  });
});

describe('an object refused to a call sent to the service (UB-AUTHZ-002)', () => {
  it.each(OBJECT_CASES)(
    '$method $route answering $status is reported with a digest of the id',
    async (entry) => {
      const booted = await boot();
      const plain = await boot(SHADOW, false);
      const user = await account(booted);
      plain.accounts.set(user.id, booted.accounts.get(user.id)!);

      const answer = await send(booted, entry, user);

      expect(answer.status).toBe(entry.status);
      expect(answer).toEqual(await send(plain, entry, user));
      expect(booted.redis.signals()).toEqual([
        expect.objectContaining({
          src: 'operation-service',
          ruleId: 'UB-AUTHZ-002',
          userId: user.id,
          attributable: true,
          ctx: {
            method: entry.method.toUpperCase(),
            route: entry.route,
            status: entry.status,
          },
          evidence: { field: entry.kind, valueSha256: sha256(entry.id) },
        }),
      ]);
      expect(booted.redis.entries().join('')).not.toContain(entry.id);
    }
  );

  it.each(OBJECT_CASES)(
    '$method $route answering $status to the web app is not reported',
    async (entry) => {
      const booted = await boot();
      const user = await account(booted);

      const answer = await send(booted, entry, user, webHeader(user.token));

      expect(answer.status).toBe(entry.status);
      expect(booted.redis.added).toHaveLength(0);
    }
  );

  it('is not a refusal for the plan', async () => {
    const booted = await boot();
    const user = await account(booted, { tier: 'FREE' });

    const answer = await send(booted, OBJECT_CASES[1]!, user);

    expect(answer.status).toBe(403);
    expect(booted.redis.added).toHaveLength(0);
  });

  it('is not reported for a prefetch', async () => {
    const booted = await boot();
    const user = await account(booted);
    await send(booted, OBJECT_CASES[0]!, user, { 'Sec-Purpose': 'prefetch' });
    expect(booted.redis.added).toHaveLength(0);
  });

  it('is not reported for an administrator', async () => {
    const booted = await boot();
    const admin = await account(booted, { role: 'ADMIN' });
    await send(booted, OBJECT_CASES[0]!, admin);
    expect(booted.redis.added).toHaveLength(0);
  });
});

describe('the other rules', () => {
  it('still reports an admin route refused to the web app (UB-AUTHZ-001)', async () => {
    const booted = await boot();
    const user = await account(booted);

    const answer = await send(
      booted,
      { method: 'get', path: '/admin-things/all' },
      user,
      webHeader(user.token)
    );

    expect(answer.status).toBe(403);
    expect(booted.redis.signals()).toEqual([
      expect.objectContaining({ ruleId: 'UB-AUTHZ-001', userId: user.id }),
    ]);
  });

  it('does not count a web app call refused for its rate (UB-API-001)', async () => {
    const booted = await boot();
    const user = await account(booted);
    const call: Call = { method: 'get', path: '/limited-things' };

    await send(booted, call, user, webHeader(user.token));
    const refused = await send(booted, call, user, webHeader(user.token));

    expect(refused.status).toBe(429);
    expect(booted.redis.added).toHaveLength(0);

    await send(booted, call, user);
    expect(booted.redis.signals()).toEqual([
      expect.objectContaining({ ruleId: 'UB-API-001', userId: user.id }),
    ]);
  });
});

describe('the mode', () => {
  it.each([
    ['off', { 'user_ban.mode': 'off' }],
    ['never set', {}],
  ])('%s publishes nothing and counts nothing', async (_name, config) => {
    const booted = await boot(config);
    const user = await account(booted);

    await send(booted, SECRET_CASES[0]!, user);
    await send(booted, OBJECT_CASES[0]!, user);

    expect(booted.redis.added).toHaveLength(0);
    expect(booted.redis.counters.size).toBe(0);
  });

  it('shadow with Redis down for the emitter answers the same', async () => {
    const booted = await boot();
    const user = await account(booted);
    booted.redis.down = true;

    const answer = await send(booted, OBJECT_CASES[0]!, user);

    expect(answer.status).toBe(403);
    expect(booted.redis.added).toHaveLength(0);
  });
});

describe('what the engine records from direct calls', () => {
  async function engineRows(booted: Booted) {
    const { db, rows } = createDetectionDb(SHADOW);
    const redis = new FakeDetectionRedis();
    const engine = new DetectionEngine(
      db as unknown as PrismaService,
      { getClient: () => redis } as unknown as RedisService
    );
    for (const entry of booted.redis.entries()) await engine.process(entry);
    return rows;
  }

  it.each([
    [14, 0],
    [15, 1],
  ])('%i different alerts: %i record', async (count, records) => {
    const booted = await boot();
    const user = await account(booted);
    for (let i = 0; i < count; i += 1) {
      await send(booted, { method: 'get', path: `/alerts/cobject${i}` }, user);
    }

    const rows = await engineRows(booted);

    expect(rows).toHaveLength(records);
    if (records) expect(rows[0]!.severity).toBe('HIGH');
  });

  it.each([
    [7, 0],
    [8, 1],
  ])('%i wrong passwords: %i record', async (count, records) => {
    const booted = await boot();
    const user = await account(booted);
    for (let i = 0; i < count; i += 1) {
      await send(booted, SECRET_CASES[0]!, user);
    }

    const rows = await engineRows(booted);

    expect(rows).toHaveLength(records);
    if (records) expect(rows[0]!.severity).toBe('HIGH');
  });
});
