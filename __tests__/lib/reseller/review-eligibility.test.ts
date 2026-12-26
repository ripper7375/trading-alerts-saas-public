/**
 * @jest-environment node
 */

/**
 * Who may rate a reseller, and with how many stars (Stage 2): a pure function over the customer's
 * codes of that reseller and the genuine codes they tried that could not be used.
 */

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerProfile: { findUnique: jest.fn() },
    resellerCode: { findMany: jest.fn() },
    resellerCodeAttempt: { findMany: jest.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import {
  type BuyerCodeRow,
  eligibilityFrom,
  reviewEligibility,
} from '@/lib/reseller/review-eligibility';

const mockDb = prisma as any;

const NOW = new Date('2026-12-26T00:00:00.000Z');
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR);
const ahead = (hours: number) => new Date(NOW.getTime() + hours * HOUR);

const WINDOW = 48;
/** Claimed 49 h ago: past the 48 h window. */
const LATE = 49;
/** Claimed 47 h ago: still inside it. */
const FRESH = 47;

const BUYER = 'buyer-1';
const reseller = { userId: 'reseller-user', status: 'ACTIVE' };

function code(over: Partial<BuyerCodeRow> = {}): BuyerCodeRow {
  return {
    id: 'code-1',
    status: 'PENDING_PAYMENT',
    redeemedByUserId: null,
    claimedByUserId: BUYER,
    claimedAt: ago(1),
    claimedCountry: 'TH',
    redeemerCountry: null,
    pendingExpiresAt: ahead(24 * 60),
    contract: {
      status: 'ACTIVE',
      endDate: ahead(24 * 200),
      remittanceSlaHours: WINDOW,
    },
    settlement: null,
    ...over,
  };
}

/** A payment submitted `submittedAfter` hours after a claim made `claimedAgo` hours back. */
function submitted(
  claimedAgo: number,
  submittedAfter: number,
  status = 'PENDING_VERIFICATION'
) {
  const createdAt = new Date(ago(claimedAgo).getTime() + submittedAfter * HOUR);
  return {
    claimedAt: ago(claimedAgo),
    settlement: {
      status,
      cutoffBatchDate: ahead(10),
      createdAt,
      paidAt: null,
    },
  };
}

const paidActive = (paidAfter: number) => ({
  status: 'ACTIVE',
  claimedAt: ago(LATE),
  settlement: {
    status: 'CONFIRMED',
    cutoffBatchDate: ago(2),
    createdAt: ago(LATE - 1),
    paidAt: new Date(ago(LATE).getTime() + paidAfter * HOUR),
  },
});

const cardCheckoutNotPaid = {
  status: 'PENDING_VERIFICATION',
  cutoffBatchDate: null,
  createdAt: ago(10),
  paidAt: null,
};

const rejected = {
  status: 'REJECTED',
  cutoffBatchDate: ago(5),
  createdAt: ago(20),
  paidAt: null,
};

const decide = (
  codes: BuyerCodeRow[],
  attempts: Array<{ codeId: string; country: string | null }> = [],
  over: { userId?: string; status?: string } = {}
) =>
  eligibilityFrom({
    userId: over.userId ?? BUYER,
    reseller: { ...reseller, status: over.status ?? reseller.status },
    codes,
    attempts,
    now: NOW,
  });

const stars = (maxStars: 3 | 5, held = false) => ({
  allowed: true,
  maxStars,
  held,
});
const tooEarly = (openFrom: Date | null) => ({
  allowed: false,
  reason: 'TOO_EARLY',
  openFrom,
});
const notABuyer = { allowed: false, reason: 'NOT_A_BUYER', openFrom: null };

const redeemed = code({
  id: 'code-r',
  status: 'REDEEMED',
  redeemedByUserId: BUYER,
  claimedByUserId: null,
  claimedAt: null,
  claimedCountry: null,
  redeemerCountry: 'MY',
});

const attempt = { codeId: 'code-x', country: 'VN' };

describe('eligibilityFrom', () => {
  it('gives 5 stars for a redeemed code, also after it was revoked', () => {
    expect(decide([redeemed])).toEqual({
      ...stars(5),
      codeId: 'code-r',
      country: 'MY',
    });
    expect(decide([{ ...redeemed, status: 'REVOKED' }])).toMatchObject(
      stars(5)
    );
  });

  it.each(['REVOKED', 'EXPIRED'])(
    'gives 3 stars for a %s claim, however recent',
    (status) => {
      expect(decide([code({ status })])).toEqual({
        ...stars(3),
        codeId: 'code-1',
        country: 'TH',
      });
    }
  );

  it('gives 3 stars while the reseller of an unpaid claim is not active', () => {
    expect(decide([code()], [], { status: 'SUSPENDED' })).toMatchObject(
      stars(3)
    );
  });

  it.each([
    ['no settlement', null],
    ['a rejected payment', rejected],
    ['a card checkout opened and not paid', cardCheckoutNotPaid],
  ])('gives 3 stars for a late claim with %s', (_, settlement) => {
    expect(decide([code({ claimedAt: ago(LATE), settlement })])).toMatchObject(
      stars(3)
    );
  });

  it('opens a fresh unpaid claim at the end of the window', () => {
    expect(decide([code({ claimedAt: ago(FRESH) })])).toEqual(
      tooEarly(new Date(ago(FRESH).getTime() + WINDOW * HOUR))
    );
  });

  it.each(['PENDING_VERIFICATION', 'NEEDS_REVIEW'])(
    'waits for the admin while a payment submitted in time is %s',
    (status) => {
      expect(decide([code(submitted(LATE, 10, status))])).toEqual(
        tooEarly(null)
      );
    }
  );

  it('gives 3 stars for a payment submitted after the window', () => {
    expect(decide([code(submitted(60, 50))])).toMatchObject(stars(3));
  });

  it('judges a paid code that cannot activate by when it was paid', () => {
    expect(decide([code(paidActive(10))])).toEqual(tooEarly(null));
    expect(decide([code(paidActive(48.5))])).toMatchObject(stars(3));
  });

  it('takes the best result across all of the customer codes', () => {
    const expired = code({ id: 'code-e', status: 'EXPIRED' });
    expect(decide([expired, redeemed])).toMatchObject({
      ...stars(5),
      codeId: 'code-r',
    });
  });

  it.each([
    ['no code at all', []],
    ['a released claim', [code({ claimedByUserId: null, claimedAt: null })]],
  ])('is not a buyer with %s', (_, codes) => {
    expect(decide(codes)).toEqual(notABuyer);
  });

  it("never counts the reseller's own account", () => {
    const own = { userId: 'reseller-user' };
    expect(
      decide([{ ...redeemed, redeemedByUserId: 'reseller-user' }], [], own)
    ).toEqual(notABuyer);
    expect(decide([], [attempt], own)).toEqual(notABuyer);
  });

  it('gives 3 held stars for a genuine code that could not be used', () => {
    expect(decide([], [attempt])).toEqual({
      ...stars(3, true),
      codeId: 'code-x',
      country: 'VN',
    });
  });

  it('holds a failed code over a claim that is still too early', () => {
    expect(decide([code({ claimedAt: ago(FRESH) })], [attempt])).toMatchObject(
      stars(3, true)
    );
  });

  it('publishes on the customer own code rather than on a failed one', () => {
    expect(decide([code({ claimedAt: ago(LATE) })], [attempt])).toMatchObject({
      ...stars(3),
      codeId: 'code-1',
    });
    expect(decide([redeemed], [attempt])).toMatchObject(stars(5));
  });
});

describe('reviewEligibility', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockDb.resellerProfile.findUnique.mockResolvedValue(reseller);
    mockDb.resellerCode.findMany.mockResolvedValue([redeemed]);
    mockDb.resellerCodeAttempt.findMany.mockResolvedValue([]);
  });

  it("reads only this customer's codes and attempts of this reseller", async () => {
    await expect(reviewEligibility(BUYER, 'res-1', NOW)).resolves.toMatchObject(
      stars(5)
    );
    expect(mockDb.resellerCode.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          resellerId: 'res-1',
          OR: [{ redeemedByUserId: BUYER }, { claimedByUserId: BUYER }],
        },
      })
    );
    expect(mockDb.resellerCodeAttempt.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: BUYER, resellerId: 'res-1' },
      })
    );
  });

  it('is not a buyer of a reseller that does not exist', async () => {
    mockDb.resellerProfile.findUnique.mockResolvedValue(null);
    await expect(reviewEligibility(BUYER, 'res-9', NOW)).resolves.toEqual(
      notABuyer
    );
  });
});
