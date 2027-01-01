/**
 * @jest-environment node
 */
/**
 * UB-6c1: the routes that check a code for a signed-in account report a wrong, used, withdrawn or
 * limit-refused one, and answer exactly as they did.
 */

import { NextRequest } from 'next/server';

const mockEmit = jest.fn();
const mockAfterTasks: Array<() => unknown> = [];
let mockAfterBroken = false;

jest.mock('server-only', () => ({}));
jest.mock('next/server', () => ({
  ...jest.requireActual('next/server'),
  after: (task: () => unknown) => {
    if (mockAfterBroken) throw new Error('outside a request');
    mockAfterTasks.push(task);
  },
}));
jest.mock('@/lib/security/user-ban/emitter', () => ({
  emitSignal: (...a: unknown[]) => mockEmit(...a),
}));

const mockSession = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: (...a: unknown[]) => mockSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({
  __esModule: true,
  authOptions: {},
}));

// ---- redemption
const mockRedeem = jest.fn();
const mockSample = jest.fn();
const mockReplacement = jest.fn();
jest.mock('@/lib/reseller/redeem', () => ({
  redeemResellerCode: (...a: unknown[]) => mockRedeem(...a),
}));
jest.mock('@/lib/sample-code/redeem', () => ({
  redeemSampleCode: (...a: unknown[]) => mockSample(...a),
}));
jest.mock('@/lib/reseller/replacement-redeem', () => ({
  redeemReplacementCode: (...a: unknown[]) => mockReplacement(...a),
}));
const mockTurnstile = jest.fn();
jest.mock('@/lib/security/turnstile', () => ({
  TURNSTILE_FAILED_CODE: 'TURNSTILE_FAILED',
  verifyTurnstile: (...a: unknown[]) => mockTurnstile(...a),
}));
jest.mock('@/lib/auth/auth-throttle', () => ({
  clientIp: () => '203.0.113.9',
}));
jest.mock('@/lib/reseller/config', () => ({
  isResellerClaimEnabled: async () => false,
  isResellerReviewsEnabled: async () => false,
}));
jest.mock('@/lib/reseller/seller-card', () => ({}));
jest.mock('@/lib/reseller/claims', () => ({
  listClaimsForUser: async () => [],
}));

// ---- checkout and discount validation
const mockCodeFind = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    affiliateCode: { findFirst: (...a: unknown[]) => mockCodeFind(...a) },
    subscription: { findUnique: async () => null },
    user: {
      findUnique: async () => ({
        hasUsedFreeTrial: true,
        hasUsedStripeTrial: true,
      }),
    },
  },
}));
jest.mock('@/lib/affiliate/db', () => ({
  __esModule: true,
  getBasePriceUsd: async () => 35,
  getAnnualPriceUsd: async () => 350,
  getDiscountPercent: async () => 20,
}));
let mockForwarding = false;
const mockForward = jest.fn();
jest.mock('@/lib/money-service/flags', () => ({
  __esModule: true,
  shouldUseMoneyServiceForStripeWrite: () => mockForwarding,
}));
jest.mock('@/lib/money-service/write-routes', () => {
  class MoneyServiceError extends Error {
    constructor(
      readonly status: number,
      readonly body: Record<string, unknown>
    ) {
      super('refused');
    }
  }
  return {
    __esModule: true,
    MoneyServiceError,
    forwardWriteRequestToMoneyService: (...a: unknown[]) => mockForward(...a),
  };
});
jest.mock('@/lib/email/recipient-locale', () => ({
  __esModule: true,
  syncAccountLocaleFromRequest: async () => {},
}));
jest.mock('@/lib/stripe/stripe', () => ({
  __esModule: true,
  buildCheckoutIdempotencyKey: () => 'key',
  createCheckoutSession: async () => ({ id: 'cs_1', url: 'https://x.test' }),
}));
jest.mock('@/lib/logger', () => ({
  __esModule: true,
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
const mockRateLimit = jest.fn();
jest.mock('@/lib/rate-limit', () => ({
  __esModule: true,
  checkRateLimit: (...a: unknown[]) => mockRateLimit(...a),
}));

import { POST as checkout } from '@/app/api/checkout/route';
import { POST as validateDiscount } from '@/app/api/payments/dlocal/validate-discount/route';
import { POST as redeem } from '@/app/api/reseller/redeem/route';
import { MoneyServiceError } from '@/lib/money-service/write-routes';

const post = (path: string, body: unknown): NextRequest =>
  new NextRequest(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
    },
    body: JSON.stringify(body),
  });

async function answerOf(response: Response): Promise<{
  status: number;
  body: Record<string, unknown>;
  reports: Array<Record<string, unknown>>;
}> {
  for (const task of mockAfterTasks.splice(0)) await task();
  const reports = mockEmit.mock.calls.map(
    ([draft]) => draft as Record<string, unknown>
  );
  mockEmit.mockClear();
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
    reports,
  };
}

const expectOneReport = (
  reports: Array<Record<string, unknown>>,
  status: number,
  route: string,
  typed: string
): void => {
  expect(reports).toHaveLength(1);
  expect(reports[0]).toMatchObject({
    ruleId: 'UB-CODE-001',
    actorId: 'user-1',
    attributable: true,
    ctx: { method: 'POST', route, status },
  });
  expect(JSON.stringify(reports[0])).not.toContain(typed);
};

beforeEach(() => {
  jest.clearAllMocks();
  mockAfterTasks.length = 0;
  mockAfterBroken = false;
  mockForwarding = false;
  mockSession.mockResolvedValue({
    user: {
      id: 'user-1',
      role: 'USER',
      email: 'user@example.com',
      tier: 'FREE',
    },
  });
  mockTurnstile.mockResolvedValue({ ok: true });
  mockRateLimit.mockResolvedValue({ success: true });
  mockCodeFind.mockResolvedValue(null);
});

describe('/api/reseller/redeem', () => {
  const ROUTE = '/api/reseller/redeem';
  const CODES: Array<[string, jest.Mock]> = [
    ['DAVIN-TON-ABCDEFGHJK', mockRedeem],
    ['FREE-TON-ABCDEFGHJK', mockSample],
    ['DTR-ABCDEFGHJK', mockReplacement],
  ];
  const call = async (code: string) =>
    answerOf(await redeem(post(ROUTE, { code, consentVersion: 'v1' })));

  const refused = (status: number, code: string) => ({
    ok: false,
    status,
    code,
  });

  describe.each(CODES)('with %s', (typed, check) => {
    it.each([
      [404, 'CODE_INVALID'],
      [410, 'CODE_UNAVAILABLE'],
      [409, 'CODE_ALREADY_REDEEMED'],
      [429, 'RATE_LIMITED'],
    ])('reports %i %s, answering as before', async (status, code) => {
      check.mockResolvedValue(refused(status, code));
      const answer = await call(typed);
      expect(answer.status).toBe(status);
      expect(answer.body).toEqual({ ok: false, code });
      expectOneReport(answer.reports, status, ROUTE, typed);
    });

    it.each([
      [503, 'RATE_LIMIT_UNAVAILABLE'],
      [403, 'ACCOUNT_INACTIVE'],
      [409, 'ALREADY_PRO'],
      [429, 'SAMPLE_LIMIT_REACHED'],
    ])('reports nothing for %i %s', async (status, code) => {
      check.mockResolvedValue(refused(status, code));
      const answer = await call(typed);
      expect(answer.status).toBe(status);
      expect(answer.reports).toEqual([]);
    });

    it('reports nothing when the code is accepted', async () => {
      check.mockResolvedValue({
        ok: true,
        tier: 'PRO',
        expiresAt: new Date('2027-02-01T00:00:00.000Z'),
        durationDays: 30,
        stacked: false,
        carriedDays: 0,
        kind: 'FREE_SAMPLE',
      });
      const answer = await call(typed);
      expect(answer.status).toBe(200);
      expect(answer.reports).toEqual([]);
    });
  });

  it('reports nothing for a failed human check', async () => {
    mockTurnstile.mockResolvedValue({ ok: false });
    const answer = await call('FREE-TON-ABCDEFGHJK');
    expect(answer.status).toBe(400);
    expect(answer.reports).toEqual([]);
  });

  it('reports nothing for a visitor who is not signed in', async () => {
    mockSession.mockResolvedValue(null);
    const answer = await call('DAVIN-TON-ABCDEFGHJK');
    expect(answer.status).toBe(401);
    expect(answer.reports).toEqual([]);
  });

  it('answers the same when the report cannot be made', async () => {
    mockRedeem.mockResolvedValue(refused(404, 'CODE_INVALID'));
    mockAfterBroken = true;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const answer = await call('DAVIN-TON-ABCDEFGHJK');
    warn.mockRestore();
    expect(answer.status).toBe(404);
    expect(answer.body).toEqual({ ok: false, code: 'CODE_INVALID' });
  });
});

describe('/api/checkout', () => {
  const TYPED = 'GUESSED-CODE-1';
  const call = async (body: Record<string, unknown> = {}) =>
    answerOf(
      await checkout(post('/api/checkout', { affiliateCode: TYPED, ...body }))
    );
  const invalid = {
    error: 'Invalid code',
    message: 'This affiliate code is invalid or expired',
    code: 'INVALID_AFFILIATE_CODE',
  };

  it('reports a code it refuses, answering as before', async () => {
    const answer = await call();
    expect(answer.status).toBe(400);
    expect(answer.body).toEqual(invalid);
    expectOneReport(answer.reports, 400, '/api/checkout', TYPED);
  });

  it('reports a code whose affiliate is not active', async () => {
    mockCodeFind.mockResolvedValue({
      discountPercent: 10,
      affiliateProfile: { status: 'SUSPENDED' },
    });
    const answer = await call();
    expectOneReport(answer.reports, 400, '/api/checkout', TYPED);
  });

  it('reports nothing for a good code', async () => {
    mockCodeFind.mockResolvedValue({
      discountPercent: 10,
      affiliateProfile: { status: 'ACTIVE' },
    });
    const answer = await call();
    expect(answer.status).toBe(200);
    expect(answer.reports).toEqual([]);
  });

  it('reports nothing for a checkout without a code', async () => {
    const answer = await call({ affiliateCode: undefined });
    expect(answer.status).toBe(200);
    expect(answer.reports).toEqual([]);
  });

  describe('when money-service answers', () => {
    beforeEach(() => {
      mockForwarding = true;
    });

    it('reports its refusal of a code, passing its answer on', async () => {
      mockForward.mockRejectedValue(new MoneyServiceError(400, invalid));
      const answer = await call();
      expect(answer.status).toBe(400);
      expect(answer.body).toEqual(invalid);
      expectOneReport(answer.reports, 400, '/api/checkout', TYPED);
    });

    it('reports nothing for another refusal', async () => {
      mockForward.mockRejectedValue(
        new MoneyServiceError(400, { code: 'ALREADY_PRO' })
      );
      const answer = await call();
      expect(answer.status).toBe(400);
      expect(answer.reports).toEqual([]);
    });

    it('reports nothing for a success', async () => {
      mockForward.mockResolvedValue({ sessionId: 'cs_2' });
      const answer = await call();
      expect(answer.status).toBe(200);
      expect(answer.reports).toEqual([]);
    });
  });
});

describe('/api/payments/dlocal/validate-discount', () => {
  const ROUTE = '/api/payments/dlocal/validate-discount';
  const TYPED = 'GUESSED-CODE-2';
  const call = async (planType = 'MONTHLY') =>
    answerOf(await validateDiscount(post(ROUTE, { code: TYPED, planType })));

  it('reports a code that does not exist, answering as before', async () => {
    const answer = await call();
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({
      valid: false,
      message: 'Invalid or expired discount code',
    });
    expectOneReport(answer.reports, 200, ROUTE, TYPED);
  });

  it('reports a code of an affiliate who is not active', async () => {
    mockCodeFind.mockResolvedValue({
      discountPercent: 10,
      affiliateProfile: { status: 'SUSPENDED' },
    });
    const answer = await call();
    expect(answer.body).toEqual({
      valid: false,
      message: 'This discount code is no longer valid',
    });
    expectOneReport(answer.reports, 200, ROUTE, TYPED);
  });

  it('reports nothing for a good code', async () => {
    mockCodeFind.mockResolvedValue({
      discountPercent: 10,
      affiliateProfile: { status: 'ACTIVE' },
    });
    const answer = await call();
    expect(answer.body['valid']).toBe(true);
    expect(answer.reports).toEqual([]);
  });

  it('reports nothing for the plan that takes no code', async () => {
    const answer = await call('THREE_DAY');
    expect(answer.reports).toEqual([]);
  });

  it('reports nothing when its own limit refuses, before any code is looked at', async () => {
    mockRateLimit.mockResolvedValue({ success: false });
    const answer = await call();
    expect(answer.status).toBe(429);
    expect(answer.reports).toEqual([]);
  });
});
