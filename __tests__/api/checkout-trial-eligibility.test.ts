/**
 * POST /api/checkout -- single-use 7-day trial eligibility (TA-X1 / D12).
 *
 * The route resolves `eligibleForTrial` from the database and passes it to
 * `createCheckoutSession` as its last argument. A trial is granted only to an
 * account that has never used one and has never subscribed.
 *
 * @module __tests__/api/checkout-trial-eligibility.test
 */

const mockGetServerSession = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: (...a: unknown[]) => mockGetServerSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({
  __esModule: true,
  authOptions: {},
}));

const mockUserFindUnique = jest.fn();
const mockSubscriptionFindUnique = jest.fn();
const mockAffiliateCodeFindFirst = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    subscription: {
      findUnique: (...a: unknown[]) => mockSubscriptionFindUnique(...a),
    },
    affiliateCode: {
      findFirst: (...a: unknown[]) => mockAffiliateCodeFindFirst(...a),
    },
  },
}));

jest.mock('@/lib/affiliate/db', () => ({
  __esModule: true,
  getBasePriceUsd: jest.fn().mockResolvedValue(35),
  getAnnualPriceUsd: jest.fn().mockResolvedValue(350),
}));

jest.mock('@/lib/money-service/flags', () => ({
  __esModule: true,
  shouldUseMoneyServiceForStripeWrite: () => false,
}));
jest.mock('@/lib/money-service/write-routes', () => ({
  __esModule: true,
  forwardWriteRequestToMoneyService: jest.fn(),
  MoneyServiceError: class MoneyServiceError extends Error {},
}));

const mockCreateCheckoutSession = jest.fn();
jest.mock('@/lib/stripe/stripe', () => ({
  __esModule: true,
  buildCheckoutIdempotencyKey: () => 'idem-key-1',
  createCheckoutSession: (...a: unknown[]) => mockCreateCheckoutSession(...a),
}));

import { NextRequest } from 'next/server';

import { POST } from '@/app/api/checkout/route';

const ELIGIBLE_USER = { hasUsedFreeTrial: false, hasUsedStripeTrial: false };

function makeRequest(body?: Record<string, unknown>): NextRequest {
  return new NextRequest('http://localhost:3000/api/checkout', {
    method: 'POST',
    body: body ? JSON.stringify(body) : undefined,
  });
}

/** The `eligibleForTrial` argument (11th) of the createCheckoutSession call. */
function eligibleArg(): unknown {
  expect(mockCreateCheckoutSession).toHaveBeenCalledTimes(1);
  const args = mockCreateCheckoutSession.mock.calls[0] as unknown[];
  expect(args).toHaveLength(11);
  return args[10];
}

describe('POST /api/checkout -- trial eligibility (TA-X1)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetServerSession.mockResolvedValue({
      user: { id: 'user-1', email: 'user@example.com', tier: 'FREE' },
    });
    mockUserFindUnique.mockResolvedValue(ELIGIBLE_USER);
    mockSubscriptionFindUnique.mockResolvedValue(null);
    mockCreateCheckoutSession.mockResolvedValue({
      id: 'cs_1',
      url: 'https://checkout.stripe.com/pay/cs_1',
    });
  });

  it('first-time user (no trial used, no Subscription row) is eligible', async () => {
    const res = await POST(makeRequest());

    expect(res.status).toBe(200);
    expect(mockUserFindUnique).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      select: {
        hasUsedFreeTrial: true,
        hasUsedStripeTrial: true,
        trialStatus: true,
        trialEndDate: true,
      },
    });
    expect(eligibleArg()).toBe(true);
  });

  it('is eligible for a yearly first-time checkout too', async () => {
    await POST(makeRequest({ billingPeriod: 'yearly' }));

    expect(eligibleArg()).toBe(true);
  });

  it('returning user with hasUsedFreeTrial: true gets no trial', async () => {
    mockUserFindUnique.mockResolvedValue({
      hasUsedFreeTrial: true,
      hasUsedStripeTrial: false,
    });

    const res = await POST(makeRequest());

    expect(res.status).toBe(200);
    expect(eligibleArg()).toBe(false);
  });

  it('user with hasUsedStripeTrial: true gets no trial', async () => {
    mockUserFindUnique.mockResolvedValue({
      hasUsedFreeTrial: false,
      hasUsedStripeTrial: true,
    });

    await POST(makeRequest());

    expect(eligibleArg()).toBe(false);
  });

  it('user with a prior Subscription row (any status) gets no trial', async () => {
    mockSubscriptionFindUnique.mockResolvedValue({
      stripeCustomerId: 'cus_returning_1',
    });

    await POST(makeRequest());

    expect(eligibleArg()).toBe(false);
    // The existing Stripe customer is still reused.
    expect((mockCreateCheckoutSession.mock.calls[0] as unknown[])[7]).toBe(
      'cus_returning_1'
    );
  });

  it('fails closed when the user row cannot be found', async () => {
    mockUserFindUnique.mockResolvedValue(null);

    await POST(makeRequest());

    expect(eligibleArg()).toBe(false);
  });

  it('still rejects a returning subscriber who submits an affiliate code', async () => {
    mockSubscriptionFindUnique.mockResolvedValue({ stripeCustomerId: null });

    const res = await POST(makeRequest({ affiliateCode: 'GOOD10' }));

    expect(res.status).toBe(400);
    expect(mockCreateCheckoutSession).not.toHaveBeenCalled();
  });
});

describe('POST /api/checkout -- subscribing before a running trial ends', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const inDays = (days: number): Date => new Date(Date.now() + days * DAY);
  // a no-card trial sets hasUsedFreeTrial at its start
  const trialUser = (trialEndDate: Date | null, trialStatus = 'ACTIVE') => ({
    hasUsedFreeTrial: true,
    hasUsedStripeTrial: false,
    trialStatus,
    trialEndDate,
  });
  const callArgs = (): unknown[] => {
    expect(mockCreateCheckoutSession).toHaveBeenCalledTimes(1);
    return mockCreateCheckoutSession.mock.calls[0] as unknown[];
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetServerSession.mockResolvedValue({
      user: { id: 'user-1', email: 'user@example.com', tier: 'PRO' },
    });
    mockSubscriptionFindUnique.mockResolvedValue(null);
    mockCreateCheckoutSession.mockResolvedValue({
      id: 'cs_carry',
      url: 'https://checkout.stripe.com/pay/cs_carry',
    });
  });

  it('lets a PRO account that is only in a running trial subscribe, and holds the first charge until the trial ends', async () => {
    const end = inDays(5);
    mockUserFindUnique.mockResolvedValue(trialUser(end));

    const res = await POST(makeRequest());

    expect(res.status).toBe(200);
    const args = callArgs();
    expect(args).toHaveLength(13);
    expect(args[10]).toBe(false); // never a second trial on top
    expect(args[11]).toBeUndefined(); // no offer
    expect(args[12]).toEqual(end);
  });

  it('charges at once, with no carried trial, when the trial ends sooner than Stripe Checkout can hold a charge back', async () => {
    mockUserFindUnique.mockResolvedValue(trialUser(inDays(1)));

    const res = await POST(makeRequest());

    expect(res.status).toBe(200);
    expect(callArgs()).toHaveLength(11);
  });

  it('never gives a running trial a second Stripe trial (an unset hasUsedFreeTrial, an old trial)', async () => {
    mockGetServerSession.mockResolvedValue({
      user: { id: 'user-1', email: 'user@example.com', tier: 'FREE' },
    });
    mockUserFindUnique.mockResolvedValue({
      hasUsedFreeTrial: false,
      hasUsedStripeTrial: false,
      trialStatus: 'ACTIVE',
      trialEndDate: inDays(5),
    });

    await POST(makeRequest());

    expect(callArgs()[10]).toBe(false);
  });

  it.each([
    ['a trial that already converted', trialUser(inDays(5), 'CONVERTED')],
    ['a trial that ended', trialUser(inDays(-1))],
    ['a trial with no end date', trialUser(null)],
    ['no trial at all', { hasUsedFreeTrial: false, hasUsedStripeTrial: false }],
  ])('still refuses a PRO account with %s', async (_label, user) => {
    mockUserFindUnique.mockResolvedValue(user);

    const res = await POST(makeRequest());

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'ALREADY_PRO' });
    expect(mockCreateCheckoutSession).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a partner complimentary plan',
      { status: 'ACTIVE', billingProvider: 'RESELLER_COMP' },
    ],
    [
      'a running redeemed code plan',
      { status: 'ACTIVE', billingProvider: 'RESELLER_CODE' },
    ],
    [
      'a live card subscription',
      { status: 'ACTIVE', stripeSubscriptionId: 'sub_1' },
    ],
  ])(
    'still refuses a PRO account whose trial row says ACTIVE but who holds %s',
    async (_label, plan) => {
      mockUserFindUnique.mockResolvedValue(trialUser(inDays(5)));
      mockSubscriptionFindUnique.mockResolvedValue({
        stripeCustomerId: null,
        expiresAt: inDays(30),
        ...plan,
      });

      const res = await POST(makeRequest());

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'ALREADY_PRO' });
      expect(mockCreateCheckoutSession).not.toHaveBeenCalled();
    }
  );
});
