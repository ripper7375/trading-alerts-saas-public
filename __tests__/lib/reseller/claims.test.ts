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

const state = (
  codeStatus: string,
  settlement: { status: string; cutoffBatchDate: Date | null } | null,
  resellerStatus = 'ACTIVE'
) => claimStateOf({ codeStatus, resellerStatus, settlement, now: NOW });

const pending = (cutoffBatchDate: Date | null) => ({
  status: 'PENDING_VERIFICATION',
  cutoffBatchDate,
});

describe('claimStateOf', () => {
  it.each([
    ['unpaid', null],
    ['rejected', { status: 'REJECTED', cutoffBatchDate: BATCH }],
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
    ['no batch is stamped', pending(null)],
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
