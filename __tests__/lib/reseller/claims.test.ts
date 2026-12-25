/**
 * @jest-environment node
 */

/**
 * What a buyer is told about a registered code (claim on redeem, Stage 1): the state, the time it
 * can activate at (10:00 ICT, after the 09:00 cutoff) and the buyer's own claim list.
 */

const mockFindMany = jest.fn();
const mockSeller = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerCode: { findMany: (...a: unknown[]) => mockFindMany(...a) },
  },
}));
jest.mock('@/lib/reseller/seller-card', () => ({
  sellerCardForCode: (...a: unknown[]) => mockSeller(...a),
}));

import { claimStateOf, listClaimsForUser } from '@/lib/reseller/claims';

const NOW = new Date('2026-12-26T00:00:00.000Z'); // 07:00 ICT
const BATCH = new Date('2026-12-26T03:00:00.000Z'); // 10:00 ICT
const CUTOFF = new Date('2026-12-26T02:00:00.000Z'); // 09:00 ICT
const YESTERDAY = new Date('2026-12-25T03:00:00.000Z');

const PAYABLE_LATER = new Date('2027-06-01T00:00:00.000Z');
const live = { status: 'ACTIVE', endDate: PAYABLE_LATER };

const state = (
  codeStatus: string,
  settlement: { status: string; cutoffBatchDate: Date | null } | null,
  resellerStatus = 'ACTIVE',
  limits: {
    pendingExpiresAt?: Date;
    contract?: { status: string; endDate: Date };
  } = {}
) =>
  claimStateOf({
    codeStatus,
    resellerStatus,
    settlement,
    pendingExpiresAt: limits.pendingExpiresAt ?? PAYABLE_LATER,
    contract: limits.contract ?? live,
    now: NOW,
  });

const pending = (cutoffBatchDate: Date | null) => ({
  status: 'PENDING_VERIFICATION',
  cutoffBatchDate,
});

describe('claimStateOf', () => {
  it.each([
    ['unpaid', null],
    ['rejected', { status: 'REJECTED', cutoffBatchDate: BATCH }],
    // a card checkout that was opened and not paid: the money service stamps no batch
    ['on an unpaid card checkout', pending(null)],
  ])('awaits payment when %s, with the next cutoff', (_l, settlement) => {
    expect(state('PENDING_PAYMENT', settlement)).toEqual({
      state: 'AWAITING_PAYMENT',
      expectedAt: BATCH,
      payBy: CUTOFF,
    });
  });

  it('is being checked for a batch still ahead', () => {
    expect(state('PENDING_PAYMENT', pending(BATCH))).toEqual({
      state: 'CHECKING',
      expectedAt: BATCH,
      payBy: null,
    });
  });

  it.each([
    ['the batch time has passed', pending(YESTERDAY)],
    ['it is under review', { status: 'NEEDS_REVIEW', cutoffBatchDate: BATCH }],
  ])('is delayed when %s', (_l, settlement) => {
    expect(state('PENDING_PAYMENT', settlement)).toEqual({
      state: 'DELAYED',
      expectedAt: null,
      payBy: null,
    });
  });

  it('is blocked when paid but still not activated', () => {
    expect(
      state('ACTIVE', { status: 'CONFIRMED', cutoffBatchDate: BATCH }).state
    ).toBe('BLOCKED');
  });

  it.each(['EXPIRED', 'REVOKED'])('is closed when the code is %s', (status) => {
    expect(state(status, null).state).toBe('CLOSED');
  });

  const past = new Date('2026-12-25T23:00:00.000Z');

  it.each([
    ['its payment deadline passed', { pendingExpiresAt: past }],
    ['its contract ended', { contract: { status: 'ACTIVE', endDate: past } }],
    [
      'its contract was terminated',
      { contract: { status: 'TERMINATED_BREACH', endDate: PAYABLE_LATER } },
    ],
  ])('is closed when nobody can pay because %s', (_l, limits) => {
    expect(state('PENDING_PAYMENT', null, 'ACTIVE', limits).state).toBe(
      'CLOSED'
    );
    // a payment submitted in time is still checked
    expect(
      state('PENDING_PAYMENT', pending(BATCH), 'ACTIVE', limits).state
    ).toBe('CHECKING');
  });

  it.each([
    ['payment deadline', (at: Date) => ({ pendingExpiresAt: at })],
    [
      'contract end',
      (at: Date) => ({ contract: { status: 'ACTIVE', endDate: at } }),
    ],
  ])('never promises a time after the %s', (_l, limits) => {
    const soon = new Date('2026-12-26T01:00:00.000Z'); // 08:00 ICT
    expect(state('PENDING_PAYMENT', null, 'ACTIVE', limits(soon))).toEqual({
      state: 'AWAITING_PAYMENT',
      expectedAt: BATCH,
      payBy: soon,
    });
  });

  it('is closed for an unpaid code of a reseller who is not active', () => {
    expect(state('PENDING_PAYMENT', null, 'SUSPENDED').state).toBe('CLOSED');
  });
});

describe('listClaimsForUser', () => {
  it('returns the buyer view of each claim, never the code or an account id', async () => {
    mockFindMany.mockResolvedValue([
      {
        id: 'code-1',
        code: 'DAVIN-TONY-ABCDEFGHJK',
        status: 'PENDING_PAYMENT',
        resellerId: 'res-1',
        reseller: { status: 'ACTIVE' },
        settlement: null,
        pendingExpiresAt: PAYABLE_LATER,
        contract: live,
      },
    ]);
    mockSeller.mockResolvedValue({ partnerHandle: 'TONY' });

    const claims = await listClaimsForUser('buyer-1', NOW);

    expect(claims).toEqual([
      {
        codeId: 'code-1',
        codeLast4: 'GHJK',
        state: 'AWAITING_PAYMENT',
        expectedAt: BATCH.toISOString(),
        payBy: CUTOFF.toISOString(),
        seller: { partnerHandle: 'TONY' },
      },
    ]);
    expect(JSON.stringify(claims)).not.toContain('ABCDEFGHJK');
    const where = mockFindMany.mock.calls[0][0].where;
    expect(where.claimedByUserId).toBe('buyer-1');
    // a cancelled claim is shown for 30 days, then drops off
    const since = new Date(NOW.getTime() - 30 * 86_400_000);
    expect(where.OR).toEqual([
      { status: { in: ['PENDING_PAYMENT', 'ACTIVE'] } },
      { status: 'REVOKED', revokedAt: { gte: since } },
      { status: 'EXPIRED', expiredAt: { gte: since } },
    ]);
  });
});
