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
      select: { hasUsedFreeTrial: true, hasUsedStripeTrial: true },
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
