/**
 * Admin BI Dashboard 1 (Revenue & Growth) API Route Tests
 *
 * @module __tests__/api/admin-analytics-revenue.test.ts
 */

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

jest.mock('next/server', () => ({
  __esModule: true,
  NextResponse: {
    json: (data: unknown, init?: { status?: number }) => ({
      json: async () => data,
      status: init?.status || 200,
    }),
  },
}));

const mockRequireAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  __esModule: true,
  requireAdmin: () => mockRequireAdmin(),
}));

class MockAuthError extends Error {
  statusCode: number;
  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
  }
}

jest.mock('@/lib/auth/errors', () => ({
  __esModule: true,
  AuthError: MockAuthError,
}));

// unstable_cache is transparent in tests -- the underlying fetch function
// runs directly, no cache-store dependency on a live Next.js request scope.
jest.mock('next/cache', () => ({
  __esModule: true,
  unstable_cache: (fn: unknown) => fn,
}));

const mockQueryRaw = jest.fn();
const mockUserFindMany = jest.fn();
const mockSubscriptionFindMany = jest.fn();
const mockTrialGrantFindMany = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    $queryRaw: (...args: unknown[]) => mockQueryRaw(...args),
    user: {
      findMany: (...args: unknown[]) => mockUserFindMany(...args),
    },
    subscription: {
      findMany: (...args: unknown[]) => mockSubscriptionFindMany(...args),
    },
    trialGrant: {
      findMany: (...args: unknown[]) => mockTrialGrantFindMany(...args),
    },
  },
}));

interface Sub {
  userId: string;
  planType: 'MONTHLY' | 'FOUR_MONTH' | 'YEARLY';
  amountUsd: number;
  status?: string;
}

/** Subscribers the way the MRR reads them: each row is a PRO account of an ordinary user. */
function subscribers(rows: Sub[]): void {
  mockSubscriptionFindMany.mockResolvedValue(
    rows.map((row) => ({
      status: 'ACTIVE',
      expiresAt: null,
      billingProvider: null,
      dLocalPaymentId: null,
      stripeSubscriptionId: 'sub_test',
      ...row,
    }))
  );
  mockUserFindMany.mockResolvedValue(rows.map((row) => ({ id: row.userId })));
}

const many = (n: number, sub: Omit<Sub, 'userId'>, prefix = 'u'): Sub[] =>
  Array.from({ length: n }, (_, i) => ({ userId: `${prefix}${i}`, ...sub }));

// SystemConfig prices (monthly $29, four-month $80, annual $290)
jest.mock('@/lib/affiliate/db', () => ({
  __esModule: true,
  getBasePriceUsd: jest.fn().mockResolvedValue(29),
  getAnnualPriceUsd: jest.fn().mockResolvedValue(290),
  getFourMonthPriceUsd: jest.fn().mockResolvedValue(80),
}));

class MockRequest {
  nextUrl: URL;
  constructor(url: string) {
    this.nextUrl = new URL(url);
  }
}

describe('GET /api/admin/analytics/revenue', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // No subscribers unless a test says otherwise
    mockSubscriptionFindMany.mockResolvedValue([]);
    mockUserFindMany.mockResolvedValue([]);
    mockTrialGrantFindMany.mockResolvedValue([]);
  });

  it('should return 401 when not authenticated', async () => {
    mockRequireAdmin.mockRejectedValue(new MockAuthError('Unauthorized', 401));

    const { GET } = await import('@/app/api/admin/analytics/revenue/route');
    const request = new MockRequest(
      'http://localhost/api/admin/analytics/revenue'
    );
    const response = await GET(request as unknown as Request);
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data.error).toBe('Unauthorized');
  });

  it('should return 403 when not admin', async () => {
    mockRequireAdmin.mockRejectedValue(new MockAuthError('Forbidden', 403));

    const { GET } = await import('@/app/api/admin/analytics/revenue/route');
    const request = new MockRequest(
      'http://localhost/api/admin/analytics/revenue'
    );
    const response = await GET(request as unknown as Request);
    const data = await response.json();

    expect(response.status).toBe(403);
    expect(data.error).toBe('Forbidden');
  });

  it('should compute MoM/YoY growth from merged Stripe+dLocal revenue', async () => {
    mockRequireAdmin.mockResolvedValue(undefined);
    subscribers(many(100, { planType: 'MONTHLY', amountUsd: 29 }));
    mockQueryRaw
      .mockResolvedValueOnce([
        {
          month_date: new Date('2026-08-01T00:00:00Z'),
          current_revenue: 48920,
          transaction_count: 612,
          prev_month_revenue: 42150,
          prev_year_revenue: 34090,
        },
        {
          month_date: new Date('2026-07-01T00:00:00Z'),
          current_revenue: 42150,
          transaction_count: 528,
          prev_month_revenue: 38400,
          prev_year_revenue: 30120,
        },
      ])
      .mockResolvedValueOnce([
        {
          quarter_date: new Date('2026-07-01T00:00:00Z'),
          current_revenue: 134850,
          prev_quarter_revenue: 118200,
          prev_year_revenue: 97570,
        },
      ]);

    const { GET } = await import('@/app/api/admin/analytics/revenue/route');
    const request = new MockRequest(
      'http://localhost/api/admin/analytics/revenue?timeframe=6M'
    );
    const response = await GET(request as unknown as Request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.summary.currentMonthSales).toBe(48920);
    expect(data.summary.momGrowthPct).toBeCloseTo(16.06, 1);
    expect(data.summary.monthlyYoYGrowthPct).toBeCloseTo(43.5, 1);
    expect(data.summary.currentQuarterSales).toBe(134850);
    expect(data.summary.qoqGrowthPct).toBeCloseTo(14.09, 1);
    expect(data.summary.mrr).toBe(100 * 29);
    expect(data.summary.arr).toBe(100 * 29 * 12);
    // ARPPU is the month's sales per PAYING subscriber
    expect(data.summary.arppu).toBeCloseTo(48920 / 100, 2);
    expect(data.monthlyTrailing).toHaveLength(2);
  });

  it('weights annual subscribers at the annual price / 12', async () => {
    mockRequireAdmin.mockResolvedValue(undefined);
    subscribers([
      ...many(7, { planType: 'MONTHLY', amountUsd: 29 }, 'm'),
      ...many(3, { planType: 'YEARLY', amountUsd: 290 }, 'y'),
    ]);
    mockQueryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    const { GET } = await import('@/app/api/admin/analytics/revenue/route');
    const request = new MockRequest(
      'http://localhost/api/admin/analytics/revenue'
    );
    const response = await GET(request as unknown as Request);
    const data = await response.json();

    // 7 x $29 + 3 x $290 / 12 = 203 + 72.5
    expect(data.summary.mrr).toBe(275.5);
    expect(data.summary.arr).toBe(3306);
  });

  it('weights four-month subscribers at the four-month price / 4 (WP-A1)', async () => {
    mockRequireAdmin.mockResolvedValue(undefined);
    subscribers([
      ...many(8, { planType: 'MONTHLY', amountUsd: 29 }, 'm'),
      ...many(2, { planType: 'FOUR_MONTH', amountUsd: 80 }, 'f'),
    ]);
    mockQueryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    const { GET } = await import('@/app/api/admin/analytics/revenue/route');
    const request = new MockRequest(
      'http://localhost/api/admin/analytics/revenue'
    );
    const response = await GET(request as unknown as Request);
    const data = await response.json();

    // 8 x $29 + 2 x $80 / 4 = 232 + 40
    expect(data.summary.mrr).toBe(272);
  });

  it('prices each subscriber at what they pay: a private-offer monthly plan is $20, not the public $29', async () => {
    mockRequireAdmin.mockResolvedValue(undefined);
    subscribers([
      ...many(2, { planType: 'MONTHLY', amountUsd: 20 }, 'offer'),
      ...many(1, { planType: 'MONTHLY', amountUsd: 29 }, 'public'),
    ]);
    mockQueryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    const { GET } = await import('@/app/api/admin/analytics/revenue/route');
    const request = new MockRequest(
      'http://localhost/api/admin/analytics/revenue'
    );
    const data = await (await GET(request as unknown as Request)).json();

    expect(data.summary.mrr).toBe(69); // 2 x 20 + 29
  });

  it('a free trial pays nothing: PRO accounts on a trial are not in MRR or ARPPU', async () => {
    mockRequireAdmin.mockResolvedValue(undefined);
    subscribers([
      ...many(1, { planType: 'FOUR_MONTH', amountUsd: 80 }, 'paid'),
      // Stripe reports the free week as TRIALING
      ...many(
        9,
        { planType: 'FOUR_MONTH', amountUsd: 80, status: 'TRIALING' },
        'trial'
      ),
    ]);
    mockQueryRaw
      .mockResolvedValueOnce([
        {
          month_date: new Date('2026-08-01T00:00:00Z'),
          current_revenue: 80,
          transaction_count: 1,
          prev_month_revenue: null,
          prev_year_revenue: null,
        },
      ])
      .mockResolvedValueOnce([]);

    const { GET } = await import('@/app/api/admin/analytics/revenue/route');
    const request = new MockRequest(
      'http://localhost/api/admin/analytics/revenue'
    );
    const data = await (await GET(request as unknown as Request)).json();

    expect(data.summary.mrr).toBe(20); // one four-month plan, not ten
    expect(data.summary.arppu).toBe(80); // $80 of sales / 1 paying subscriber
  });

  it('should return null deltas (not crash or NaN) on an empty database', async () => {
    mockRequireAdmin.mockResolvedValue(undefined);
    mockQueryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    const { GET } = await import('@/app/api/admin/analytics/revenue/route');
    const request = new MockRequest(
      'http://localhost/api/admin/analytics/revenue'
    );
    const response = await GET(request as unknown as Request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.summary.currentMonthSales).toBe(0);
    expect(data.summary.momGrowthPct).toBeNull();
    expect(data.summary.monthlyYoYGrowthPct).toBeNull();
    expect(data.summary.mrr).toBe(0);
    expect(data.monthlyTrailing).toEqual([]);
  });
});
