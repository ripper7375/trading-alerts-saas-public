/**
 * @jest-environment node
 */

/**
 * The Reseller program report (Milestone 4): integer-cent financials, the funnel and the four
 * watchlists. The database is mocked.
 */

jest.mock('server-only', () => ({}));

const mockDb: Record<string, Record<string, jest.Mock>> = {
  resellerSettlement: { aggregate: jest.fn(), findMany: jest.fn() },
  resellerViewBonusClaim: {
    aggregate: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
  },
  resellerCode: { groupBy: jest.fn(), findMany: jest.fn() },
  resellerContract: { findMany: jest.fn() },
  resellerVideoSubmission: { findMany: jest.fn() },
  resellerProfile: { findMany: jest.fn() },
  systemConfig: { findMany: jest.fn() },
};
jest.mock('@/lib/db/prisma', () => ({
  prisma: new Proxy({}, { get: (_t, key: string) => mockDb[key] }),
}));

import { buildResellerReport } from '@/lib/reseller/report-ops';

const NOW = new Date('2026-12-16T08:00:00.000Z'); // a Wednesday
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const sum = (key: string, value: string | null) => ({
  _sum: { [key]: value === null ? null : { toString: () => value } },
});

beforeEach(() => {
  jest.clearAllMocks();
  const settlement = mockDb['resellerSettlement']!['aggregate']!;
  settlement.mockImplementation(
    ({
      where,
    }: {
      where: { status: string; paidAt?: unknown; refundedAt?: unknown };
    }) =>
      Promise.resolve(
        where.status === 'CONFIRMED'
          ? where.paidAt
            ? sum('amountReceivedUsd', '400.10')
            : sum('amountReceivedUsd', '1200.20')
          : where.refundedAt
            ? sum('amountReceivedUsd', null)
            : sum('amountReceivedUsd', '40.00')
      )
  );
  mockDb['resellerViewBonusClaim']!['aggregate']!.mockImplementation(
    ({ where }: { where: { status: string; paidAt?: unknown } }) =>
      Promise.resolve(
        where.status === 'PAID'
          ? where.paidAt
            ? sum('calculatedBonusUsd', '30.05')
            : sum('calculatedBonusUsd', '100.10')
          : sum('calculatedBonusUsd', '21.00')
      )
  );
  mockDb['resellerCode']!['groupBy']!.mockResolvedValue([
    { status: 'PENDING_PAYMENT', _count: { _all: 10 } },
    { status: 'ACTIVE', _count: { _all: 20 } },
    { status: 'REDEEMED', _count: { _all: 20 } },
    { status: 'REVOKED', _count: { _all: 5 } },
    { status: 'SOMETHING_NEW', _count: { _all: 99 } },
  ]);
  mockDb['resellerSettlement']!['findMany']!.mockResolvedValue([]);
  mockDb['resellerCode']!['findMany']!.mockResolvedValue([]);
  mockDb['resellerViewBonusClaim']!['findMany']!.mockResolvedValue([]);
  mockDb['resellerViewBonusClaim']!['count']!.mockResolvedValueOnce(
    3
  ).mockResolvedValueOnce(2);
  mockDb['resellerContract']!['findMany']!.mockResolvedValue([]);
  mockDb['resellerVideoSubmission']!['findMany']!.mockResolvedValue([]);
  mockDb['resellerProfile']!['findMany']!.mockResolvedValue([]);
  mockDb['systemConfig']!['findMany']!.mockResolvedValue([]);
});

describe('buildResellerReport', () => {
  it('nets wholesale cash against bonuses PAID, in cents (no float drift), and shows refunds on their own line', async () => {
    const report = await buildResellerReport(NOW);
    expect(report.financials.allTime).toEqual({
      wholesaleCashUsd: '1200.20',
      refundedUsd: '40.00',
      viewBonusPaidUsd: '100.10',
      netContributionUsd: '1100.10',
      viewBonusApprovedUnpaidUsd: '21.00',
    });
    expect(report.financials.monthToDate).toMatchObject({
      wholesaleCashUsd: '400.10',
      refundedUsd: '0.00',
      viewBonusPaidUsd: '30.05',
      netContributionUsd: '370.05',
    });
  });

  it('counts only CONFIRMED settlements as cash and only PAID claims as payouts', async () => {
    await buildResellerReport(NOW);
    const settlementWheres = mockDb['resellerSettlement']![
      'aggregate'
    ]!.mock.calls.map((c) => c[0].where.status);
    expect(settlementWheres.sort()).toEqual([
      'CONFIRMED',
      'CONFIRMED',
      'REFUNDED',
      'REFUNDED',
    ]);
    const month = new Date(Date.UTC(2026, 11, 1));
    expect(
      mockDb['resellerSettlement']!['aggregate']!.mock.calls.find(
        (c) => c[0].where.status === 'CONFIRMED' && c[0].where.paidAt
      )?.[0].where.paidAt
    ).toEqual({ gte: month });
  });

  it('builds the funnel, ignores an unknown status and divides by zero safely', async () => {
    const report = await buildResellerReport(NOW);
    expect(report.funnel.counts).toEqual({
      PENDING_PAYMENT: 10,
      ACTIVE: 20,
      REDEEMED: 20,
      REVOKED: 5,
      EXPIRED: 0,
    });
    expect(report.funnel.total).toBe(55);
    expect(report.funnel.fundedPct).toBe(72.7); // 40 / 55
    expect(report.funnel.redeemedPct).toBe(50); // 20 / 40

    mockDb['resellerCode']!['groupBy']!.mockResolvedValue([]);
    const empty = await buildResellerReport(NOW);
    expect(empty.funnel).toMatchObject({
      total: 0,
      fundedPct: 0,
      redeemedPct: 0,
    });
  });

  it('lists only unpaid codes PAST their own contract SLA hours', async () => {
    mockDb['resellerCode']!['findMany']!.mockResolvedValue([
      {
        id: 'late',
        resellerId: 'r1',
        sequenceLabel: 'TON-001',
        soldReportedAt: new Date(NOW.getTime() - 60 * HOUR),
        contract: { remittanceSlaHours: 48 },
        reseller: { partnerHandle: 'TON' },
      },
      {
        id: 'inside',
        resellerId: 'r1',
        sequenceLabel: 'TON-002',
        soldReportedAt: new Date(NOW.getTime() - 30 * HOUR),
        contract: { remittanceSlaHours: 48 },
        reseller: { partnerHandle: 'TON' },
      },
      {
        id: 'long-sla',
        resellerId: 'r2',
        sequenceLabel: 'ABC-001',
        soldReportedAt: new Date(NOW.getTime() - 60 * HOUR),
        contract: { remittanceSlaHours: 96 },
        reseller: { partnerHandle: 'ABC' },
      },
    ]);
    const { remittance } = (await buildResellerReport(NOW)).watchlists;
    expect(remittance.map((r) => r.codeId)).toEqual(['late']);
    expect(remittance[0]).toMatchObject({
      slaHours: 48,
      overdueHours: 12,
      partnerHandle: 'TON',
    });
    expect(
      mockDb['resellerCode']!['findMany']!.mock.calls[0]?.[0].where
    ).toEqual({
      status: 'PENDING_PAYMENT',
      soldReportedAt: { not: null, lte: NOW },
      contract: { status: 'ACTIVE' },
    });
  });

  it('watches APPROVED bonuses due within 2 business days (Wed + 2 = Fri) and flags the overdue ones', async () => {
    mockDb['resellerViewBonusClaim']!['findMany']!.mockResolvedValue([
      {
        id: 'c1',
        resellerId: 'r1',
        calculatedBonusUsd: { toString: () => '15.00' },
        payoutDueAt: new Date(NOW.getTime() - DAY),
        reseller: { partnerHandle: 'TON' },
      },
      {
        id: 'c2',
        resellerId: 'r1',
        calculatedBonusUsd: null,
        payoutDueAt: new Date(NOW.getTime() + DAY),
        reseller: { partnerHandle: 'TON' },
      },
    ]);
    const report = await buildResellerReport(NOW);
    expect(
      report.watchlists.bonusPayouts.map((b) => [b.claimId, b.overdue])
    ).toEqual([
      ['c1', true],
      ['c2', false],
    ]);
    expect(report.watchlists.bonusPayouts[0]?.calculatedBonusUsd).toBe('15.00');
    expect(
      mockDb['resellerViewBonusClaim']!['findMany']!.mock.calls[0]?.[0].where
    ).toEqual({
      status: 'APPROVED',
      payoutDueAt: { not: null, lte: new Date('2026-12-18T08:00:00.000Z') },
    });
    expect(report.watchlists.bonusReviewQueue).toEqual({
      submitted: 3,
      underReview: 2,
    });
  });

  it('lists contracts and ad codes ending within 7 days and never names a ciphertext column', async () => {
    mockDb['resellerContract']!['findMany']!.mockResolvedValue([
      {
        id: 'k1',
        contractNumber: 'DT-RSL-2026-0001',
        resellerId: 'r1',
        endDate: new Date(NOW.getTime() + 2 * DAY + HOUR),
        reseller: { partnerHandle: 'TON' },
      },
    ]);
    mockDb['resellerVideoSubmission']!['findMany']!.mockResolvedValueOnce([
      {
        id: 'v1',
        resellerId: 'r1',
        title: 'A',
        sparkAdsExpiresAt: new Date(NOW.getTime() + 3 * DAY),
        reseller: { partnerHandle: 'TON' },
      },
    ]).mockResolvedValueOnce([
      {
        id: 'v2',
        resellerId: 'r1',
        title: 'B',
        metaPartnershipExpiresAt: new Date(NOW.getTime() + DAY),
        reseller: { partnerHandle: 'TON' },
      },
    ]);
    const { watchlists } = await buildResellerReport(NOW);
    expect(watchlists.contractsExpiring[0]).toMatchObject({
      contractNumber: 'DT-RSL-2026-0001',
      daysLeft: 3,
    });
    expect(watchlists.adCodesExpiring.map((a) => [a.videoId, a.kind])).toEqual([
      ['v2', 'META_PARTNERSHIP'],
      ['v1', 'SPARK'],
    ]);
    const selects = JSON.stringify(
      mockDb['resellerVideoSubmission']!['findMany']!.mock.calls.map(
        (c) => c[0].select
      )
    );
    expect(selects).not.toMatch(/Encrypted/);
  });
});

describe('buyers waiting for a payment (claim on redeem)', () => {
  it('counts them per queued payment and lists the unpaid ones oldest first', async () => {
    mockDb['resellerSettlement']!['findMany']!.mockResolvedValue([
      {
        id: 's1',
        resellerId: 'r1',
        reference: 'RS1',
        paymentMethod: 'WISE',
        externalTransactionRef: 'ref',
        codeCount: 3,
        totalAmountUsd: { toString: () => '24.00' },
        cutoffBatchDate: NOW,
        needsReviewReason: null,
        reseller: { partnerHandle: 'TON' },
        unlockedCodes: [{ id: 'c1' }, { id: 'c2' }],
      },
    ]);
    mockDb['resellerCode']!['findMany']!.mockImplementation(
      async (args: { where: { claimedByUserId?: unknown } }) =>
        args.where.claimedByUserId
          ? [
              {
                id: 'c9',
                resellerId: 'r1',
                sequenceLabel: 'TON-009',
                claimedAt: new Date(NOW.getTime() - 5 * HOUR),
                reseller: { partnerHandle: 'TON' },
              },
            ]
          : []
    );

    const report = await buildResellerReport(NOW);

    expect(report.activationQueue[0]!.waitingBuyers).toBe(2);
    expect(report.claimedUnpaid).toEqual([
      {
        codeId: 'c9',
        resellerId: 'r1',
        partnerHandle: 'TON',
        sequenceLabel: 'TON-009',
        claimedAt: new Date(NOW.getTime() - 5 * HOUR).toISOString(),
      },
    ]);
    const call = mockDb['resellerCode']!['findMany']!.mock.calls.find(
      (c: Array<{ where: { claimedByUserId?: unknown } }>) =>
        c[0]!.where.claimedByUserId
    )![0];
    expect(call.where).toEqual({
      status: 'PENDING_PAYMENT',
      claimedByUserId: { not: null },
    });
    expect(call.orderBy).toEqual({ claimedAt: 'asc' });
  });
});

describe('raised resellers below the rating minimum', () => {
  const profile = (
    partnerHandle: string,
    ratingCount: number,
    ratingSum: number
  ) => ({
    id: `id-${partnerHandle}`,
    partnerHandle,
    raisedUnpaidCap: 25,
    ratingCount,
    ratingSum,
  });
  const reviewsOn = () =>
    mockDb['systemConfig']!['findMany']!.mockResolvedValue([
      { key: 'reseller_program_enabled', value: 'true' },
      { key: 'reseller_reviews_enabled', value: 'true' },
    ]);

  it('lists only raised resellers whose average is under it', async () => {
    reviewsOn();
    mockDb['resellerProfile']!['findMany']!.mockResolvedValue([
      profile('LOW', 25, 99),
      profile('GOOD', 10, 40),
      profile('FEW', 2, 2),
    ]);
    const report = await buildResellerReport(NOW);
    expect(report.raisedBelowRating).toEqual([
      {
        resellerId: 'id-LOW',
        partnerHandle: 'LOW',
        raisedUnpaidCap: 25,
        ratingAverage: 3.96,
        ratingCount: 25,
      },
      {
        resellerId: 'id-FEW',
        partnerHandle: 'FEW',
        raisedUnpaidCap: 25,
        ratingAverage: 1,
        ratingCount: 2,
      },
    ]);
    expect(mockDb['resellerProfile']!['findMany']!).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { raisedUnpaidCap: { not: null }, ratingCount: { gt: 0 } },
      })
    );
  });

  it('is empty while reviews are off', async () => {
    const report = await buildResellerReport(NOW);
    expect(report.raisedBelowRating).toEqual([]);
    expect(mockDb['resellerProfile']!['findMany']!).not.toHaveBeenCalled();
  });
});
