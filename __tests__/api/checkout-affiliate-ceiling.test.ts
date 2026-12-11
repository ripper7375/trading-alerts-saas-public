/**
 * POST /api/checkout -- the SystemConfig discount is a ceiling on an affiliate
 * code's own discount.
 *
 * A code stores the discount it was issued with. With the SystemConfig discount
 * at 0 (the program is neutral in Phase 1), a valid code must still be accepted
 * and attributed, but it must not lower the price.
 *
 * @module __tests__/api/checkout-affiliate-ceiling.test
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

const mockGetDiscountPercent = jest.fn();
jest.mock('@/lib/affiliate/db', () => ({
  __esModule: true,
  getBasePriceUsd: jest.fn().mockResolvedValue(35),
  getAnnualPriceUsd: jest.fn().mockResolvedValue(350),
  getDiscountPercent: (...a: unknown[]) => mockGetDiscountPercent(...a),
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

function makeRequest(body: Record<string, unknown>): NextRequest {
  return new NextRequest('http://localhost:3000/api/checkout', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** The discount percent the route handed to createCheckoutSession (6th argument). */
function discountPassed(): unknown {
  return mockCreateCheckoutSession.mock.calls[0]?.[5];
}

describe('POST /api/checkout: discount ceiling', () => {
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
    mockAffiliateCodeFindFirst.mockResolvedValue({
      discountPercent: 20,
      affiliateProfile: { status: 'ACTIVE' },
    });
    mockCreateCheckoutSession.mockResolvedValue({
      id: 'cs_1',
      url: 'https://checkout.stripe.com/pay/cs_1',
    });
  });

  it('SystemConfig 20 and a code at 20: the customer gets 20%', async () => {
    mockGetDiscountPercent.mockResolvedValue(20);

    const response = await POST(makeRequest({ affiliateCode: 'good10' }));

    expect(response.status).toBe(200);
    expect(discountPassed()).toBe(20);
  });

  it('SystemConfig 0 and a code issued at 20: the code is accepted and attributed, at 0%', async () => {
    mockGetDiscountPercent.mockResolvedValue(0);

    const response = await POST(makeRequest({ affiliateCode: 'good10' }));

    expect(response.status).toBe(200);
    expect(discountPassed()).toBe(0);
    // still attributed to the code, so the program keeps working
    expect(mockCreateCheckoutSession.mock.calls[0]?.[4]).toBe('GOOD10');
  });

  it('SystemConfig 10 and a code issued at 20: 10%', async () => {
    mockGetDiscountPercent.mockResolvedValue(10);

    await POST(makeRequest({ affiliateCode: 'good10' }));

    expect(discountPassed()).toBe(10);
  });

  it('an invalid code is still refused with 400', async () => {
    mockGetDiscountPercent.mockResolvedValue(0);
    mockAffiliateCodeFindFirst.mockResolvedValue(null);

    const response = await POST(makeRequest({ affiliateCode: 'nope' }));

    expect(response.status).toBe(400);
    expect(mockCreateCheckoutSession).not.toHaveBeenCalled();
  });

  it('no code: no discount and the ceiling is not even read', async () => {
    const response = await POST(makeRequest({}));

    expect(response.status).toBe(200);
    expect(discountPassed()).toBe(0);
    expect(mockGetDiscountPercent).not.toHaveBeenCalled();
  });
});
