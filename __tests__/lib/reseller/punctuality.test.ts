/**
 * @jest-environment node
 */

/**
 * The share of registered codes a reseller paid inside the remittance window (Stage 2, D4). It
 * measures the reseller, not the admin: a payment submitted in time and not yet decided counts
 * neither way.
 */

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: { resellerCode: { findMany: jest.fn() } },
}));

import { prisma } from '@/lib/db/prisma';
import {
  type PunctualityClaim,
  onTimeShare,
  onTimeShareByHandle,
} from '@/lib/reseller/punctuality';

const mockDb = prisma as any;

const NOW = new Date('2026-12-26T00:00:00.000Z');
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR);

/** A claim made `claimedAgo` hours back, paid `paidAfter` hours later (null: never). */
function claim(
  claimedAgo: number,
  paidAfter: number | null,
  settlement: Partial<NonNullable<PunctualityClaim['settlement']>> | null = null
): PunctualityClaim {
  const claimedAt = ago(claimedAgo);
  return {
    claimedAt,
    contract: { remittanceSlaHours: 48 },
    settlement:
      paidAfter === null && settlement === null
        ? null
        : {
            status: 'CONFIRMED',
            cutoffBatchDate: ago(1),
            createdAt: claimedAt,
            paidAt:
              paidAfter === null
                ? null
                : new Date(claimedAt.getTime() + paidAfter * HOUR),
            ...settlement,
          },
  };
}

const onTime = () => claim(100, 1);
const five = (last: PunctualityClaim) => [
  onTime(),
  onTime(),
  onTime(),
  onTime(),
  last,
];

describe('onTimeShare', () => {
  it('has no figure under 5 claims whose window has passed', () => {
    expect(onTimeShare([onTime(), onTime(), onTime(), onTime()], NOW)).toBe(
      null
    );
    // inside the window: not counted
    expect(onTimeShare(five(claim(1, null)), NOW)).toBe(null);
  });

  it('counts an unpaid claim past its window as late', () => {
    expect(onTimeShare(five(claim(100, null)), NOW)).toBe(80);
  });

  it('counts a card checkout opened and not paid as late', () => {
    const card = claim(100, null, {
      status: 'PENDING_VERIFICATION',
      cutoffBatchDate: null,
    });
    expect(onTimeShare(five(card), NOW)).toBe(80);
  });

  it('leaves out a payment submitted in time and not yet decided', () => {
    const undecided = claim(100, null, { status: 'PENDING_VERIFICATION' });
    expect(onTimeShare(five(undecided), NOW)).toBe(null);
    expect(onTimeShare([...five(onTime()), undecided], NOW)).toBe(100);
  });

  it('counts a payment submitted late and not yet decided as late', () => {
    const lateSubmission = claim(100, null, {
      status: 'NEEDS_REVIEW',
      createdAt: ago(10),
    });
    expect(onTimeShare(five(lateSubmission), NOW)).toBe(80);
  });

  it('rounds down', () => {
    expect(onTimeShare([...five(onTime()), claim(100, 49)], NOW)).toBe(83);
  });
});

describe('onTimeShareByHandle', () => {
  beforeEach(() => jest.resetAllMocks());

  it('works out each partner from their claims of the last 90 days', async () => {
    mockDb.resellerCode.findMany.mockResolvedValue(
      five(claim(100, null)).map((c) => ({
        ...c,
        reseller: { partnerHandle: 'TONY' },
      }))
    );

    const shares = await onTimeShareByHandle(['TONY', 'ANNA'], NOW);

    expect(shares.get('TONY')).toBe(80);
    expect(shares.get('ANNA')).toBe(null);
    expect(mockDb.resellerCode.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          reseller: { partnerHandle: { in: ['TONY', 'ANNA'] } },
          claimedAt: { gte: ago(90 * 24) },
        },
      })
    );
  });

  it('reads nothing for an empty list', async () => {
    await expect(onTimeShareByHandle([], NOW)).resolves.toEqual(new Map());
    expect(mockDb.resellerCode.findMany).not.toHaveBeenCalled();
  });
});
