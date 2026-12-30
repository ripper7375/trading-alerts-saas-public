/**
 * @jest-environment node
 */

/**
 * The link check of `redeemSampleCode`: what it stores, compares, refuses (when
 * enforced) and records (in shadow).
 *
 * The database is a small in-memory stand-in that evaluates the `where` clauses
 * the redemption really builds, so each scenario is a sequence of real
 * redemptions: the first one stores what the second one is compared with.
 * The same conditions on real SQL are in `redeem.db.test.ts`. Case ids refer to
 * the design; each case is specified by its inputs and expected result.
 *
 * @module __tests__/lib/sample-code/redeem-link.test
 */

type Row = Record<string, unknown>;

const mockStore = {
  users: new Map<string, Row>(),
  codes: new Map<string, Row>(),
  alerts: [] as Row[],
  locks: [] as string[],
};

/** The parts of a Prisma `where` this flow uses. */
function mockMatches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([field, condition]) => {
    if (field === 'OR') {
      return (condition as Row[]).some((one) => mockMatches(row, one));
    }
    const value = row[field];
    if (condition === null || typeof condition !== 'object') {
      return value === condition;
    }
    if (condition instanceof Date) {
      return value instanceof Date && value.getTime() === condition.getTime();
    }
    const rule = condition as { gte?: Date; gt?: Date; not?: unknown };
    if ('not' in rule) return value !== rule.not;
    if (!(value instanceof Date)) return false;
    if (rule.gte) return value.getTime() >= rule.gte.getTime();
    return value.getTime() > (rule.gt as Date).getTime();
  });
}

const mockCodeById = (id: unknown): Row | null =>
  [...mockStore.codes.values()].find((row) => row['id'] === id) ?? null;

const mockTx = {
  $queryRaw: jest.fn(async () => []),
  $executeRaw: jest.fn(async (_sql: unknown, hash: string) => {
    mockStore.locks.push(hash);
    return 0;
  }),
  user: {
    findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
      return mockStore.users.get(where.id) ?? null;
    }),
    updateMany: jest.fn(async () => ({ count: 1 })),
  },
  subscription: { findUnique: jest.fn(async () => null) },
  trialGrant: {
    findUnique: jest.fn(async () => null),
    create: jest.fn(async () => ({})),
  },
  verifiedIdentity: {
    findUnique: jest.fn(async () => null),
    create: jest.fn(async () => ({})),
  },
  sampleCode: {
    findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
      mockCodeById(where.id)
    ),
    count: jest.fn(
      async ({ where }: { where: Row }) =>
        [...mockStore.codes.values()].filter((row) => mockMatches(row, where))
          .length
    ),
    findFirst: jest.fn(async ({ where }: { where: Row }) => {
      return (
        [...mockStore.codes.values()]
          .filter((row) => mockMatches(row, where))
          .sort(
            (a, b) =>
              (b['redeemedAt'] as Date).getTime() -
              (a['redeemedAt'] as Date).getTime()
          )[0] ?? null
      );
    }),
    updateMany: jest.fn(async ({ where, data }: { where: Row; data: Row }) => {
      const rows = [...mockStore.codes.values()].filter((row) =>
        mockMatches(row, where)
      );
      rows.forEach((row) => Object.assign(row, data));
      return { count: rows.length };
    }),
  },
  resellerProfile: { findUnique: jest.fn(async () => null) },
  resellerContract: { findFirst: jest.fn(async () => null) },
  notification: { create: jest.fn(async () => ({})) },
  resellerAuditLog: { create: jest.fn(async () => ({})) },
  outboxEvent: { create: jest.fn(async () => ({})) },
};

const mockDb = {
  user: {
    findUnique: jest.fn(async ({ where }: { where: { id: string } }) => ({
      id: where.id,
      isActive: true,
      deletedAt: null,
    })),
  },
  sampleCode: {
    findUnique: jest.fn(async ({ where }: { where: { code: string } }) => {
      return mockStore.codes.get(where.code) ?? null;
    }),
  },
  fraudAlert: {
    findFirst: jest.fn(async ({ where }: { where: Row }) => {
      return (
        mockStore.alerts.find((alert) => mockMatches(alert, where)) ?? null
      );
    }),
    create: jest.fn(async ({ data }: { data: Row }) => {
      mockStore.alerts.push({ ...data, createdAt: mockClock.now });
      return data;
    }),
  },
  $transaction: jest.fn(async (work: (tx: unknown) => Promise<unknown>) =>
    work(mockTx)
  ),
};

const mockClock = { now: new Date('2026-12-24T12:00:00.000Z') };
const mockLink = { enabled: true, enforce: true, exempt: '' };

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  get prisma() {
    return mockDb;
  },
}));
jest.mock('@/lib/sample-code/config', () => ({
  getSampleCodeSettings: async () => ({
    effectiveEnabled: true,
    settings: {
      maxRedemptionsPerDevice: { value: 1 },
      ipAlertThreshold24h: { value: 0 },
      ipBlockThreshold24h: { value: 10 },
      linkCheckEnabled: { value: mockLink.enabled },
      linkCheckEnforce: { value: mockLink.enforce },
      linkCheckExemptUserIds: { value: mockLink.exempt },
    },
  }),
}));
jest.mock('@/lib/reseller/redeem-throttle', () => {
  const actual = jest.requireActual('@/lib/reseller/redeem-throttle');
  return {
    RedeemThrottleUnavailableError: actual.RedeemThrottleUnavailableError,
    ipThrottleKey: actual.ipThrottleKey,
    reserveRedeemAttempt: async () => ({
      blocked: false,
      reservation: { keys: [] },
    }),
    releaseRedeemAttempt: async () => undefined,
    recordRedeemFailure: async () => undefined,
  };
});

import { sampleFpHash } from '@/lib/sample-code/device-traits';
import {
  redeemSampleCode,
  sampleDeviceHash,
  type SampleRedeemInput,
} from '@/lib/sample-code/redeem';
import { SAMPLE_CONSENT_VERSION } from '@/lib/sample-code/consent';

const KEY = 'k'.repeat(32);
const DAY = 86_400_000;

const WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36';
const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';

/** What the browser sends: a digest of the listed traits. */
const TRAITS_A = 'a1'.repeat(32);
const TRAITS_B = 'b2'.repeat(32);

const IP_A = '203.0.113.9';
const IP_A_2 = '203.0.113.77';
const IP_B = '198.51.100.20';

let seq = 0;

/** A code's alphabet has no look-alikes (no 0, 1, I, L or O). */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVW';

function addCode(): string {
  seq += 1;
  const code = `FREE-TON-ABCDEFGH${LETTERS[Math.floor(seq / 20)]}${LETTERS[seq % 20]}`;
  mockStore.codes.set(code, {
    id: `sc${seq}`,
    code,
    sequenceLabel: `FS-20261224-TEST-${String(seq).padStart(3, '0')}`,
    batchId: 'b1',
    status: 'ACTIVE',
    expiresAt: new Date(mockClock.now.getTime() + 365 * DAY),
    trialDays: 7,
    holderType: 'ADMIN',
    holderUserId: 'admin',
    holderResellerId: null,
    redeemedByUserId: null,
    redeemedAt: null,
    redeemerIpHash: null,
    redeemerDeviceHash: null,
    redeemerFpHash: null,
    redeemerOsFamily: null,
    redeemerIpPrefixHash: null,
  });
  return code;
}

let cookies = 0;

/** A new account on a new code. A new device cookie unless one is given. */
async function redeem(
  userId: string,
  over: Partial<SampleRedeemInput> = {}
): Promise<{
  result: Awaited<ReturnType<typeof redeemSampleCode>>;
  code: Row;
}> {
  mockStore.users.set(userId, {
    email: `${userId}@example.com`,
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
  });
  const code = addCode();
  cookies += 1;
  const result = await redeemSampleCode({
    userId,
    rawCode: code,
    ip: IP_A,
    country: 'TH',
    deviceId: cookies.toString(16).padStart(32, '0'),
    deviceTraits: TRAITS_A,
    userAgent: WINDOWS,
    consentVersion: SAMPLE_CONSENT_VERSION,
    now: mockClock.now,
    ...over,
  });
  return { result, code: mockStore.codes.get(code) as Row };
}

const REFUSED = { ok: false, code: 'SAMPLE_LIMIT_REACHED', status: 429 };
const linkAlerts = (): Row[] =>
  mockStore.alerts.filter(
    (a) => a['pattern'] === 'SAMPLE_CODE_LINKED_REDEMPTION'
  );
const later = (ms: number): void => {
  mockClock.now = new Date(mockClock.now.getTime() + ms);
};

let logged: jest.SpyInstance[];

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.users.clear();
  mockStore.codes.clear();
  mockStore.alerts.length = 0;
  mockStore.locks.length = 0;
  mockClock.now = new Date('2026-12-24T12:00:00.000Z');
  Object.assign(mockLink, { enabled: true, enforce: true, exempt: '' });
  seq = 0;
  cookies = 0;
  process.env['TRIAL_IDENTITY_HMAC_KEY'] = KEY;
  logged = (['log', 'info', 'warn', 'error'] as const).map((level) =>
    jest.spyOn(console, level).mockImplementation(() => undefined)
  );
});

afterEach(() => {
  delete process.env['TRIAL_IDENTITY_HMAC_KEY'];
  logged.forEach((spy) => spy.mockRestore());
});

describe('with the check switched off', () => {
  it.each([
    ['both off', false, false],
    ['enforce without collect', false, true],
  ])(
    '%s: nothing is compared, stored or refused',
    async (_label, enabled, enforce) => {
      Object.assign(mockLink, { enabled, enforce });
      await redeem('first');
      const { result, code } = await redeem('second');

      expect(result.ok).toBe(true);
      expect(mockTx.sampleCode.findFirst).not.toHaveBeenCalled();
      expect(code).toMatchObject({
        redeemerFpHash: null,
        redeemerOsFamily: null,
        redeemerIpPrefixHash: null,
      });
      expect(linkAlerts()).toEqual([]);
      // not even the column names reach the update: nothing changes for it
      for (const [call] of mockTx.sampleCode.updateMany.mock.calls) {
        expect(Object.keys(call.data)).not.toContain('redeemerFpHash');
        expect(Object.keys(call.data)).not.toContain('redeemerOsFamily');
        expect(Object.keys(call.data)).not.toContain('redeemerIpPrefixHash');
      }
    }
  );
});

describe('what a redemption stores when the check is on', () => {
  it('keeps the keyed trait hash, the OS family and the network hash', async () => {
    const { code } = await redeem('first');
    expect(code['redeemerFpHash']).toBe(sampleFpHash(TRAITS_A, KEY));
    expect(code['redeemerOsFamily']).toBe('windows');
    expect(code['redeemerIpPrefixHash']).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(code)).not.toContain(TRAITS_A);
    expect(JSON.stringify(code)).not.toContain('203.0.113');
  });

  it('handles a request with no trait digest', async () => {
    await redeem('first');
    const { result, code } = await redeem('second', { deviceTraits: null });
    expect(result.ok).toBe(true);
    expect(code).toMatchObject({
      redeemerFpHash: null,
      redeemerOsFamily: 'windows',
    });
    expect(linkAlerts()).toEqual([]);
  });

  it.each([
    ['text that is no digest', 'x'.repeat(64)],
    ['a huge string', 'a'.repeat(100_000)],
    ['an object', { toString: () => TRAITS_A }],
  ])('reads %s as no digest', async (_label, deviceTraits) => {
    await redeem('first');
    const { result, code } = await redeem('second', { deviceTraits });
    expect(result.ok).toBe(true);
    expect(code['redeemerFpHash']).toBeNull();
  });
});

describe('the cases of the design', () => {
  it('case A2', async () => {
    const cookie = 'c'.repeat(32);
    await redeem('first', { deviceId: cookie });
    const { result, code } = await redeem('second', { deviceId: cookie });
    expect(result).toEqual(REFUSED);
    expect(code['status']).toBe('ACTIVE');
  });

  it('case A3, first form', async () => {
    await redeem('first');
    const { result, code } = await redeem('second');

    expect(result).toEqual(REFUSED);
    expect(code).toMatchObject({ status: 'ACTIVE', redeemedByUserId: null });
  });

  it('case A3, second form', async () => {
    await redeem('first');
    const { result } = await redeem('second', { ip: IP_A_2 });
    expect(result).toEqual(REFUSED);
  });

  it('case A4', async () => {
    await redeem('first');
    const { result, code } = await redeem('second', { ip: IP_B });

    expect(result.ok).toBe(true);
    expect(code['redeemerFpHash']).toBe(sampleFpHash(TRAITS_A, KEY));
    expect(linkAlerts()).toEqual([]);
  });

  it('case A7', async () => {
    for (let i = 0; i < 8; i += 1) {
      const { result } = await redeem(`account${i}`, {
        deviceTraits: `${i}${i}`.repeat(32),
      });
      expect(result.ok).toBe(true);
    }
    expect(linkAlerts()).toEqual([]);
  });

  it('case A8', async () => {
    await redeem('account1');
    const { result } = await redeem('account2');
    expect(result).toEqual(REFUSED);
  });

  it('case A8 with the Admin override', async () => {
    mockLink.exempt = 'someone-else,account2';
    await redeem('account1');
    const { result, code } = await redeem('account2');

    expect(result.ok).toBe(true);
    // stored all the same, so a later redemption is still compared with it
    expect(code['redeemerFpHash']).toBe(sampleFpHash(TRAITS_A, KEY));
    expect(linkAlerts()).toEqual([]);
    expect((await redeem('account3')).result).toEqual(REFUSED);
  });

  it('case A9', async () => {
    await redeem('account1', { ip: IP_B });
    const { result } = await redeem('account2', { ip: IP_B });
    expect(result).toEqual(REFUSED);
  });

  it('compares the trait digest', async () => {
    await redeem('first');
    const { result } = await redeem('second', { deviceTraits: TRAITS_B });
    expect(result.ok).toBe(true);
  });

  it('compares the operating-system family', async () => {
    await redeem('first');
    const { result } = await redeem('second', { userAgent: MAC });
    expect(result.ok).toBe(true);
  });

  it('applies the window: the far side', async () => {
    await redeem('first');
    later(90 * DAY + 1000);
    expect((await redeem('second')).result.ok).toBe(true);
  });

  it('applies the window: the near side', async () => {
    await redeem('first');
    later(89 * DAY);
    expect((await redeem('second')).result).toEqual(REFUSED);
  });

  it('handles a request with no address', async () => {
    await redeem('first', { ip: null });
    const { result } = await redeem('second', { ip: null });
    expect(result.ok).toBe(true);
    expect(mockTx.sampleCode.findFirst).not.toHaveBeenCalled();
  });
});

describe('the record of a link', () => {
  it('enforced: one alert, saying what matched, with no raw value or hash', async () => {
    const first = await redeem('first');
    await redeem('second');

    expect(linkAlerts()).toHaveLength(1);
    const alert = linkAlerts()[0] as Row;
    expect(alert).toMatchObject({
      userId: 'second',
      severity: 'MEDIUM',
      additionalData: {
        outcome: 'REFUSED',
        matched: [
          'device characteristics',
          'operating system',
          'same IP address',
        ],
        linkedSequenceLabel: first.code['sequenceLabel'],
      },
    });
    expect(String(alert['description'])).toContain(
      String(first.code['sequenceLabel'])
    );
    const text = JSON.stringify(alert);
    expect(text).not.toContain('203.0.113');
    expect(text).not.toContain(TRAITS_A);
    expect(text).not.toMatch(/[0-9a-f]{32}/);
    expect(text).not.toContain('FREE-');
  });

  it('says "network" when only the /24 is the same', async () => {
    await redeem('first');
    await redeem('second', { ip: IP_A_2 });
    expect(linkAlerts()[0]).toMatchObject({
      additionalData: {
        matched: [
          'device characteristics',
          'operating system',
          'same IP network',
        ],
      },
    });
  });

  it('shadow: allows the redemption and records what would have been refused', async () => {
    mockLink.enforce = false;
    await redeem('first');
    const { result, code } = await redeem('second');

    expect(result.ok).toBe(true);
    expect(code['status']).toBe('REDEEMED');
    expect(linkAlerts()).toHaveLength(1);
    expect(linkAlerts()[0]).toMatchObject({
      userId: 'second',
      additionalData: { outcome: 'WOULD_REFUSE' },
    });
  });

  it('shadow: records nothing when the redemption is refused for another reason', async () => {
    mockLink.enforce = false;
    await redeem('first');
    mockTx.user.updateMany.mockResolvedValueOnce({ count: 0 });
    const { result } = await redeem('second');

    expect(result).toMatchObject({ code: 'ACCOUNT_NOT_ELIGIBLE' });
    expect(linkAlerts()).toEqual([]);
  });

  it('writes one alert a day for an account that keeps trying', async () => {
    await redeem('first');
    await redeem('second');
    later(60_000);
    await redeem('second');
    expect(linkAlerts()).toHaveLength(1);
    later(DAY);
    await redeem('second');
    expect(linkAlerts()).toHaveLength(2);
  });

  it('still refuses when the alert cannot be written', async () => {
    await redeem('first');
    mockDb.fraudAlert.create.mockRejectedValueOnce(new Error('db down'));
    const { result } = await redeem('second');
    expect(result).toEqual(REFUSED);
  });

  it('logs no address, trait or hash', async () => {
    await redeem('first');
    mockDb.fraudAlert.create.mockRejectedValueOnce(
      new Error(`boom ${TRAITS_A} ${IP_A}`)
    );
    await redeem('second');
    const lines = JSON.stringify(logged.flatMap((spy) => spy.mock.calls));
    expect(lines).not.toContain(TRAITS_A);
    expect(lines).not.toContain(IP_A);
  });
});

describe('the locks', () => {
  it('queues on the device, then the traits, then the address', async () => {
    const cookie = 'e'.repeat(32);
    await redeem('first', { deviceId: cookie });
    expect(mockStore.locks).toEqual([
      sampleDeviceHash(cookie, KEY),
      sampleFpHash(TRAITS_A, KEY),
      expect.stringMatching(/^[0-9a-f]{64}$/),
    ]);
  });
});
