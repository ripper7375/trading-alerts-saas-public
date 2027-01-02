/**
 * UB-3a: the internal user-ban routes through a real Nest HTTP pipeline, with the service's
 * validation pipe and exception filter and the REAL guards. Only an administrator's own session
 * opens them (order UB-3, K1); `adminId` comes from that session.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import hkdf from '@panva/hkdf';
import { EncryptJWT, SignJWT } from 'jose';
import request from 'supertest';

import { clearUserActiveCache } from '../auth/user-active.util';
import { AllExceptionsFilter } from '../common/filters/all-exceptions.filter';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

import { UserBanController } from './user-ban.controller';
import { BanBillingService } from './ban-billing.service';
import { SignalReviewService } from './signal-review.service';
import { UserBanService } from './user-ban.service';

const SECRET = 'test-nextauth-secret-value-not-real';
const SVC_TOKEN = 'svc-token-for-tests';
const REF = 'BC-ABC123';

const account = (role: string, twoFactorEnabled: boolean) => ({
  isActive: true,
  deletedAt: null,
  sessionVersion: 0,
  role,
  tier: 'FREE',
  accountStatus: 'ACTIVE',
  twoFactorEnabled,
});

const ACCOUNTS: Record<string, ReturnType<typeof account>> = {
  'admin-1': account('ADMIN', true),
  'admin-no2fa': account('ADMIN', false),
  'user-1': account('USER', true),
};

async function sessionToken(
  id: string,
  claims: Record<string, unknown> = {}
): Promise<string> {
  const key = await hkdf(
    'sha256',
    SECRET,
    '',
    'NextAuth.js Generated Encryption Key',
    32
  );
  return new EncryptJWT({
    id,
    email: `${id}@example.com`,
    role: ACCOUNTS[id]?.role,
    tier: 'FREE',
    authTime: Math.floor(Date.now() / 1000),
    mfa: true,
    ...claims,
  })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt()
    .setExpirationTime('1h')
    .encrypt(key);
}

let proofs = 0;
function stepUpProof(subject = 'admin-1'): Promise<string> {
  proofs += 1;
  return new SignJWT({ purpose: 'user_ban_stepup' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer('davintrade-2fa')
    .setAudience('operation-service:user-ban')
    .setSubject(subject)
    .setJti(`jti-${proofs}`)
    .setIssuedAt()
    .setExpirationTime('120s')
    .sign(new TextEncoder().encode(SECRET));
}

const versioned = { caseRef: REF, expectedVersion: 0 };

/** Every route with a body it accepts, the service method behind it and what that method gets. */
const ROUTES = [
  {
    route: 'ban',
    method: 'manualBan',
    body: { userId: 'u1', reason: 'SQL probing' },
    stepUp: false,
    asAdmin: true,
  },
  {
    route: 'unban',
    method: 'unban',
    body: { ...versioned, note: 'false positive' },
    stepUp: false,
    asAdmin: true,
  },
  {
    route: 'terminate',
    method: 'terminate',
    body: {
      ...versioned,
      reason: 'repeated attacks',
      confirmation: `TERMINATE ${REF}`,
    },
    stepUp: true,
    asAdmin: true,
  },
  {
    route: 'cancel-termination-request',
    method: 'cancelTerminationRequest',
    body: versioned,
    stepUp: false,
    asAdmin: true,
  },
  {
    route: 'undo-terminate',
    method: 'undoTerminate',
    body: versioned,
    stepUp: true,
    asAdmin: true,
  },
  {
    route: 'keep-suspended',
    method: 'keepSuspended',
    body: { ...versioned, note: 'the evidence holds' },
    stepUp: false,
    asAdmin: true,
  },
  {
    route: 'resync',
    method: 'resync',
    body: { caseRef: REF },
    stepUp: false,
    asAdmin: false,
  },
  {
    route: 'seen',
    method: 'markSeen',
    body: { caseRef: REF },
    stepUp: false,
    asAdmin: false,
  },
  {
    route: 'note',
    method: 'addNote',
    body: { caseRef: REF, text: 'checked by hand' },
    stepUp: false,
    asAdmin: true,
  },
  {
    route: 'billing-pause',
    method: 'pause',
    body: { ...versioned, reason: 'renewal is close' },
    stepUp: false,
    asAdmin: true,
  },
  {
    route: 'billing-resume',
    method: 'resume',
    body: { ...versioned, reason: 'agreed with the customer' },
    stepUp: false,
    asAdmin: true,
  },
  {
    route: 'allow-signup',
    method: 'allowSignup',
    body: { signupRef: 'SB-ABC123', reason: 'spoke to the person' },
    stepUp: false,
    asAdmin: true,
  },
  {
    route: 'remove-block-entry',
    method: 'removeBlockEntry',
    body: { entryId: 'entry-1', reason: 'a shared office address' },
    stepUp: true,
    asAdmin: true,
  },
  {
    route: 'review-signals',
    method: 'review',
    body: {
      userId: 'u1',
      verdict: 'false_positive',
      note: 'an ordinary client retrying',
      seenAt: '2027-01-02T10:00:00.000Z',
    },
    stepUp: false,
    asAdmin: true,
  },
] as const;

const bodyOf = (route: string): Record<string, unknown> => ({
  ...ROUTES.find((entry) => entry.route === route)!.body,
});

describe('UserBanController (admin routes)', () => {
  let app: INestApplication;
  const originalSecret = process.env['NEXTAUTH_SECRET'];
  const originalSvcToken = process.env['SVC_TOKEN'];
  const service = Object.fromEntries(
    ROUTES.map(({ method }) => [method, jest.fn()])
  ) as Record<(typeof ROUTES)[number]['method'], jest.Mock>;

  const spent = new Set<string>();
  const redisClient = {
    status: 'ready',
    set: async (key: string) => {
      if (spent.has(key)) return null;
      spent.add(key);
      return 'OK';
    },
  };
  const prisma = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        ACCOUNTS[where.id] ?? null,
    },
  };

  const post = async (
    route: string,
    body: object,
    options: { token?: string | null; proof?: string | null } = {}
  ) => {
    const token =
      options.token === undefined
        ? await sessionToken('admin-1')
        : options.token;
    const proof =
      options.proof === undefined ? await stepUpProof() : options.proof;
    let call = request(app.getHttpServer())
      .post(`/internal/user-ban/${route}`)
      .send(body);
    if (token !== null) call = call.set('Authorization', `Bearer ${token}`);
    if (proof !== null) call = call.set('X-UserBan-Step-Up', proof);
    return call;
  };

  const noServiceCall = (): void => {
    for (const mock of Object.values(service)) {
      expect(mock).not.toHaveBeenCalled();
    }
  };

  beforeAll(async () => {
    process.env['NEXTAUTH_SECRET'] = SECRET;
    process.env['SVC_TOKEN'] = SVC_TOKEN;
    const moduleRef = await Test.createTestingModule({
      controllers: [UserBanController],
      providers: [
        { provide: UserBanService, useValue: service },
        { provide: BanBillingService, useValue: service },
        { provide: SignalReviewService, useValue: service },
        { provide: PrismaService, useValue: prisma },
        {
          provide: RedisService,
          useValue: { getClient: () => redisClient },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      })
    );
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    if (originalSecret === undefined) delete process.env['NEXTAUTH_SECRET'];
    else process.env['NEXTAUTH_SECRET'] = originalSecret;
    if (originalSvcToken === undefined) delete process.env['SVC_TOKEN'];
    else process.env['SVC_TOKEN'] = originalSvcToken;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    clearUserActiveCache();
    redisClient.status = 'ready';
    for (const mock of Object.values(service)) {
      mock.mockResolvedValue({ caseRef: REF });
    }
  });

  describe.each(ROUTES)(
    'POST $route',
    ({ route, method, body, stepUp, asAdmin }) => {
      it.each<[string, () => Promise<string | null>, number, string | null]>([
        ['no token', async () => null, 401, null],
        ['the service token', async () => SVC_TOKEN, 401, null],
        [
          'a user who is no admin',
          () => sessionToken('user-1'),
          403,
          'ADMIN_REQUIRED',
        ],
        [
          'an admin without two-factor',
          () => sessionToken('admin-no2fa'),
          403,
          'ADMIN_2FA_REQUIRED',
        ],
        [
          'an admin session with no second factor',
          () => sessionToken('admin-1', { mfa: undefined }),
          403,
          'ADMIN_MFA_REQUIRED',
        ],
      ])('refuses %s', async (_name, token, status, error) => {
        const response = await post(route, body, { token: await token() });

        expect(response.status).toBe(status);
        if (error) expect(response.body.error).toBe(error);
        noServiceCall();
      });

      it('takes the admin from the session, never from the body', async () => {
        const proof = stepUp ? await stepUpProof() : null;

        const response = await post(route, body, { proof });

        expect(response.status).toBe(200);
        expect(service[method]).toHaveBeenCalledWith({
          ...body,
          ...(asAdmin ? { adminId: 'admin-1' } : {}),
          ...(stepUp ? { stepUpToken: proof } : {}),
        });
        jest.clearAllMocks();

        const forged = await post(route, { ...body, adminId: 'admin-2' });

        expect(forged.status).toBe(400);
        noServiceCall();
      });
    }
  );

  it('is not opened by the appeal ticket of a suspended person', async () => {
    const response = await request(app.getHttpServer())
      .post('/internal/user-ban/unban')
      .set('x-ban-appeal-ticket', 'whatever-it-holds')
      .send(bodyOf('unban'));

    expect(response.status).toBe(401);
    noServiceCall();
  });

  describe.each(['terminate', 'undo-terminate', 'remove-block-entry'])(
    '%s step-up',
    (route) => {
      it('is refused without a proof, and with another admin’s', async () => {
        for (const proof of [null, await stepUpProof('admin-2')]) {
          const response = await post(route, bodyOf(route), { proof });

          expect(response.status).toBe(401);
          expect(response.body.error).toBe('STEP_UP_REQUIRED');
        }
        noServiceCall();
      });

      it('opens one call only', async () => {
        const proof = await stepUpProof();

        expect((await post(route, bodyOf(route), { proof })).status).toBe(200);
        expect((await post(route, bodyOf(route), { proof })).status).toBe(401);
      });

      it('fails closed while Redis is down', async () => {
        redisClient.status = 'reconnecting';

        const response = await post(route, bodyOf(route));

        expect(response.status).toBe(503);
        expect(response.body.error).toBe('STEP_UP_UNAVAILABLE');
        noServiceCall();
      });
    }
  );

  it.each([
    'unban',
    'terminate',
    'cancel-termination-request',
    'undo-terminate',
  ])('%s needs the version of the case', async (route) => {
    for (const expectedVersion of [undefined, -1, 1.5, '0']) {
      const response = await post(route, {
        ...bodyOf(route),
        expectedVersion,
      });

      expect(response.status).toBe(400);
    }
    noServiceCall();
  });

  it.each<[string, string, Record<string, unknown>]>([
    ['no user', 'ban', { reason: 'SQL probing' }],
    ['no reason', 'ban', { userId: 'u1' }],
    [
      'a reason of control characters',
      'ban',
      { userId: 'u1', reason: 'ab\u0000\u0007\u202E' },
    ],
    ['a blank reason', 'ban', { userId: 'u1', reason: '     ' }],
    [
      'an unknown field',
      'ban',
      { userId: 'u1', reason: 'SQL probing', trigger: 'AUTO_CRITICAL' },
    ],
    ['a case reference that is not one', 'resync', { caseRef: "x' OR 1=1" }],
    ['a note that is too short', 'note', { caseRef: REF, text: 'ab' }],
    [
      'a note that is too long',
      'note',
      { caseRef: REF, text: 'a'.repeat(1001) },
    ],
    [
      'a sign-up reference that is not one',
      'allow-signup',
      { signupRef: 'BC-ABC123', reason: 'spoke to the person' },
    ],
    ['an allowance with no reason', 'allow-signup', { signupRef: 'SB-ABC123' }],
    [
      'a verdict that is not one',
      'review-signals',
      {
        userId: 'u1',
        verdict: 'unsure',
        note: 'checked',
        seenAt: '2027-01-02T10:00:00.000Z',
      },
    ],
    [
      'a review with no note',
      'review-signals',
      { userId: 'u1', verdict: 'real', seenAt: '2027-01-02T10:00:00.000Z' },
    ],
    [
      'a review with no time',
      'review-signals',
      { userId: 'u1', verdict: 'real', note: 'checked' },
    ],
    [
      'an entry id that is too long',
      'remove-block-entry',
      { entryId: 'e'.repeat(65), reason: 'a shared office address' },
    ],
    ['a removal with no reason', 'remove-block-entry', { entryId: 'entry-1' }],
  ])('rejects %s', async (_name, route, body) => {
    const response = await post(route, body);

    expect(response.status).toBe(400);
    noServiceCall();
  });

  it.each<[string, string]>([
    ['ban', 'reason'],
    ['unban', 'note'],
    ['terminate', 'reason'],
    ['note', 'text'],
    ['keep-suspended', 'note'],
    ['allow-signup', 'reason'],
    ['remove-block-entry', 'reason'],
  ])(
    '%s strips control and bidirectional characters from %s',
    async (route, field) => {
      const method = ROUTES.find((entry) => entry.route === route)!.method;

      await post(route, {
        ...bodyOf(route),
        [field]: ' \u202Efirst\u0000 line\u2066\r\nsecond\u009F\u200F ',
      });

      expect(service[method]).toHaveBeenCalledWith(
        expect.objectContaining({ [field]: 'first line\nsecond' })
      );
    }
  );
});
