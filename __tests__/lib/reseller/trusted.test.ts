/**
 * @jest-environment node
 */

/**
 * The raised unpaid-code ceiling: what an admin is shown before raising it, and the PATCH that
 * raises, clears or (on suspension) drops it.
 */

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerProfile: { findUnique: jest.fn(), update: jest.fn() },
    resellerAuditLog: { count: jest.fn(), create: jest.fn() },
    resellerCodeReport: { count: jest.fn() },
    resellerCode: { findMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock('@/lib/reseller/config', () => ({ getResellerSettings: jest.fn() }));
jest.mock('@/lib/reseller/storage', () => ({}));

import { prisma } from '@/lib/db/prisma';
import { patchResellerSchema } from '@/lib/reseller/admin-schemas';
import { getResellerSettings } from '@/lib/reseller/config';
import { patchReseller } from '@/lib/reseller/profile-ops';
import { effectiveUnpaidCap, trustedEligibility } from '@/lib/reseller/trusted';

const mockDb = prisma as any;
const mockSettings = getResellerSettings as jest.Mock;

const NOW = new Date('2026-12-25T12:00:00.000Z');
const HOUR = 3_600_000;

/** A claim made `ago` hours back, paid `paidAfter` hours later (null: never). */
const claim = (ago: number, paidAfter: number | null) => {
  const claimedAt = new Date(NOW.getTime() - ago * HOUR);
  return {
    claimedAt,
    contract: { remittanceSlaHours: 48 },
    settlement:
      paidAfter === null
        ? null
        : { paidAt: new Date(claimedAt.getTime() + paidAfter * HOUR) },
  };
};

const profile = (over: Record<string, unknown> = {}) => ({
  id: 'res-1',
  status: 'ACTIVE',
  complianceStrikes: 0,
  payoutDetailsEncrypted: null,
  payoutDetailsUpdatedAt: null,
  taxIdEncrypted: null,
  taxDocKey: null,
  suspendedAt: null,
  raisedUnpaidCap: null,
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

const settings = (min = 90, max = 50, reviewsOn = false) => ({
  effectiveEnabled: true,
  settings: {
    trustedMinOnTimePct: { value: min },
    raisedUnpaidCapMax: { value: max },
    reviewsEnabled: { value: reviewsOn },
    trustedMinRating: { value: 4 },
    trustedMinReviews: { value: 10 },
  },
});

beforeEach(() => {
  jest.resetAllMocks();
  mockSettings.mockResolvedValue(settings());
  mockDb.resellerProfile.findUnique.mockResolvedValue(profile());
  mockDb.resellerProfile.update.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => profile(data)
  );
  mockDb.resellerAuditLog.count.mockResolvedValue(0);
  mockDb.resellerAuditLog.create.mockResolvedValue({});
  mockDb.resellerCodeReport.count.mockResolvedValue(0);
  mockDb.resellerCode.findMany.mockResolvedValue([]);
  mockDb.$transaction.mockImplementation(
    async (cb: (tx: typeof mockDb) => unknown) => cb(mockDb)
  );
});

describe('effectiveUnpaidCap', () => {
  it.each([
    [10, null, 10],
    [10, 25, 25],
    [30, 25, 30],
  ])('contract %i with raise %s is %i', (contract, raised, cap) => {
    expect(effectiveUnpaidCap(contract, raised)).toBe(cap);
  });
});

describe('trustedEligibility', () => {
  const run = () => trustedEligibility('res-1', NOW);

  it('gives no on-time figure under 5 claims', async () => {
    mockDb.resellerCode.findMany.mockResolvedValue([
      claim(100, 1),
      claim(100, 1),
      claim(100, 1),
      claim(100, 1),
    ]);
    expect(await run()).toEqual({
      noStrikes: true,
      neverSuspended: true,
      noUpheldReport: true,
      onTimePct: null,
      onTimeOk: false,
      ratingCount: 0,
      ratingAverage: null,
      ratingOk: null,
    });
  });

  it('counts the claims whose window has passed, unpaid ones as late', async () => {
    mockDb.resellerCode.findMany.mockResolvedValue([
      claim(100, 1),
      claim(100, 48),
      claim(100, 0),
      claim(100, -5),
      claim(100, null),
      claim(1, null), // still inside its window: not counted
    ]);
    expect(await run()).toMatchObject({ onTimePct: 80, onTimeOk: false });
    mockSettings.mockResolvedValue(settings(80));
    expect(await run()).toMatchObject({ onTimePct: 80, onTimeOk: true });
    expect(mockDb.resellerCode.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          resellerId: 'res-1',
          claimedAt: { gte: new Date(NOW.getTime() - 90 * 24 * HOUR) },
        },
      })
    );
  });

  it('does not count a payment submitted in time and not yet confirmed', async () => {
    const waiting = claim(100, null);
    mockDb.resellerCode.findMany.mockResolvedValue([
      claim(100, 1),
      claim(100, 1),
      claim(100, 1),
      claim(100, 1),
      claim(100, 1),
      {
        ...waiting,
        settlement: {
          status: 'PENDING_VERIFICATION',
          cutoffBatchDate: NOW,
          createdAt: waiting.claimedAt,
          paidAt: null,
        },
      },
    ]);
    expect(await run()).toMatchObject({ onTimePct: 100, onTimeOk: true });
  });

  it.each([
    [10, 40, true, 4],
    [9, 36, false, 4],
    [25, 99, false, 3.96],
    [2, 10, false, null],
  ])(
    '%i reviews summing to %i: rating met %s',
    async (ratingCount, ratingSum, ratingOk, ratingAverage) => {
      mockSettings.mockResolvedValue(settings(90, 50, true));
      mockDb.resellerProfile.findUnique.mockResolvedValue(
        profile({ ratingCount, ratingSum })
      );
      expect(await run()).toMatchObject({
        ratingCount,
        ratingAverage,
        ratingOk,
      });
    }
  );

  it('does not judge the rating while reviews are off', async () => {
    mockDb.resellerProfile.findUnique.mockResolvedValue(
      profile({ ratingCount: 20, ratingSum: 20 })
    );
    expect(await run()).toMatchObject({ ratingOk: null });
  });

  it('reports strikes, a past suspension and an upheld report', async () => {
    mockDb.resellerProfile.findUnique.mockResolvedValue(
      profile({ complianceStrikes: 1 })
    );
    mockDb.resellerAuditLog.count.mockResolvedValue(1);
    mockDb.resellerCodeReport.count.mockResolvedValue(1);
    expect(await run()).toMatchObject({
      noStrikes: false,
      neverSuspended: false,
      noUpheldReport: false,
    });
    expect(mockDb.resellerAuditLog.count).toHaveBeenCalledWith({
      where: { resellerId: 'res-1', action: 'RESELLER_SUSPENDED' },
    });
    expect(mockDb.resellerCodeReport.count).toHaveBeenCalledWith({
      where: { resellerId: 'res-1', status: 'UPHELD' },
    });
  });
});

describe('patchReseller and the raised ceiling', () => {
  const setCap = (cap: number | null) =>
    patchReseller(
      'res-1',
      { action: 'set_raised_cap', cap, reason: 'good record' },
      'admin-1',
      null
    );

  it('raises the ceiling with the reason in the audit row', async () => {
    await setCap(25);
    expect(mockDb.resellerProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { raisedUnpaidCap: 25 } })
    );
    expect(mockDb.resellerAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'RAISED_CAP_SET',
        metadata: { cap: 25, reason: 'good record' },
      }),
    });
  });

  it('refuses a ceiling above the maximum', async () => {
    await expect(setCap(51)).rejects.toMatchObject({
      status: 400,
      code: 'CAP_ABOVE_MAXIMUM',
    });
    expect(mockDb.resellerProfile.update).not.toHaveBeenCalled();
  });

  it('raises only an active reseller but clears anyone', async () => {
    mockDb.resellerProfile.findUnique.mockResolvedValue(
      profile({ status: 'SUSPENDED' })
    );
    await expect(setCap(25)).rejects.toMatchObject({
      status: 409,
      code: 'INVALID_STATE',
    });
    await setCap(null);
    expect(mockDb.resellerProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { raisedUnpaidCap: null } })
    );
  });

  it('drops the raise when the reseller is suspended', async () => {
    await patchReseller(
      'res-1',
      { action: 'suspend', reason: 'late payments' },
      'admin-1',
      null
    );
    expect(mockDb.resellerProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'SUSPENDED',
          raisedUnpaidCap: null,
        }),
      })
    );
  });

  it('accepts a whole ceiling or null, always with a reason', () => {
    const ok = (value: unknown) => patchResellerSchema.safeParse(value).success;
    const action = 'set_raised_cap';
    expect(ok({ action, cap: 25, reason: 'x' })).toBe(true);
    expect(ok({ action, cap: null, reason: 'x' })).toBe(true);
    expect(ok({ action, cap: 0, reason: 'x' })).toBe(false);
    expect(ok({ action, cap: 2.5, reason: 'x' })).toBe(false);
    expect(ok({ action, cap: 25 })).toBe(false);
  });
});
