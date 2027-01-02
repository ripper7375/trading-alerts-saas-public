/**
 * Who may call what, over real HTTP (Milestone 3, D-5): the real JwtAuthGuard, AdminGuard,
 * RemittanceAgentGuard and StepUpGuard on the real controllers, with the services replaced.
 *
 *  - an agent is an ordinary user and NEVER reaches AdminGuard;
 *  - an inactive, banned, deleted or unapproved account is not an agent;
 *  - each step-up audience opens only its own side, once, and Redis down is a 503;
 *  - every admin route that changes anything carries the admin step-up.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { hkdfSync } from 'crypto';
import { EncryptJWT, SignJWT } from 'jose';
import request from 'supertest';

import { AdminGuard } from '../admin/admin.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  PAYOUT_STEP_UP_AUDIENCE_APPROVAL,
  PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN,
  PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_AGENT,
  PAYOUT_STEP_UP_ISSUER,
  PAYOUT_STEP_UP_PURPOSE,
  STEP_UP_AUDIENCE_METADATA,
  StepUpGuard,
} from '../auth/step-up.guard';
import { clearUserActiveCache } from '../auth/user-active.util';
import { IdempotencyInterceptor } from '../common/idempotency/idempotency.interceptor';
import { IdempotencyStore } from '../common/idempotency/idempotency.store';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

import { RemittanceAdminController } from './remittance-admin.controller';
import { RemittanceAdminOrdersService } from './remittance-admin-orders.service';
import { RemittanceAgentController } from './remittance-agent.controller';
import {
  RemittanceAgentGuard,
  RemittanceMfaGuard,
} from './remittance-agent.guard';
import { RemittanceAgentDeskService } from './remittance-agent-desk.service';
import { RemittanceAgentService } from './remittance-agent.service';
import { RemittanceConfigAdminService } from './remittance-config-admin.service';
import { RemittanceReviewService } from './remittance-review.service';
import { RemittanceTopupService } from './remittance-topup.service';
import { RemittanceTreasuryService } from './remittance-treasury.service';
import { RemittanceWithdrawalService } from './remittance-withdrawal.service';
import { TREASURY_IMPORT_MAX_ROWS } from './remittance.schemas';

const SECRET = 'remittance-e2e-secret-0123456789abcdef';

interface Account {
  role: string;
  accountStatus: string;
  isActive: boolean;
  deletedAt: Date | null;
}
const accounts = new Map<string, Account>();
const agents = new Map<string, { id: string; status: string }>();
let agentLookupDown = false;
let redisDown = false;
const spent = new Set<string>();

const prisma = {
  user: {
    findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
      const row = accounts.get(where.id);
      return row
        ? {
            ...row,
            sessionVersion: 0,
            tier: 'FREE',
            twoFactorEnabled: true,
          }
        : null;
    }),
  },
  userSession: { findUnique: jest.fn(async () => null) },
  remittanceAgent: {
    findUnique: jest.fn(async ({ where }: { where: { userId: string } }) => {
      if (agentLookupDown) throw new Error('database down');
      return agents.get(where.userId) ?? null;
    }),
  },
};

const redis = {
  getClient: () => ({
    set: async (key: string) => {
      if (redisDown) throw new Error('redis down');
      if (spent.has(key)) return null;
      spent.add(key);
      return 'OK';
    },
  }),
};

const answer = jest.fn(async () => ({ ok: true }));
const serviceStub = (...names: string[]) =>
  Object.fromEntries(names.map((name) => [name, answer]));

let app: INestApplication;
let sequence = 0;

beforeAll(async () => {
  process.env['NEXTAUTH_SECRET'] = SECRET;
  const moduleRef = await Test.createTestingModule({
    controllers: [RemittanceAdminController, RemittanceAgentController],
    providers: [
      { provide: PrismaService, useValue: prisma },
      { provide: RedisService, useValue: redis },
      { provide: IdempotencyStore, useValue: {} },
      RemittanceMfaGuard,
      {
        provide: RemittanceReviewService,
        useValue: serviceStub(
          'confirm',
          'pendingClearing',
          'reject',
          'amountMismatch',
          'adminConfirm',
          'adminReject'
        ),
      },
      {
        provide: RemittanceAdminOrdersService,
        useValue: serviceStub('list', 'detail'),
      },
      {
        provide: RemittanceAgentDeskService,
        useValue: serviceStub(
          'availability',
          'updateAvailability',
          'queue',
          'wallet',
          'railAccounts',
          'funding'
        ),
      },
      {
        provide: RemittanceAgentService,
        useValue: serviceStub(
          'list',
          'detail',
          'create',
          'recordCreditReview',
          'changeStatus',
          'adminRailAccountAction',
          'agentRailAccountAction'
        ),
      },
      {
        provide: RemittanceConfigAdminService,
        useValue: serviceStub('view', 'updateSettings', 'upsertCountry'),
      },
      {
        provide: RemittanceTopupService,
        useValue: serviceStub('list', 'submit', 'confirm', 'reject'),
      },
      {
        provide: RemittanceTreasuryService,
        useValue: serviceStub('import'),
      },
      {
        provide: RemittanceWithdrawalService,
        useValue: serviceStub(
          'list',
          'request',
          'approve',
          'markPaid',
          'reject',
          'reveal'
        ),
      },
    ],
  })
    .overrideInterceptor(IdempotencyInterceptor)
    .useValue({
      intercept: (_c: unknown, next: { handle: () => unknown }) =>
        next.handle(),
    })
    .compile();
  app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix('v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })
  );
  await app.init();
});

afterAll(() => app.close());

beforeEach(() => {
  clearUserActiveCache();
  agentLookupDown = false;
  redisDown = false;
  answer.mockClear();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

async function signIn(
  account: Partial<Account> = {},
  agent?: string,
  mfa = true
): Promise<{ id: string; bearer: string }> {
  sequence += 1;
  const id = `account-${sequence}`;
  accounts.set(id, {
    role: 'USER',
    accountStatus: 'ACTIVE',
    isActive: true,
    deletedAt: null,
    ...account,
  });
  if (agent) agents.set(id, { id: `agent-${sequence}`, status: agent });

  const key = new Uint8Array(
    hkdfSync('sha256', SECRET, '', 'NextAuth.js Generated Encryption Key', 32)
  );
  const token = await new EncryptJWT({
    id,
    email: `${id}@example.com`,
    tier: 'FREE',
    role: account.role ?? 'USER',
    isAffiliate: false,
    authTime: Math.floor(Date.now() / 1000),
    mfa,
  })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt()
    .setExpirationTime('1h')
    .encrypt(key);
  return { id, bearer: `Bearer ${token}` };
}

async function stepUp(userId: string, audience: string): Promise<string> {
  sequence += 1;
  return new SignJWT({ purpose: PAYOUT_STEP_UP_PURPOSE })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(PAYOUT_STEP_UP_ISSUER)
    .setAudience(audience)
    .setSubject(userId)
    .setJti(`jti-${sequence}`)
    .setIssuedAt()
    .setExpirationTime('100s')
    .sign(new TextEncoder().encode(SECRET));
}

const TOPUP = {
  rail: 'WISE_BUSINESS',
  txHashOrProviderRef: 'wise-ref-1',
  expectedUsdValue: '500',
};
const WITHDRAWAL = {
  amountUsdt: '10',
  rail: 'WISE_BUSINESS',
  destination: 'agent@example.com',
};

const post = (path: string, bearer: string, body: object, token?: string) => {
  const call = request(app.getHttpServer())
    .post(`/v1/remittance${path}`)
    .set('Authorization', bearer);
  if (token) call.set('X-Payout-Step-Up', token);
  return call.send(body);
};

describe('agent routes', () => {
  it('let an active agent in without ever running AdminGuard', async () => {
    const admin = jest.spyOn(AdminGuard.prototype, 'canActivate');
    const agent = await signIn({}, 'ACTIVE');

    const response = await post('/agent/topups', agent.bearer, TOPUP);

    expect(response.status).toBe(201);
    expect(admin).not.toHaveBeenCalled();
  });

  it.each([
    ['is no agent', {}, undefined],
    ['is only an applicant', {}, 'APPLICANT'],
    ['is suspended as an agent', {}, 'SUSPENDED'],
    ['is terminating', {}, 'TERMINATING'],
    ['has a terminated account', { accountStatus: 'TERMINATED' }, 'ACTIVE'],
  ] as const)('refuse a user who %s (403)', async (_l, account, status) => {
    const user = await signIn(account, status);

    const response = await post('/agent/topups', user.bearer, TOPUP);

    expect(response.status).toBe(403);
    expect(answer).not.toHaveBeenCalled();
  });

  it.each([
    ['locked', { isActive: false }],
    ['soft-deleted', { deletedAt: new Date() }],
    ['banned', { accountStatus: 'BANNED' }],
  ])('refuse a %s account before the agent check', async (_l, account) => {
    const user = await signIn(account, 'ACTIVE');

    const response = await post('/agent/topups', user.bearer, TOPUP);

    expect([401, 403]).toContain(response.status);
    expect(answer).not.toHaveBeenCalled();
  });

  it('hold the desk routes (Milestone 4a) to the same agent guard', async () => {
    // Each request is made only when called: supertest closes the server after each one.
    const calls = (bearer: string) => [
      ...['availability', 'queue', 'wallet', 'rail-accounts', 'funding'].map(
        (path) => () =>
          request(app.getHttpServer())
            .get(`/v1/remittance/agent/${path}`)
            .set('Authorization', bearer)
      ),
      () => post('/agent/availability', bearer, { isOnline: true }),
    ];
    const customer = await signIn();
    const agent = await signIn({}, 'ACTIVE');

    for (const call of calls(customer.bearer)) {
      expect((await call()).status).toBe(403);
    }
    expect(answer).not.toHaveBeenCalled();
    for (const call of calls(agent.bearer)) {
      expect([200, 201]).toContain((await call()).status);
    }
    expect(answer).toHaveBeenCalledTimes(6);
  });

  const DECISIONS = [
    ['confirm', { bankChecked: true }],
    ['pending-clearing', { hours: 24 }],
    ['reject', { reasonCode: 'NOT_RECEIVED' }],
    ['amount-mismatch', { actualReceivedLocal: '100.00' }],
  ] as const;
  const ORDER = '/agent/orders/RMT-PH-20270102-AAAA1111';

  const decide = (
    action: string,
    bearer: string,
    body: object,
    key: string | null = 'key-1'
  ) => {
    const call = request(app.getHttpServer())
      .post(`/v1/remittance${ORDER}/${action}`)
      .set('Authorization', bearer);
    if (key) call.set('Idempotency-Key', key);
    return call.send(body);
  };

  it.each(DECISIONS)(
    'hold %s to the agent guard, without a per-click code',
    async (action, body) => {
      const customer = await signIn();
      const agent = await signIn({}, 'ACTIVE');

      expect((await decide(action, customer.bearer, body)).status).toBe(403);
      expect(answer).not.toHaveBeenCalled();
      expect((await decide(action, agent.bearer, body)).status).toBe(200);
      expect(answer).toHaveBeenCalledTimes(1);
    }
  );

  it('confirm only from a two-factor session, with a key and the bank check', async () => {
    const without = await signIn({}, 'ACTIVE', false);
    const refused = await decide('confirm', without.bearer, {
      bankChecked: true,
    });
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('REMITTANCE_2FA_SESSION_REQUIRED');

    const agent = await signIn({}, 'ACTIVE');
    const noKey = await decide(
      'confirm',
      agent.bearer,
      { bankChecked: true },
      null
    );
    expect(noKey.status).toBe(400);
    expect(noKey.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    for (const body of [{}, { bankChecked: false }]) {
      expect((await decide('confirm', agent.bearer, body)).status).toBe(400);
    }
    expect(answer).not.toHaveBeenCalled();
  });

  it('answer 503 when the agent cannot be checked', async () => {
    const user = await signIn({}, 'ACTIVE');
    agentLookupDown = true;

    const response = await post('/agent/topups', user.bearer, TOPUP);

    expect(response.status).toBe(503);
    expect(answer).not.toHaveBeenCalled();
  });

  it.each([
    ['/agent/withdrawals', WITHDRAWAL],
    ['/agent/rail-accounts', { action: 'pause', railAccountId: 'r1' }],
  ])('%s needs the agent step-up (403)', async (path, body) => {
    const user = await signIn({}, 'ACTIVE');

    for (const token of [
      undefined,
      await stepUp(user.id, PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN),
      await stepUp(user.id, PAYOUT_STEP_UP_AUDIENCE_APPROVAL),
      await stepUp('someone-else', PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_AGENT),
    ]) {
      const response = await post(path, user.bearer, body, token);
      expect(response.status).toBe(403);
      expect(response.body.code).toBe('PAYOUT_STEP_UP_REQUIRED');
    }
    expect(answer).not.toHaveBeenCalled();
  });

  it('spend the step-up once, and answer 503 while Redis is down', async () => {
    const user = await signIn({}, 'ACTIVE');
    const token = await stepUp(
      user.id,
      PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_AGENT
    );

    const first = await post(
      '/agent/withdrawals',
      user.bearer,
      WITHDRAWAL,
      token
    );
    const replay = await post(
      '/agent/withdrawals',
      user.bearer,
      WITHDRAWAL,
      token
    );
    redisDown = true;
    const down = await post(
      '/agent/withdrawals',
      user.bearer,
      WITHDRAWAL,
      await stepUp(user.id, PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_AGENT)
    );

    expect([first.status, replay.status, down.status]).toEqual([201, 403, 503]);
    expect(answer).toHaveBeenCalledTimes(1);
  });
});

describe('admin routes', () => {
  const REASON = { reason: 'checked' };

  it('refuse an agent, whatever token it carries (403)', async () => {
    const agent = await signIn({}, 'ACTIVE');

    const response = await post(
      '/admin/topups/t1/reject',
      agent.bearer,
      REASON,
      await stepUp(agent.id, PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
    );

    expect(response.status).toBe(403);
    expect(answer).not.toHaveBeenCalled();
  });

  it('resolve an order only with the admin step-up and a key', async () => {
    const admin = await signIn({ role: 'ADMIN' });
    const resolve = async (key: string | null, token?: string) => {
      const call = request(app.getHttpServer())
        .post('/v1/remittance/admin/orders/RMT-PH-20270102-AAAA1111/resolve')
        .set('Authorization', admin.bearer);
      if (token) call.set('X-Payout-Step-Up', token);
      if (key) call.set('Idempotency-Key', key);
      return call.send({ action: 'reject', reason: 'checked' });
    };
    const token = () =>
      stepUp(admin.id, PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN);

    expect((await resolve('k')).status).toBe(403);
    expect((await resolve(null, await token())).status).toBe(400);
    expect(answer).not.toHaveBeenCalled();
    expect((await resolve('k', await token())).status).toBe(200);
    expect(answer).toHaveBeenCalledTimes(1);
  });

  it('take a full treasury batch of the longest rows, and no more', async () => {
    const admin = await signIn({ role: 'ADMIN' });
    const row = {
      direction: 'EXCHANGE_TRANSFER',
      rail: 'USDT',
      network: 'ARBITRUM',
      asset: 'A'.repeat(10),
      amount: '999999999999.99999999',
      fee: '999999999999.99999999',
      txHashOrRef: 'f'.repeat(128),
      valueThb: '999999999999.99',
      valueUsd: '999999999999.99',
      txDateUtc: '2027-01-02T23:59:59.999999+07:00',
    };
    const send = async (count: number) =>
      post(
        '/admin/treasury/import',
        admin.bearer,
        { rows: Array.from({ length: count }, () => row) },
        await stepUp(admin.id, PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
      );

    expect((await send(TREASURY_IMPORT_MAX_ROWS)).status).toBe(200);
    expect((await send(TREASURY_IMPORT_MAX_ROWS + 1)).status).toBe(400);
  });

  it('need the ADMIN step-up: none and the agent one are 403', async () => {
    const admin = await signIn({ role: 'ADMIN' });

    for (const token of [
      undefined,
      await stepUp(admin.id, PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_AGENT),
      await stepUp(admin.id, PAYOUT_STEP_UP_AUDIENCE_APPROVAL),
    ]) {
      const response = await post(
        '/admin/topups/t1/reject',
        admin.bearer,
        REASON,
        token
      );
      expect(response.status).toBe(403);
    }
    expect(answer).not.toHaveBeenCalled();

    const allowed = await post(
      '/admin/topups/t1/reject',
      admin.bearer,
      REASON,
      await stepUp(admin.id, PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
    );
    expect(allowed.status).toBe(200);
  });

  /** RequestMethod: GET is 0; everything else changes or reveals something. */
  it('put the admin step-up, after the role guards, on every non-GET handler', () => {
    const proto = RemittanceAdminController.prototype as unknown as Record<
      string,
      object
    >;
    const handlers = Object.getOwnPropertyNames(proto)
      .filter((name) => name !== 'constructor')
      .map((name) => proto[name] as object)
      .filter((fn) => Reflect.hasMetadata(METHOD_METADATA, fn));
    const mutations = handlers.filter(
      (fn) => Reflect.getMetadata(METHOD_METADATA, fn) !== 0
    );

    expect(mutations.length).toBe(14);
    for (const fn of mutations) {
      expect(Reflect.getMetadata(GUARDS_METADATA, fn)).toEqual([StepUpGuard]);
      expect(Reflect.getMetadata(STEP_UP_AUDIENCE_METADATA, fn)).toBe(
        PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN
      );
    }
    expect(
      Reflect.getMetadata(GUARDS_METADATA, RemittanceAdminController)
    ).toEqual([JwtAuthGuard, AdminGuard]);
    expect(
      Reflect.getMetadata(GUARDS_METADATA, RemittanceAgentController)
    ).toEqual([JwtAuthGuard, RemittanceAgentGuard]);
  });
});
