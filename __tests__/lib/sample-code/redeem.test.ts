/**
 * @jest-environment node
 */

/**
 * `redeemSampleCode` (free samples Milestone 2): the decision table of blueprint
 * §7.3 / §7.4, the guardrail matrix of §8.2, the keyed hashes, the shared
 * throttle and what is (never) stored or logged.
 *
 * The database is mocked; the serialisation itself is in `redeem.db.test.ts`.
 *
 * @module __tests__/lib/sample-code/redeem.test
 */

type Row = Record<string, unknown>;

const mockTx = {
  $queryRaw: jest.fn(),
  $executeRaw: jest.fn(),
  user: { findUnique: jest.fn(), updateMany: jest.fn() },
  subscription: { findUnique: jest.fn() },
  trialGrant: { findUnique: jest.fn(), create: jest.fn() },
  verifiedIdentity: { findUnique: jest.fn(), create: jest.fn() },
  sampleCode: {
    findUnique: jest.fn(),
    count: jest.fn(),
    updateMany: jest.fn(),
  },
  resellerProfile: { findUnique: jest.fn() },
  resellerContract: { findFirst: jest.fn() },
  notification: { create: jest.fn() },
  resellerAuditLog: { create: jest.fn() },
  outboxEvent: { create: jest.fn() },
};

const mockDb = {
  user: { findUnique: jest.fn() },
  sampleCode: { findUnique: jest.fn() },
  fraudAlert: { create: jest.fn() },
  $transaction: jest.fn(),
};

const mockReserve = jest.fn();
const mockRelease = jest.fn();
const mockRecord = jest.fn();
const mockSettings = jest.fn();

jest.mock('server-only', () => ({}));
// A getter: the real throttle module is loaded for `ipThrottleKey` before
// `mockDb` is initialised.
jest.mock('@/lib/db/prisma', () => ({
  get prisma() {
    return mockDb;
  },
}));
jest.mock('@/lib/sample-code/config', () => ({
  getSampleCodeSettings: (...a: unknown[]) => mockSettings(...a),
}));
jest.mock('@/lib/reseller/redeem-throttle', () => {
  const actual = jest.requireActual('@/lib/reseller/redeem-throttle');
  return {
    RedeemThrottleUnavailableError: actual.RedeemThrottleUnavailableError,
    ipThrottleKey: actual.ipThrottleKey,
    reserveRedeemAttempt: (...a: unknown[]) => mockReserve(...a),
    releaseRedeemAttempt: (...a: unknown[]) => mockRelease(...a),
    recordRedeemFailure: (...a: unknown[]) => mockRecord(...a),
  };
});

import { RedeemThrottleUnavailableError } from '@/lib/reseller/redeem-throttle';
import { SAMPLE_CONSENT_VERSION } from '@/lib/sample-code/consent';
import {
  canonicalSampleEmail,
  redeemSampleCode,
  sampleDeviceHash,
  sampleEmailHash,
  sampleIpHash,
  type SampleRedeemInput,
} from '@/lib/sample-code/redeem';
import { hashIdentity } from '@/lib/trial/identity-hash';

const KEY = 'k'.repeat(32);
const NOW = new Date('2026-12-22T12:00:00.000Z');
const DAY = 86_400_000;
const CODE = 'FREE-TON-ABCDEFGHJK';
const EMAIL = 'a.b+x@gmail.com';
const IP = '203.0.113.9';
const DEVICE = 'd'.repeat(32);

const SETTINGS = {
  effectiveEnabled: true,
  settings: {
    maxRedemptionsPerDevice: { value: 1 },
    ipAlertThreshold24h: { value: 3 },
    ipBlockThreshold24h: { value: 10 },
    // the link check is off: `redeem-link.test.ts` covers it switched on
    linkCheckEnabled: { value: false },
    linkCheckEnforce: { value: false },
    linkCheckExemptUserIds: { value: '' },
  },
};

interface World {
  user: Row;
  subscription: Row | null;
  trial: Row | null;
  identity: Row | null;
  code: Row | null;
  profile: Row | null;
  contract: Row | null;
  fromDevice: number;
  fromAddress: number;
}

function world(over: Partial<World> = {}): World {
  return {
    user: {
      email: EMAIL,
      emailVerified: new Date('2026-12-01'),
      isActive: true,
      deletedAt: null,
      role: 'USER',
      tier: 'FREE',
      accountStatus: 'ACTIVE',
      hasUsedFreeTrial: false,
      hasUsedStripeTrial: false,
      trialStatus: 'NOT_STARTED',
      trialEndDate: null,
    },
    subscription: null,
    trial: null,
    identity: null,
    code: {
      id: 'sc1',
      code: CODE,
      sequenceLabel: 'FS-20261222-7Q4K-001',
      batchId: 'b1',
      status: 'ACTIVE',
      expiresAt: new Date(NOW.getTime() + 30 * DAY),
      trialDays: 7,
      holderType: 'RESELLER',
      holderUserId: 'creator',
      holderResellerId: 'r1',
    },
    profile: { userId: 'creator', status: 'ACTIVE' },
    contract: { id: 'c1' },
    fromDevice: 0,
    fromAddress: 0,
    ...over,
  };
}

function arrange(w: World): void {
  mockDb.user.findUnique.mockResolvedValue({
    id: 'u1',
    isActive: w.user['isActive'],
    deletedAt: w.user['deletedAt'],
  });
  mockDb.sampleCode.findUnique.mockResolvedValue(w.code);
  mockTx.user.findUnique.mockResolvedValue(w.user);
  mockTx.subscription.findUnique.mockResolvedValue(w.subscription);
  mockTx.trialGrant.findUnique.mockResolvedValue(w.trial);
  mockTx.verifiedIdentity.findUnique.mockResolvedValue(w.identity);
  mockTx.sampleCode.findUnique.mockResolvedValue(w.code);
  mockTx.resellerProfile.findUnique.mockResolvedValue(w.profile);
  mockTx.resellerContract.findFirst.mockResolvedValue(w.contract);
  mockTx.sampleCode.count.mockImplementation(
    async ({ where }: { where: Row }) =>
      'redeemerDeviceHash' in where ? w.fromDevice : w.fromAddress
  );
}

function input(over: Partial<SampleRedeemInput> = {}): SampleRedeemInput {
  return {
    userId: 'u1',
    rawCode: CODE,
    ip: IP,
    country: 'TH',
    deviceId: DEVICE,
    consentVersion: SAMPLE_CONSENT_VERSION,
    now: NOW,
    ...over,
  };
}

const writes = (): jest.Mock[] => [
  mockTx.sampleCode.updateMany,
  mockTx.user.updateMany,
  mockTx.verifiedIdentity.create,
  mockTx.trialGrant.create,
  mockTx.notification.create,
  mockTx.resellerAuditLog.create,
  mockTx.outboxEvent.create,
];

let logged: jest.SpyInstance[];

beforeEach(() => {
  jest.resetAllMocks();
  process.env['TRIAL_IDENTITY_HMAC_KEY'] = KEY;
  mockSettings.mockResolvedValue(SETTINGS);
  mockReserve.mockResolvedValue({
    blocked: false,
    reservation: { keys: ['k'] },
  });
  mockDb.$transaction.mockImplementation(
    async (work: (tx: typeof mockTx) => Promise<unknown>) => work(mockTx)
  );
  mockTx.sampleCode.updateMany.mockResolvedValue({ count: 1 });
  mockTx.user.updateMany.mockResolvedValue({ count: 1 });
  logged = (['log', 'info', 'warn', 'error'] as const).map((level) =>
    jest.spyOn(console, level).mockImplementation(() => undefined)
  );
  arrange(world());
});

afterEach(() => {
  delete process.env['TRIAL_IDENTITY_HMAC_KEY'];
  logged.forEach((spy) => spy.mockRestore());
});

describe('a successful sample', () => {
  it('answers PRO until now + the trial days, never stacked, kind FREE_SAMPLE', async () => {
    await expect(redeemSampleCode(input())).resolves.toEqual({
      ok: true,
      tier: 'PRO',
      expiresAt: new Date(NOW.getTime() + 7 * DAY),
      durationDays: 7,
      stacked: false,
      kind: 'FREE_SAMPLE',
    });
    expect(mockRelease).toHaveBeenCalledTimes(1);
    expect(mockRecord).not.toHaveBeenCalled();
    expect(mockDb.$transaction.mock.calls[0]?.[1]).toEqual({
      timeout: 10_000,
    });
  });

  it('writes both halves of the trial and no Subscription', async () => {
    await redeemSampleCode(input());
    const end = new Date(NOW.getTime() + 7 * DAY);
    expect(mockTx.user.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'u1',
        role: 'USER',
        tier: 'FREE',
        accountStatus: 'ACTIVE',
        isActive: true,
        deletedAt: null,
        emailVerified: { not: null },
        hasUsedFreeTrial: false,
        hasUsedStripeTrial: false,
      },
      data: {
        tier: 'PRO',
        hasUsedFreeTrial: true,
        trialStatus: 'ACTIVE',
        trialStartDate: NOW,
        trialEndDate: end,
      },
    });
    expect(mockTx.trialGrant.create).toHaveBeenCalledWith({
      data: {
        userId: 'u1',
        path: 'sample_code',
        startedAt: NOW,
        endsAt: end,
        country: 'TH',
      },
    });
    expect(Object.keys(mockTx.subscription)).toEqual(['findUnique']);
  });

  it('claims the code atomically with the hashes, never the address or the cookie', async () => {
    await redeemSampleCode(input());
    expect(mockTx.sampleCode.updateMany).toHaveBeenCalledWith({
      where: { id: 'sc1', status: 'ACTIVE', expiresAt: { gt: NOW } },
      data: {
        status: 'REDEEMED',
        redeemedByUserId: 'u1',
        redeemedAt: NOW,
        redeemerCountry: 'TH',
        redeemerIpHash: sampleIpHash(IP, KEY),
        redeemerDeviceHash: sampleDeviceHash(DEVICE, KEY),
      },
    });
  });

  it('remembers the canonical e-mail hash, the notice, the audit row and the outbox event', async () => {
    await redeemSampleCode(input());
    expect(mockTx.verifiedIdentity.create).toHaveBeenCalledWith({
      data: {
        provider: 'SAMPLE_EMAIL',
        subjectHash: hashIdentity('SAMPLE_EMAIL', 'ab@gmail.com', KEY),
        userId: 'u1',
      },
    });
    expect(mockTx.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'u1',
        body: 'Your free PRO sample is active until 2026-12-29. No card is needed.',
      }),
    });
    expect(mockTx.resellerAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        resellerId: 'r1',
        actorId: 'u1',
        actorRole: 'USER',
        action: 'SAMPLE_CODE_REDEEMED',
        entityType: 'SampleCode',
        entityId: 'sc1',
        ipAddress: null,
      }),
    });
    expect(mockTx.outboxEvent.create).toHaveBeenCalledWith({
      data: {
        aggregateType: 'User',
        aggregateId: 'u1',
        eventType: 'SAMPLE_TRIAL_STARTED',
        payload: {
          expiresAt: new Date(NOW.getTime() + 7 * DAY).toISOString(),
          durationDays: 7,
          codeLast4: 'GHJK',
        },
      },
    });
  });

  it('accepts a pasted code with full-width letters, zero-width characters and dashes', async () => {
    const pasted = ' ｆｒｅｅ‑ton–abcd​efghjk ';
    await expect(
      redeemSampleCode(input({ rawCode: pasted }))
    ).resolves.toMatchObject({ ok: true });
    expect(mockDb.sampleCode.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { code: CODE } })
    );
  });

  it('never stores or logs the e-mail, the address, the cookie or the code', async () => {
    await redeemSampleCode(input());
    const stored = JSON.stringify([
      ...writes().map((m) => m.mock.calls),
      mockDb.fraudAlert.create.mock.calls,
    ]);
    for (const secret of [EMAIL, 'ab@gmail.com', IP, DEVICE, CODE]) {
      expect(stored).not.toContain(secret);
    }
    expect(JSON.stringify(logged.map((s) => s.mock.calls))).toBe(
      '[[],[],[],[]]'
    );
  });

  it('works for a code the admin holds, with no reseller to check', async () => {
    arrange(
      world({
        code: {
          ...(world().code as Row),
          code: 'FREE-DAVIN-ABCDEFGHJK',
          holderType: 'ADMIN',
          holderUserId: 'admin',
          holderResellerId: null,
        },
        profile: null,
        contract: null,
      })
    );
    await expect(
      redeemSampleCode(input({ rawCode: 'FREE-DAVIN-ABCDEFGHJK' }))
    ).resolves.toMatchObject({ ok: true });
    expect(mockTx.resellerProfile.findUnique).not.toHaveBeenCalled();
    expect(mockTx.resellerAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ resellerId: null }),
    });
  });
});

describe('consent to device and network collection (order T2c-1)', () => {
  it.each([
    ['is missing', undefined],
    ['is a bare true', true],
    ['is another version of the text', '2026-01-01'],
  ])(
    'refuses when it %s, before anything is counted, read or written',
    async (_label, consentVersion) => {
      await expect(
        redeemSampleCode(input({ consentVersion }))
      ).resolves.toEqual({ ok: false, code: 'CONSENT_REQUIRED', status: 400 });
      expect(mockReserve).not.toHaveBeenCalled();
      expect(mockDb.user.findUnique).not.toHaveBeenCalled();
      expect(mockDb.sampleCode.findUnique).not.toHaveBeenCalled();
      expect(mockDb.$transaction).not.toHaveBeenCalled();
      for (const write of writes()) expect(write).not.toHaveBeenCalled();
    }
  );

  it('keeps the version of the text and the time in the audit row', async () => {
    await redeemSampleCode(input());
    const [{ data }] = mockTx.resellerAuditLog.create.mock.calls[0] as [
      { data: { metadata: Row } },
    ];
    expect(data.metadata).toMatchObject({
      consentVersion: SAMPLE_CONSENT_VERSION,
      consentedAt: NOW.toISOString(),
    });
  });
});

describe('before the transaction', () => {
  async function refusedEarly(code: string, status: number): Promise<void> {
    await expect(redeemSampleCode(input())).resolves.toEqual({
      ok: false,
      code,
      status,
    });
    expect(mockDb.$transaction).not.toHaveBeenCalled();
  }

  it('is off when the switch is off', async () => {
    mockSettings.mockResolvedValue({ ...SETTINGS, effectiveEnabled: false });
    await refusedEarly('SAMPLE_PROGRAM_DISABLED', 503);
    expect(mockReserve).not.toHaveBeenCalled();
  });

  it('is off when the settings cannot be read', async () => {
    mockSettings.mockRejectedValue(new Error('down'));
    await refusedEarly('SAMPLE_PROGRAM_DISABLED', 503);
  });

  it.each([[undefined], ['short'], ['k'.repeat(31)]])(
    'is off with an HMAC key of %p',
    async (key) => {
      if (key === undefined) delete process.env['TRIAL_IDENTITY_HMAC_KEY'];
      else process.env['TRIAL_IDENTITY_HMAC_KEY'] = key;
      await refusedEarly('SAMPLE_PROGRAM_DISABLED', 503);
      expect(mockSettings).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['inactive', { isActive: false }],
    ['deleted', { deletedAt: new Date() }],
  ])('refuses an %s account', async (_name, user) => {
    arrange(world({ user: { ...world().user, ...user } }));
    await refusedEarly('ACCOUNT_INACTIVE', 403);
  });

  it('counts on the same throttle as the reseller codes, and fails closed', async () => {
    mockReserve.mockRejectedValue(new RedeemThrottleUnavailableError());
    await refusedEarly('RATE_LIMIT_UNAVAILABLE', 503);
    expect(mockReserve).toHaveBeenCalledWith({ userId: 'u1', ip: IP });
    expect(mockDb.sampleCode.findUnique).not.toHaveBeenCalled();
  });

  it('answers RATE_LIMITED with the wait, without looking the code up', async () => {
    mockReserve.mockResolvedValue({
      blocked: true,
      retryAfterSeconds: 500,
      reservation: { keys: ['k'] },
    });
    await expect(redeemSampleCode(input())).resolves.toEqual({
      ok: false,
      code: 'RATE_LIMITED',
      status: 429,
      retryAfterSeconds: 500,
    });
    expect(mockDb.sampleCode.findUnique).not.toHaveBeenCalled();
    expect(mockRelease).not.toHaveBeenCalled();
  });

  it.each([
    ['not a code', { rawCode: 'FREE-TON-SHORT' }, null, 'CODE_INVALID', 404],
    ['an unknown code', {}, null, 'CODE_INVALID', 404],
    [
      'a redeemed code',
      {},
      { status: 'REDEEMED' },
      'CODE_ALREADY_REDEEMED',
      409,
    ],
    ['a revoked code', {}, { status: 'REVOKED' }, 'CODE_UNAVAILABLE', 410],
    ['an expired code', {}, { expiresAt: NOW }, 'CODE_UNAVAILABLE', 410],
  ])(
    'refuses %s and counts it as a guess',
    async (_name, over, codeOver, code, status) => {
      arrange(
        world({
          code:
            codeOver === null
              ? null
              : { ...(world().code as Row), ...codeOver },
        })
      );
      await expect(redeemSampleCode(input(over))).resolves.toEqual({
        ok: false,
        code,
        status,
      });
      expect(mockRecord).toHaveBeenCalledTimes(1);
      expect(mockRelease).not.toHaveBeenCalled();
      expect(mockDb.$transaction).not.toHaveBeenCalled();
    }
  );
});

describe('inside the transaction: refusals leave nothing behind', () => {
  async function refused(
    over: Partial<World>,
    code: string,
    status: number,
    counted = false
  ): Promise<void> {
    arrange(world(over));
    await expect(redeemSampleCode(input())).resolves.toEqual({
      ok: false,
      code,
      status,
    });
    // A refusal is thrown, so the transaction rolls back.
    await expect(mockDb.$transaction.mock.results[0]?.value).rejects.toThrow(
      `sample redemption refused: ${code}`
    );
    expect(mockTx.user.updateMany).not.toHaveBeenCalled();
    expect(mockTx.outboxEvent.create).not.toHaveBeenCalled();
    expect(mockRecord).toHaveBeenCalledTimes(counted ? 1 : 0);
    expect(mockRelease).toHaveBeenCalledTimes(counted ? 0 : 1);
  }

  const user = (over: Row): Partial<World> => ({
    user: { ...world().user, ...over },
  });
  const running = {
    tier: 'PRO',
    trialStatus: 'ACTIVE',
    trialEndDate: new Date(NOW.getTime() + 3 * DAY),
    hasUsedFreeTrial: true,
  };
  const activeRow = (over: Row): Row => ({
    status: 'ACTIVE',
    expiresAt: new Date(NOW.getTime() + 10 * DAY),
    ...over,
  });

  it.each([
    ['the holder reseller', { holderUserId: 'u1' }, undefined],
    ['the profile owner', {}, { userId: 'u1', status: 'ACTIVE' }],
  ])('refuses %s redeeming their own code', async (_n, codeOver, profile) => {
    await refused(
      {
        code: { ...(world().code as Row), ...codeOver },
        ...(profile && { profile }),
      },
      'SELF_REDEMPTION_FORBIDDEN',
      403
    );
  });

  it.each([
    ['a suspended reseller', { profile: { userId: 'c', status: 'SUSPENDED' } }],
    ['a reseller with no running contract', { contract: null }],
    ['a missing reseller profile', { profile: null }],
  ])('refuses the code of %s', async (_name, over) => {
    await refused(over, 'CODE_UNAVAILABLE', 410, true);
  });

  it('asks for an ACTIVE contract that has not ended', async () => {
    await redeemSampleCode(input());
    expect(mockTx.resellerContract.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { resellerId: 'r1', status: 'ACTIVE', endDate: { gt: NOW } },
      })
    );
  });

  // Blueprint §8.2: what the account holds.
  it.each([
    [
      'a live card plan (card trial included)',
      { status: 'TRIALING', stripeSubscriptionId: 'sub_1' },
    ],
    ['a bank-transfer plan', activeRow({ billingProvider: 'BANK_TRANSFER' })],
    [
      'a partner complimentary plan',
      activeRow({ billingProvider: 'RESELLER_COMP' }),
    ],
    ['a reseller pass plan', activeRow({ billingProvider: 'RESELLER_CODE' })],
  ])('answers ALREADY_PRO for %s', async (_name, subscription) => {
    await refused(
      { subscription, ...user({ tier: 'PRO' }) },
      'ALREADY_PRO',
      409
    );
  });

  it('answers ALREADY_PRO for PRO with no plan and no running trial', async () => {
    await refused(user({ tier: 'PRO' }), 'ALREADY_PRO', 409);
  });

  it.each([
    [
      'a running no-card trial (LINE or sample)',
      { ...user(running), trial: { id: 't1' } },
    ],
    ['an expired trial', { trial: { id: 't1' } }],
    ['the free trial flag', user({ hasUsedFreeTrial: true })],
    ['the card trial flag', user({ hasUsedStripeTrial: true })],
    [
      'the same mailbox on another (deleted) account',
      { identity: { id: 'v1' } },
    ],
  ])('answers FREE_TRIAL_ALREADY_USED for %s', async (_name, over) => {
    await refused(over, 'FREE_TRIAL_ALREADY_USED', 409);
  });

  it('looks the mailbox up by its canonical hash', async () => {
    await redeemSampleCode(input());
    expect(mockTx.verifiedIdentity.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { subjectHash: sampleEmailHash('ab@gmail.com', KEY) },
      })
    );
  });

  it.each([
    ['staff', user({ role: 'ADMIN' })],
    ['an affiliate role', user({ role: 'AFFILIATE' })],
    ['a banned account', user({ accountStatus: 'BANNED' })],
    ['a terminated account', user({ accountStatus: 'TERMINATED' })],
    ['an unverified e-mail', user({ emailVerified: null })],
    [
      'the address invented for an X account',
      user({ email: 'twitter_123@twitter.placeholder' }),
    ],
    ['a disposable address', user({ email: 'someone@mailinator.com' })],
    [
      'a subdomain of a disposable service',
      user({ email: 'someone@x.mailinator.com' }),
    ],
    [
      'a DEAD card subscription row',
      {
        subscription: {
          status: 'CANCELED',
          stripeSubscriptionId: 'sub_old',
          expiresAt: new Date(NOW.getTime() - DAY),
        },
      },
    ],
    [
      'a DEAD prepaid row',
      {
        subscription: activeRow({
          billingProvider: 'BANK_TRANSFER',
          expiresAt: new Date(NOW.getTime() - DAY),
        }),
      },
    ],
  ])('answers ACCOUNT_NOT_ELIGIBLE for %s', async (_name, over) => {
    await refused(over, 'ACCOUNT_NOT_ELIGIBLE', 409);
  });

  it('refuses a second redemption on one device', async () => {
    await refused({ fromDevice: 1 }, 'SAMPLE_LIMIT_REACHED', 429);
    expect(mockTx.sampleCode.count).toHaveBeenCalledWith({
      where: {
        redeemerDeviceHash: sampleDeviceHash(DEVICE, KEY),
        redeemedAt: { gte: new Date(NOW.getTime() - 90 * DAY) },
      },
    });
  });

  it('refuses once an address has used its 24-hour allowance', async () => {
    await refused({ fromAddress: 10 }, 'SAMPLE_LIMIT_REACHED', 429);
    expect(mockTx.sampleCode.count).toHaveBeenCalledWith({
      where: {
        redeemerIpHash: sampleIpHash(IP, KEY),
        redeemedAt: { gte: new Date(NOW.getTime() - DAY) },
      },
    });
    expect(mockDb.fraudAlert.create).not.toHaveBeenCalled();
  });

  it('answers CODE_ALREADY_REDEEMED when the claim loses the race', async () => {
    mockTx.sampleCode.updateMany.mockResolvedValue({ count: 0 });
    await refused({}, 'CODE_ALREADY_REDEEMED', 409, true);
  });

  it('answers ACCOUNT_NOT_ELIGIBLE when the flip finds no eligible account', async () => {
    mockTx.user.updateMany.mockResolvedValue({ count: 0 });
    await expect(redeemSampleCode(input())).resolves.toMatchObject({
      code: 'ACCOUNT_NOT_ELIGIBLE',
    });
    expect(mockTx.trialGrant.create).not.toHaveBeenCalled();
  });

  it.each([
    ['one sample per account', () => mockTx.sampleCode.updateMany],
    ['the identity', () => mockTx.verifiedIdentity.create],
    ['the trial grant', () => mockTx.trialGrant.create],
  ])('refuses on the unique index of %s', async (_name, pick) => {
    pick().mockRejectedValue(
      Object.assign(new Error('dup'), { code: 'P2002' })
    );
    await expect(redeemSampleCode(input())).resolves.toMatchObject({
      code: 'FREE_TRIAL_ALREADY_USED',
    });
    expect(mockTx.outboxEvent.create).not.toHaveBeenCalled();
  });

  it('releases the attempt and rethrows a failure of ours', async () => {
    mockTx.notification.create.mockRejectedValue(new Error('db down'));
    await expect(redeemSampleCode(input())).rejects.toThrow('db down');
    expect(mockRelease).toHaveBeenCalledTimes(1);
    expect(mockRecord).not.toHaveBeenCalled();
  });
});

describe('device and address limits', () => {
  it('skips the device check when it is set to 0', async () => {
    mockSettings.mockResolvedValue({
      ...SETTINGS,
      settings: {
        ...SETTINGS.settings,
        maxRedemptionsPerDevice: { value: 0 },
      },
    });
    arrange(world({ fromDevice: 5 }));
    await expect(redeemSampleCode(input())).resolves.toMatchObject({
      ok: true,
    });
  });

  it.each([
    [0, 0],
    [1, 0],
    [2, 1],
    [9, 1],
  ])(
    'with %i earlier redemptions from the address raises %i alert(s)',
    async (fromAddress, alerts) => {
      arrange(world({ fromAddress }));
      await expect(redeemSampleCode(input())).resolves.toMatchObject({
        ok: true,
      });
      expect(mockDb.fraudAlert.create).toHaveBeenCalledTimes(alerts);
    }
  );

  it('the alert holds no address and no hash, and never blocks', async () => {
    arrange(world({ fromAddress: 2 }));
    mockDb.fraudAlert.create.mockRejectedValue(new Error('down'));
    await expect(redeemSampleCode(input())).resolves.toMatchObject({
      ok: true,
    });
    const data = mockDb.fraudAlert.create.mock.calls[0]?.[0]?.data as Row;
    expect(data).toEqual({
      userId: 'u1',
      pattern: 'SAMPLE_CODE_IP_VELOCITY',
      severity: 'MEDIUM',
      description: '3 free sample redemptions from one address in 24 hours',
      additionalData: {
        redemptionCount: 3,
        windowHours: 24,
        sequenceLabel: 'FS-20261222-7Q4K-001',
      },
    });
  });

  it('skips the address checks without a usable address', async () => {
    arrange(world({ fromAddress: 50 }));
    await expect(redeemSampleCode(input({ ip: null }))).resolves.toMatchObject({
      ok: true,
    });
    expect(mockTx.sampleCode.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ redeemerIpHash: null }),
      })
    );
  });
});

describe('keyed hashes', () => {
  it.each([
    ['  A.B+x@Gmail.com ', 'ab@gmail.com'],
    ['a.b@googlemail.com', 'ab@gmail.com'],
    ['ab@gmail.com', 'ab@gmail.com'],
    ['first.last+news@example.com', 'first.last@example.com'],
    ['+tag@example.com', '+tag@example.com'],
  ])('reads %p as %p', (raw, canonical) => {
    expect(canonicalSampleEmail(raw)).toBe(canonical);
  });

  it('keys an IPv6 address by its /64', () => {
    expect(sampleIpHash('2001:db8:1:2::1', KEY)).toBe(
      sampleIpHash('2001:db8:1:2:ffff:ffff:ffff:ffff', KEY)
    );
    expect(sampleIpHash('2001:db8:1:3::1', KEY)).not.toBe(
      sampleIpHash('2001:db8:1:2::1', KEY)
    );
    expect(sampleIpHash('::ffff:203.0.113.9', KEY)).toBe(sampleIpHash(IP, KEY));
    expect(sampleIpHash('not-an-address', KEY)).toBeNull();
  });

  it('separates the address, device, e-mail and LINE domains', () => {
    const same = 'same-subject';
    const hashes = [
      sampleDeviceHash(same, KEY),
      hashIdentity('SAMPLE_EMAIL', same, KEY),
      hashIdentity('LINE', same, KEY),
      sampleIpHash(IP, KEY),
      sampleDeviceHash(IP, KEY),
    ];
    expect(new Set(hashes).size).toBe(hashes.length);
  });
});
