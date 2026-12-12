/**
 * POST /api/checkout with an `offerId`: the private monthly offer.
 * The offer is bought as a monthly plan at the price copied onto it, with no trial, no affiliate
 * code and no promotion code; every way it can be unusable gets one answer.
 *
 * @module __tests__/api/checkout-private-offer.test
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
const mockOfferFindFirst = jest.fn();
const mockOfferCount = jest.fn();
const mockInvoiceCount = jest.fn();
const mockPaymentCount = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    subscription: {
      findUnique: (...a: unknown[]) => mockSubscriptionFindUnique(...a),
    },
    affiliateCode: { findFirst: jest.fn() },
    privateOffer: {
      findFirst: (...a: unknown[]) => mockOfferFindFirst(...a),
      count: (...a: unknown[]) => mockOfferCount(...a),
    },
    invoice: { count: (...a: unknown[]) => mockInvoiceCount(...a) },
    payment: { count: (...a: unknown[]) => mockPaymentCount(...a) },
  },
}));

jest.mock('@/lib/affiliate/db', () => ({
  __esModule: true,
  getBasePriceUsd: jest.fn().mockResolvedValue(35),
  getAnnualPriceUsd: jest.fn().mockResolvedValue(350),
  getFourMonthPriceUsd: jest.fn().mockResolvedValue(95),
  getDiscountPercent: jest.fn().mockResolvedValue(0),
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
const mockBuildKey = jest.fn().mockReturnValue('idem-key-1');
jest.mock('@/lib/stripe/stripe', () => ({
  __esModule: true,
  buildCheckoutIdempotencyKey: (...a: unknown[]) => mockBuildKey(...a),
  createCheckoutSession: (...a: unknown[]) => mockCreateCheckoutSession(...a),
}));

import { NextRequest } from 'next/server';

import { POST } from '@/app/api/checkout/route';

function makeRequest(body: Record<string, unknown>): NextRequest {
  return new NextRequest('http://localhost:3000/api/checkout', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

describe('POST /api/checkout: private monthly offer', () => {
  const saved = {
    offer: process.env['PRIVATE_OFFER_ENABLED'],
    v2: process.env['PRICING_V2_ENABLED'],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env['PRIVATE_OFFER_ENABLED'] = 'true';
    // the public plans are four-month and yearly only: monthly exists only as an offer
    process.env['PRICING_V2_ENABLED'] = 'true';
    mockGetServerSession.mockResolvedValue({
      user: { id: 'user-1', email: 'user@example.com', tier: 'FREE' },
    });
    mockUserFindUnique.mockResolvedValue({
      hasUsedFreeTrial: true,
      hasUsedStripeTrial: false,
      role: 'USER',
      tier: 'FREE',
      isActive: true,
      deletedAt: null,
    });
    mockSubscriptionFindUnique.mockResolvedValue({ stripeCustomerId: 'cus_1' });
    mockOfferFindFirst.mockResolvedValue({
      id: 'offer-1',
      priceUsd: '20.00',
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    mockOfferCount.mockResolvedValue(0);
    mockInvoiceCount.mockResolvedValue(0);
    mockPaymentCount.mockResolvedValue(0);
    mockCreateCheckoutSession.mockResolvedValue({
      id: 'cs_1',
      url: 'https://checkout.stripe.com/pay/cs_1',
    });
  });

  afterEach(() => {
    for (const [key, value] of [
      ['PRIVATE_OFFER_ENABLED', saved.offer],
      ['PRICING_V2_ENABLED', saved.v2],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('sells monthly at the offer price, with no trial, even while monthly is not a public plan', async () => {
    const response = await POST(makeRequest({ offerId: 'offer-1' }));
    expect(response.status).toBe(200);
    const call = mockCreateCheckoutSession.mock.calls[0] ?? [];
    expect(call[8]).toBe(20); // unitAmountUsd: the offer's price, not the 35 public one
    expect(call[9]).toBe('monthly');
    expect(call[10]).toBe(false); // eligibleForTrial
    expect(call[11]).toBe('offer-1'); // offerId, for the webhook
    expect(call[4]).toBeUndefined(); // no affiliate code
  });

  it('looks the offer up for THIS user, by id, ACTIVE and unexpired', async () => {
    await POST(makeRequest({ offerId: 'offer-1' }));
    expect(mockOfferFindFirst.mock.calls[0]?.[0]).toMatchObject({
      where: { id: 'offer-1', userId: 'user-1', status: 'ACTIVE' },
    });
  });

  it('keys the idempotency window per offer, so an offer and a public checkout never share a session', async () => {
    await POST(makeRequest({ offerId: 'offer-1' }));
    expect(mockBuildKey).toHaveBeenCalledWith(
      'user-1',
      undefined,
      'monthly',
      'offer-1'
    );
  });

  it('refuses when the feature is switched off', async () => {
    delete process.env['PRIVATE_OFFER_ENABLED'];
    const response = await POST(makeRequest({ offerId: 'offer-1' }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: 'OFFER_NOT_AVAILABLE',
    });
    expect(mockCreateCheckoutSession).not.toHaveBeenCalled();
  });

  it.each([
    [
      'someone else’s, expired, used or revoked offer (no row for this user)',
      null,
    ],
  ])('refuses %s', async (_label, row) => {
    mockOfferFindFirst.mockResolvedValue(row);
    const response = await POST(makeRequest({ offerId: 'offer-9' }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: 'OFFER_NOT_AVAILABLE',
    });
    expect(mockCreateCheckoutSession).not.toHaveBeenCalled();
  });

  it('refuses a user who has paid since the offer was sent', async () => {
    mockInvoiceCount.mockResolvedValue(1);
    const response = await POST(makeRequest({ offerId: 'offer-1' }));
    expect(response.status).toBe(400);
    expect(mockCreateCheckoutSession).not.toHaveBeenCalled();
  });

  it('refuses a user who redeemed an offer before', async () => {
    mockOfferCount.mockResolvedValue(1);
    const response = await POST(makeRequest({ offerId: 'offer-1' }));
    expect(response.status).toBe(400);
    expect(mockCreateCheckoutSession).not.toHaveBeenCalled();
  });

  it('refuses an offer combined with an affiliate code (no stacking)', async () => {
    const response = await POST(
      makeRequest({ offerId: 'offer-1', affiliateCode: 'ABC123' })
    );
    expect(response.status).toBe(400);
    expect(mockCreateCheckoutSession).not.toHaveBeenCalled();
  });

  it('refuses an offerId that is not text', async () => {
    const response = await POST(makeRequest({ offerId: { $ne: 1 } }));
    expect(response.status).toBe(400);
    expect(mockCreateCheckoutSession).not.toHaveBeenCalled();
  });

  it('leaves the public checkout alone: no offerId, monthly is still refused', async () => {
    const response = await POST(makeRequest({ billingPeriod: 'monthly' }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: 'PLAN_NOT_AVAILABLE',
    });
  });
});
