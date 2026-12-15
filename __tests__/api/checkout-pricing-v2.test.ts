/**
 * POST /api/checkout -- the billing period rule behind PRICING_V2_ENABLED
 * (WP-A2). Flag off is today's behaviour; flag on sells four_month and yearly
 * only, at the SystemConfig prices.
 *
 * @module __tests__/api/checkout-pricing-v2.test
 */

const mockGetServerSession = jest.fn();
// The language the user is using now is put on the account (Language Matching).
const mockSyncLocale = jest.fn();
jest.mock('@/lib/email/recipient-locale', () => ({
  syncAccountLocaleFromRequest: (...a: unknown[]) => mockSyncLocale(...a),
}));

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
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    subscription: {
      findUnique: (...a: unknown[]) => mockSubscriptionFindUnique(...a),
    },
    affiliateCode: { findFirst: jest.fn() },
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

/** [unitAmountUsd, billingPeriod] the route handed to createCheckoutSession. */
function chargedAs(): [unknown, unknown] {
  const call = mockCreateCheckoutSession.mock.calls[0] ?? [];
  return [call[8], call[9]];
}

describe('POST /api/checkout: PRICING_V2_ENABLED', () => {
  const saved = process.env['PRICING_V2_ENABLED'];

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetServerSession.mockResolvedValue({
      user: { id: 'user-1', email: 'user@example.com', tier: 'FREE' },
    });
    mockUserFindUnique.mockResolvedValue({
      hasUsedFreeTrial: false,
      hasUsedStripeTrial: false,
    });
    mockSubscriptionFindUnique.mockResolvedValue(null);
    mockCreateCheckoutSession.mockResolvedValue({
      id: 'cs_1',
      url: 'https://checkout.stripe.com/pay/cs_1',
    });
  });

  afterEach(() => {
    if (saved === undefined) delete process.env['PRICING_V2_ENABLED'];
    else process.env['PRICING_V2_ENABLED'] = saved;
  });

  describe('flag off (today)', () => {
    beforeEach(() => {
      delete process.env['PRICING_V2_ENABLED'];
    });

    it('no period is monthly at the monthly price', async () => {
      const response = await POST(makeRequest({}));
      expect(response.status).toBe(200);
      expect(chargedAs()).toEqual([35, 'monthly']);
    });

    it('yearly is yearly at the annual price', async () => {
      await POST(makeRequest({ billingPeriod: 'yearly' }));
      expect(chargedAs()).toEqual([350, 'yearly']);
    });

    it('four_month is not honoured: it is the monthly checkout it always was', async () => {
      const response = await POST(makeRequest({ billingPeriod: 'four_month' }));
      expect(response.status).toBe(200);
      expect(chargedAs()).toEqual([35, 'monthly']);
    });
  });

  describe('flag on', () => {
    beforeEach(() => {
      process.env['PRICING_V2_ENABLED'] = 'true';
    });

    it('four_month charges the SystemConfig four-month price', async () => {
      const response = await POST(makeRequest({ billingPeriod: 'four_month' }));
      expect(response.status).toBe(200);
      expect(chargedAs()).toEqual([95, 'four_month']);
      expect(mockBuildKey).toHaveBeenCalledWith(
        'user-1',
        undefined,
        'four_month'
      );
    });

    it('yearly charges the annual price', async () => {
      const response = await POST(makeRequest({ billingPeriod: 'yearly' }));
      expect(response.status).toBe(200);
      expect(chargedAs()).toEqual([350, 'yearly']);
    });

    it.each([
      [{ billingPeriod: 'monthly' }],
      [{ billingPeriod: 'three_day' }],
      [{ billingPeriod: 'weekly' }],
      [{}],
    ])('%j is refused with 400 PLAN_NOT_AVAILABLE', async (body) => {
      const response = await POST(makeRequest(body));
      const data = await response.json();
      expect(response.status).toBe(400);
      expect(data.code).toBe('PLAN_NOT_AVAILABLE');
      expect(mockCreateCheckoutSession).not.toHaveBeenCalled();
    });

    it('a request with no body at all is refused too', async () => {
      const request = new NextRequest('http://localhost:3000/api/checkout', {
        method: 'POST',
      });
      const response = await POST(request);
      expect((await response.json()).code).toBe('PLAN_NOT_AVAILABLE');
    });
  });
});

describe('Language Matching: the active UI language is put on the account', () => {
  beforeEach(() => {
    mockSyncLocale.mockClear();
    mockGetServerSession.mockResolvedValue({
      user: { id: 'user-1', email: 'user@example.com', tier: 'FREE' },
    });
  });

  it('syncs the request cookies after the session check', async () => {
    await POST(makeRequest({}));
    expect(mockSyncLocale).toHaveBeenCalledTimes(1);
    expect(mockSyncLocale).toHaveBeenCalledWith('user-1', expect.anything());
  });

  it('syncs nothing for a visitor who is not signed in', async () => {
    mockGetServerSession.mockResolvedValue(null);
    await POST(makeRequest({}));
    expect(mockSyncLocale).not.toHaveBeenCalled();
  });
});
