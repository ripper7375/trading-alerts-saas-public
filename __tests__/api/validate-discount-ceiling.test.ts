/**
 * POST /api/payments/dlocal/validate-discount -- the SystemConfig discount is a
 * ceiling on the code's own discount, the same ceiling checkout applies, so the
 * checkout screen never promises more than the charge gives.
 *
 * @module __tests__/api/validate-discount-ceiling.test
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

const mockFindFirst = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    affiliateCode: { findFirst: (...a: unknown[]) => mockFindFirst(...a) },
  },
}));

jest.mock('@/lib/logger', () => ({
  __esModule: true,
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock('@/lib/rate-limit', () => ({
  __esModule: true,
  checkRateLimit: jest.fn().mockResolvedValue({ success: true }),
}));

const mockGetDiscountPercent = jest.fn();
jest.mock('@/lib/affiliate/db', () => ({
  __esModule: true,
  getDiscountPercent: (...a: unknown[]) => mockGetDiscountPercent(...a),
}));

import { NextRequest } from 'next/server';

import { POST } from '@/app/api/payments/dlocal/validate-discount/route';

function validate(): Promise<Response> {
  return POST(
    new NextRequest(
      'http://localhost:3000/api/payments/dlocal/validate-discount',
      {
        method: 'POST',
        body: JSON.stringify({ code: 'good10', planType: 'MONTHLY' }),
      }
    )
  );
}

describe('POST /api/payments/dlocal/validate-discount: discount ceiling', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetServerSession.mockResolvedValue({ user: { id: 'user-1' } });
    mockFindFirst.mockResolvedValue({
      discountPercent: 20,
      affiliateProfileId: 'aff-1',
      affiliateProfile: { id: 'aff-1', status: 'ACTIVE' },
    });
  });

  it('SystemConfig 20 and a code at 20: 20%', async () => {
    mockGetDiscountPercent.mockResolvedValue(20);

    const body = await (await validate()).json();

    expect(body).toMatchObject({ valid: true, discountPercent: 20 });
  });

  it('SystemConfig 0 and a code issued at 20: the code is valid and gives 0%', async () => {
    mockGetDiscountPercent.mockResolvedValue(0);

    const body = await (await validate()).json();

    expect(body).toMatchObject({ valid: true, discountPercent: 0 });
  });

  it('SystemConfig 10 and a code issued at 20: 10%', async () => {
    mockGetDiscountPercent.mockResolvedValue(10);

    const body = await (await validate()).json();

    expect(body).toMatchObject({ valid: true, discountPercent: 10 });
  });

  it('an unknown code is still invalid', async () => {
    mockGetDiscountPercent.mockResolvedValue(0);
    mockFindFirst.mockResolvedValue(null);

    const body = await (await validate()).json();

    expect(body.valid).toBe(false);
  });
});
