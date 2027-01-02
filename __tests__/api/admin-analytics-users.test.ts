/**
 * Admin BI Dashboard 2 (User Base & Funnel) API Route Tests
 *
 * @module __tests__/api/admin-analytics-users.test.ts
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

jest.mock('next/cache', () => ({
  __esModule: true,
  unstable_cache: (fn: unknown) => fn,
}));

const mockQueryRaw = jest.fn();
const mockSubscriptionFindMany = jest.fn();
const mockUserFindMany = jest.fn();
const mockTrialGrantFindMany = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    $queryRaw: (...args: unknown[]) => mockQueryRaw(...args),
    // the paying-subscriber count of the summary (see lib/admin/analytics/paying-mrr.ts)
    subscription: {
      findMany: (...args: unknown[]) => mockSubscriptionFindMany(...args),
    },
    user: { findMany: (...args: unknown[]) => mockUserFindMany(...args) },
    trialGrant: {
      findMany: (...args: unknown[]) => mockTrialGrantFindMany(...args),
    },
  },
}));

/** The second raw query: users still PRO 60+ days after their first real payment. */
function retained(count: number): void {
  mockQueryRaw.mockResolvedValueOnce([{ retained: count }]);
}

describe('GET /api/admin/analytics/users', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockSubscriptionFindMany.mockResolvedValue([]);
    mockUserFindMany.mockResolvedValue([]);
    mockTrialGrantFindMany.mockResolvedValue([]);
  });

  it('should return 401 when not authenticated', async () => {
    mockRequireAdmin.mockRejectedValue(new MockAuthError('Unauthorized', 401));

    const { GET } = await import('@/app/api/admin/analytics/users/route');
    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data.error).toBe('Unauthorized');
  });

  it('should return 403 when not admin', async () => {
    mockRequireAdmin.mockRejectedValue(new MockAuthError('Forbidden', 403));

    const { GET } = await import('@/app/api/admin/analytics/users/route');
    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(403);
    expect(data.error).toBe('Forbidden');
  });

  it('should compute conversion rate and true churn rate matching hand-computed values', async () => {
    mockRequireAdmin.mockResolvedValue(undefined);
    mockQueryRaw.mockResolvedValueOnce([
      {
        month_start: new Date('2026-07-01T00:00:00Z'),
        total_users_at_end: 13580,
        free_users: 12120,
        pro_users: 1460,
        trial_starts: 480,
        new_conversions: 218,
        active_start_subs: 1270,
        churned_subs: 28,
      },
      {
        month_start: new Date('2026-08-01T00:00:00Z'),
        total_users_at_end: 14820,
        free_users: 13130,
        pro_users: 1690,
        trial_starts: 530,
        new_conversions: 262,
        active_start_subs: 1460,
        churned_subs: 32,
      },
    ]);
    retained(1550);

    const { GET } = await import('@/app/api/admin/analytics/users/route');
    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.summary.totalUsers).toBe(14820);
    expect(data.summary.conversionRate).toBeCloseTo((1690 / 14820) * 100, 2);
    expect(data.summary.trueChurnRate).toBeCloseTo((32 / 1460) * 100, 2);
    expect(data.summary.momGrowth.totalUsersPct).toBeCloseTo(
      ((14820 - 13580) / 13580) * 100,
      2
    );
    expect(data.historicalTrajectory).toHaveLength(2);
    expect(data.historicalTrajectory[1].conversionRatePct).toBeCloseTo(
      (1690 / 14820) * 100,
      2
    );
  });

  it('should return 0% (not NaN) conversion/churn rates on an empty database', async () => {
    mockRequireAdmin.mockResolvedValue(undefined);
    mockQueryRaw.mockResolvedValueOnce([
      {
        month_start: new Date('2026-08-01T00:00:00Z'),
        total_users_at_end: 0,
        free_users: 0,
        pro_users: 0,
        trial_starts: 0,
        new_conversions: 0,
        active_start_subs: 0,
        churned_subs: 0,
      },
    ]);
    retained(0);

    const { GET } = await import('@/app/api/admin/analytics/users/route');
    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.summary.conversionRate).toBe(0);
    expect(data.summary.trueChurnRate).toBe(0);
    expect(Number.isNaN(data.summary.conversionRate)).toBe(false);
  });

  it('should not count a subscription cancelled exactly at the month boundary as churn in the following month', async () => {
    mockRequireAdmin.mockResolvedValue(undefined);
    // The SQL's own `updatedAt < month_start + INTERVAL '1 month'` boundary
    // is exercised by the raw query itself (not re-testable via mocked
    // rows) -- this case documents the expectation at the route-response
    // level: a mocked row reflecting a boundary-inclusive-start /
    // exclusive-end month should report churned_subs only for the month
    // that actually contains the cancellation.
    mockQueryRaw.mockResolvedValueOnce([
      {
        month_start: new Date('2026-07-01T00:00:00Z'),
        total_users_at_end: 100,
        free_users: 90,
        pro_users: 10,
        trial_starts: 5,
        new_conversions: 2,
        active_start_subs: 10,
        churned_subs: 1, // cancellation landed in July, not August
      },
      {
        month_start: new Date('2026-08-01T00:00:00Z'),
        total_users_at_end: 100,
        free_users: 90,
        pro_users: 9,
        trial_starts: 4,
        new_conversions: 1,
        active_start_subs: 9,
        churned_subs: 0,
      },
    ]);
    retained(0);

    const { GET } = await import('@/app/api/admin/analytics/users/route');
    const response = await GET();
    const data = await response.json();

    expect(data.historicalTrajectory[0].churnedSubs).toBe(1);
    expect(data.historicalTrajectory[1].churnedSubs).toBe(0);
  });

  describe('trials and payments (the funnel, the churn and the PRO count)', () => {
    const month = {
      month_start: new Date('2026-08-01T00:00:00Z'),
      total_users_at_end: 100,
      free_users: 80,
      pro_users: 20,
      trial_starts: 15,
      new_conversions: 3,
      active_start_subs: 10,
      churned_subs: 1,
    };
    const sqlOfFirstQuery = (): string =>
      (mockQueryRaw.mock.calls[0]?.[0] as readonly string[]).join('?');

    it('splits the PRO tier into subscribers who pay and people still on a free trial', async () => {
      mockRequireAdmin.mockResolvedValue(undefined);
      mockQueryRaw.mockResolvedValueOnce([month]);
      retained(2);
      mockSubscriptionFindMany.mockResolvedValue([
        // paying, four months
        {
          userId: 'paid',
          planType: 'FOUR_MONTH',
          amountUsd: 80,
          status: 'ACTIVE',
          expiresAt: null,
          billingProvider: null,
          dLocalPaymentId: null,
          stripeSubscriptionId: 'sub_test',
        },
        // still inside the free week
        {
          userId: 'trial',
          planType: 'FOUR_MONTH',
          amountUsd: 80,
          status: 'TRIALING',
          expiresAt: null,
          billingProvider: null,
          dLocalPaymentId: null,
          stripeSubscriptionId: 'sub_test',
        },
      ]);
      mockUserFindMany.mockResolvedValue([{ id: 'paid' }, { id: 'trial' }]);

      const { GET } = await import('@/app/api/admin/analytics/users/route');
      const data = await (await GET()).json();

      expect(data.summary.proUsers).toBe(20); // the tier, trials included
      expect(data.summary.payingProUsers).toBe(1);
      expect(data.summary.trialingProUsers).toBe(1);
    });

    it('keeps free sample trials out of trial starts and reports them as their own series', async () => {
      mockRequireAdmin.mockResolvedValue(undefined);
      mockQueryRaw.mockResolvedValueOnce([
        { ...month, trial_starts: 15, sample_trial_starts: 4 },
      ]);
      retained(0);

      const { GET } = await import('@/app/api/admin/analytics/users/route');
      const data = await (await GET()).json();

      const sql = sqlOfFirstQuery().replace(/\s+/g, ' ');
      const column = (alias: string): string => {
        const end = sql.indexOf(`AS ${alias}`);
        return sql.slice(sql.lastIndexOf('(SELECT', end), end);
      };
      expect(column('trial_starts')).toContain("g.path IN ('card', 'no_card')");
      expect(column('trial_starts')).not.toContain('sample_code');
      expect(column('sample_trial_starts')).toContain("g.path = 'sample_code'");
      expect(column('sample_trial_starts')).toContain('g.excluded IS NULL');

      expect(data.historicalTrajectory[0].trialStarts).toBe(15);
      expect(data.historicalTrajectory[0].sampleTrialStarts).toBe(4);
      // the funnel total stays card and no-card only
      expect(data.funnelCohorts.trialsActivated).toBe(15);
    });

    it('counts a trial start from the trial record, and a conversion at the FIRST payment', async () => {
      mockRequireAdmin.mockResolvedValue(undefined);
      mockQueryRaw.mockResolvedValueOnce([month]);
      retained(0);
      const { GET } = await import('@/app/api/admin/analytics/users/route');
      await GET();

      const sql = sqlOfFirstQuery();
      // the trial-start and conversion counters read the new sources ...
      expect(sql).toMatch(/FROM "TrialGrant" g[\s\S]*g\.excluded IS NULL/);
      expect(sql).toMatch(/FROM first_paid fp[\s\S]*fp\.first_paid_at >=/);
      // ... not the User columns the card checkout fills in at the start of the trial
      expect(sql).not.toContain('trialConvertedAt');
      expect(sql).not.toContain('trialStartDate');
    });

    it('a $0 trial invoice is not a payment: only a paid invoice above zero or a completed transfer is', async () => {
      mockRequireAdmin.mockResolvedValue(undefined);
      mockQueryRaw.mockResolvedValueOnce([month]);
      retained(0);
      const { GET } = await import('@/app/api/admin/analytics/users/route');
      await GET();

      const sql = sqlOfFirstQuery();
      expect(sql).toContain('"paidAt" IS NOT NULL AND "amountTotal" > 0');
      expect(sql).toContain(
        `"provider" IN ('DLOCAL', 'BANK_TRANSFER', 'REMITTANCE_AGENT')`
      );
      expect(sql).toContain(`"status" = 'COMPLETED'`);
    });

    it('churn counts only a subscriber who had paid: a cancelled trial is not churn, nor part of its base', async () => {
      mockRequireAdmin.mockResolvedValue(undefined);
      mockQueryRaw.mockResolvedValueOnce([month]);
      retained(0);
      const { GET } = await import('@/app/api/admin/analytics/users/route');
      await GET();

      const sql = sqlOfFirstQuery();
      const churn =
        /\(SELECT COUNT\(s\.id\)::int FROM "Subscription" s[\s\S]*?\) AS churned_subs/.exec(
          sql
        );
      expect(churn?.[0]).toContain('JOIN first_paid fp');
      expect(churn?.[0]).toContain(`s."status" = 'CANCELED'`);
      const base =
        /\(SELECT COUNT\(s\.id\)::int FROM "Subscription" s[\s\S]*?\) AS active_start_subs/.exec(
          sql
        );
      expect(base?.[0]).toContain('JOIN first_paid fp');
    });

    it('leaves staff and marked test accounts out of the funnel, the churn and the retention', async () => {
      mockRequireAdmin.mockResolvedValue(undefined);
      mockQueryRaw.mockResolvedValueOnce([month]);
      retained(0);
      const { GET } = await import('@/app/api/admin/analytics/users/route');
      await GET();

      const first = sqlOfFirstQuery();
      const second = (
        mockQueryRaw.mock.calls[1]?.[0] as readonly string[]
      ).join('?');
      for (const sql of [first, second]) {
        expect(sql).toContain(`u.role = 'USER'`);
        expect(sql).toContain(`g.excluded NOT IN ('staff', 'tester')`);
      }
    });
  });
});
