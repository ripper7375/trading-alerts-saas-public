/**
 * POST /api/payments/dlocal/create is closed to new purchases while
 * PRICING_V2_ENABLED is on (WP-A2): dLocal refused DavinTrade and is being
 * retired. Every plan and a renewal answer 410 PLAN_NOT_AVAILABLE before
 * anything is read or created. With the flag off the route is untouched.
 *
 * @module __tests__/api/payments/dlocal-create-closed.test
 */

jest.mock('@/lib/logger', () => ({
  __esModule: true,
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

const mockGetServerSession = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: (...a: unknown[]) => mockGetServerSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({
  __esModule: true,
  authOptions: {},
}));

const mockForward = jest.fn();
jest.mock('@/lib/money-service/flags', () => ({
  __esModule: true,
  shouldUseMoneyServiceForDlocalWrite: jest.fn().mockReturnValue(false),
}));
jest.mock('@/lib/money-service/write-routes', () => ({
  __esModule: true,
  forwardWriteRequestToMoneyService: (...a: unknown[]) => mockForward(...a),
  MoneyServiceError: class MoneyServiceError extends Error {},
}));

const mockUserFindUnique = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    subscription: { findUnique: jest.fn() },
    affiliateCode: { findFirst: jest.fn() },
    payment: { create: jest.fn(), update: jest.fn() },
  },
}));
jest.mock('@/lib/affiliate/db', () => ({
  __esModule: true,
  getAnnualPriceUsd: jest.fn().mockResolvedValue(350),
  getBasePriceUsd: jest.fn().mockResolvedValue(35),
  getThreeDayPriceUsd: jest.fn().mockResolvedValue(2.49),
}));
jest.mock('@/lib/dlocal/currency-converter.service', () => ({
  __esModule: true,
  convertUSDToLocal: jest.fn(),
}));
jest.mock('@/lib/dlocal/payment-methods.service', () => ({
  __esModule: true,
  isValidPaymentMethod: jest.fn().mockReturnValue(true),
}));
jest.mock('@/lib/dlocal/dlocal-payment.service', () => ({
  __esModule: true,
  createPayment: jest.fn(),
  acquireCreatePaymentLock: jest.fn(),
}));

import { NextRequest } from 'next/server';

import { POST } from '@/app/api/payments/dlocal/create/route';

function makeRequest(body: Record<string, unknown>): NextRequest {
  return new NextRequest('http://localhost:3000/api/payments/dlocal/create', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

const valid = {
  country: 'IN',
  paymentMethod: 'UPI',
  planType: 'MONTHLY',
  currency: 'INR',
};

describe('POST /api/payments/dlocal/create: PRICING_V2_ENABLED', () => {
  const saved = process.env['PRICING_V2_ENABLED'];

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetServerSession.mockResolvedValue({ user: { id: 'user-1' } });
    mockUserFindUnique.mockResolvedValue(null);
  });

  afterEach(() => {
    if (saved === undefined) delete process.env['PRICING_V2_ENABLED'];
    else process.env['PRICING_V2_ENABLED'] = saved;
  });

  it.each([
    [{ ...valid }],
    [{ ...valid, planType: 'YEARLY' }],
    [{ ...valid, planType: 'THREE_DAY' }],
    [{ ...valid, renew: true }],
    [{}],
  ])(
    'flag on: %j answers 410 PLAN_NOT_AVAILABLE and touches nothing',
    async (body) => {
      process.env['PRICING_V2_ENABLED'] = 'true';

      const response = await POST(makeRequest(body));
      const data = await response.json();

      expect(response.status).toBe(410);
      expect(data.code).toBe('PLAN_NOT_AVAILABLE');
      expect(mockUserFindUnique).not.toHaveBeenCalled();
      expect(mockForward).not.toHaveBeenCalled();
    }
  );

  it('flag on: an unauthenticated caller is still 401, not 410', async () => {
    process.env['PRICING_V2_ENABLED'] = 'true';
    mockGetServerSession.mockResolvedValue(null);
    const response = await POST(makeRequest(valid));
    expect(response.status).toBe(401);
  });

  it('flag off: the route runs as before (the unknown user is a 404)', async () => {
    delete process.env['PRICING_V2_ENABLED'];
    const response = await POST(makeRequest(valid));
    expect(response.status).toBe(404);
    expect(mockUserFindUnique).toHaveBeenCalled();
  });
});
