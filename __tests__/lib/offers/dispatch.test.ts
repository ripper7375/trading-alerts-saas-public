/**
 * @jest-environment node
 */

/**
 * Sending the private offer: the recipients are computed on the server, the admin must echo the
 * previewed count, the price is copied onto each offer, and a repeated send delivers nothing twice.
 */

const mockUserFindMany = jest.fn();
const mockUserFindUnique = jest.fn();
const mockSubscriptionFindMany = jest.fn();
const mockSubscriptionFindUnique = jest.fn();
const mockTrialFindUnique = jest.fn();
const mockInvoiceCount = jest.fn();
const mockPaymentCount = jest.fn();
const mockOfferCount = jest.fn();
const mockOfferUpdateMany = jest.fn();
const mockOfferCreateMany = jest.fn();
const mockOfferFindMany = jest.fn();
const mockConfigFindUnique = jest.fn();

jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: {
      findMany: (...a: unknown[]) => mockUserFindMany(...a),
      findUnique: (...a: unknown[]) => mockUserFindUnique(...a),
    },
    subscription: {
      findMany: (...a: unknown[]) => mockSubscriptionFindMany(...a),
      findUnique: (...a: unknown[]) => mockSubscriptionFindUnique(...a),
    },
    trialGrant: { findUnique: (...a: unknown[]) => mockTrialFindUnique(...a) },
    invoice: { count: (...a: unknown[]) => mockInvoiceCount(...a) },
    payment: { count: (...a: unknown[]) => mockPaymentCount(...a) },
    privateOffer: {
      count: (...a: unknown[]) => mockOfferCount(...a),
      updateMany: (...a: unknown[]) => mockOfferUpdateMany(...a),
      createMany: (...a: unknown[]) => mockOfferCreateMany(...a),
      findMany: (...a: unknown[]) => mockOfferFindMany(...a),
    },
    systemConfig: {
      findUnique: (...a: unknown[]) => mockConfigFindUnique(...a),
    },
  },
}));

import {
  AUTO_SENDER,
  clampValidDays,
  dispatchAutoOffers,
  dispatchOffers,
  findRecipients,
  listBatches,
  MAX_RECIPIENTS_PER_SEND,
  OfferCountMismatchError,
} from '@/lib/offers/dispatch';

const NOW = new Date('2026-12-20T00:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

/** Two users cancelled their trial in time; one never paid-for-anything else. */
function givenCancelledTrials(userIds: string[]): void {
  mockSubscriptionFindMany.mockResolvedValue(
    userIds.map((userId) => ({ userId }))
  );
  mockUserFindUnique.mockResolvedValue({
    role: 'USER',
    tier: 'FREE',
    isActive: true,
    deletedAt: null,
  });
  mockSubscriptionFindUnique.mockResolvedValue({
    status: 'CANCELED',
    cancelRequestedAt: new Date(NOW.getTime() - 4 * DAY),
  });
  mockTrialFindUnique.mockResolvedValue({
    path: 'card',
    startedAt: new Date(NOW.getTime() - 7 * DAY),
    endsAt: new Date(NOW.getTime()),
    excluded: null,
  });
  mockInvoiceCount.mockResolvedValue(0);
  mockPaymentCount.mockResolvedValue(0);
  mockOfferCount.mockResolvedValue(0);
}

describe('offer dispatch', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockOfferUpdateMany.mockResolvedValue({ count: 0 });
    mockConfigFindUnique.mockResolvedValue({ value: '18.50' });
    mockOfferCreateMany.mockImplementation(
      async ({ data }: { data: unknown[] }) => ({ count: data.length })
    );
  });

  it('TRIAL_CANCELLED looks only at cancelled subscriptions that asked to cancel', async () => {
    givenCancelledTrials(['u1', 'u2']);
    await expect(
      findRecipients({ segment: 'TRIAL_CANCELLED' }, NOW)
    ).resolves.toEqual(['u1', 'u2']);
    expect(mockSubscriptionFindMany.mock.calls[0]?.[0]).toMatchObject({
      where: { status: 'CANCELED', cancelRequestedAt: { not: null } },
    });
  });

  it('EMAILS resolves addresses case-insensitively and de-duplicated', async () => {
    mockUserFindMany.mockResolvedValue([{ id: 'u9' }]);
    givenCancelledTrials([]);
    mockUserFindMany.mockResolvedValue([{ id: 'u9' }]);
    await findRecipients(
      {
        segment: 'EMAILS',
        emails: [' Trader@Example.com ', 'trader@example.com', ''],
      },
      NOW
    );
    expect(mockUserFindMany.mock.calls[0]?.[0]).toMatchObject({
      where: { email: { in: ['trader@example.com'] } },
    });
  });

  it('refuses a send whose echoed count differs from the live count', async () => {
    givenCancelledTrials(['u1', 'u2']);
    await expect(
      dispatchOffers(
        { segment: 'TRIAL_CANCELLED', adminId: 'admin-1', expectedCount: 5 },
        NOW
      )
    ).rejects.toBeInstanceOf(OfferCountMismatchError);
    expect(mockOfferCreateMany).not.toHaveBeenCalled();
  });

  it('refuses to send to nobody', async () => {
    givenCancelledTrials([]);
    await expect(
      dispatchOffers(
        { segment: 'TRIAL_CANCELLED', adminId: 'admin-1', expectedCount: 0 },
        NOW
      )
    ).rejects.toBeInstanceOf(OfferCountMismatchError);
  });

  it('creates one ACTIVE offer per recipient with the price copied from SystemConfig and the expiry set', async () => {
    givenCancelledTrials(['u1', 'u2']);
    const result = await dispatchOffers(
      {
        segment: 'TRIAL_CANCELLED',
        adminId: 'admin-1',
        expectedCount: 2,
        validDays: 3,
      },
      NOW
    );

    expect(result.sent).toBe(2);
    expect(result.priceUsd).toBe(18.5);
    expect(result.expiresAt.getTime()).toBe(NOW.getTime() + 3 * DAY);
    const args = mockOfferCreateMany.mock.calls[0]?.[0] as {
      data: Record<string, unknown>[];
      skipDuplicates: boolean;
    };
    expect(args.skipDuplicates).toBe(true);
    expect(args.data).toHaveLength(2);
    for (const row of args.data) {
      expect(row).toMatchObject({
        batchId: result.batchId,
        priceUsd: 18.5,
        status: 'ACTIVE',
        createdBy: 'admin-1',
      });
    }
    expect(args.data.map((row) => row['userId'])).toEqual(['u1', 'u2']);
  });

  it('falls back to the default price when SystemConfig has none', async () => {
    mockConfigFindUnique.mockResolvedValue(null);
    givenCancelledTrials(['u1']);
    const result = await dispatchOffers(
      { segment: 'TRIAL_CANCELLED', adminId: 'a', expectedCount: 1 },
      NOW
    );
    expect(result.priceUsd).toBe(20);
  });

  it('marks stale offers EXPIRED first, so the one-ACTIVE index does not block a new one', async () => {
    givenCancelledTrials(['u1']);
    await dispatchOffers(
      { segment: 'TRIAL_CANCELLED', adminId: 'a', expectedCount: 1 },
      NOW
    );
    expect(mockOfferUpdateMany).toHaveBeenCalledWith({
      where: { status: 'ACTIVE', expiresAt: { lte: NOW } },
      data: { status: 'EXPIRED' },
    });
  });

  it('a repeated send delivers nothing twice: the first send’s live offers drop the recipients', async () => {
    givenCancelledTrials(['u1']);
    mockOfferCount.mockImplementation(
      async ({ where }: { where: { status: string } }) =>
        where.status === 'ACTIVE' ? 1 : 0
    );
    await expect(
      dispatchOffers(
        { segment: 'TRIAL_CANCELLED', adminId: 'a', expectedCount: 1 },
        NOW
      )
    ).rejects.toBeInstanceOf(OfferCountMismatchError);
    expect(mockOfferCreateMany).not.toHaveBeenCalled();
  });

  it('caps one send', async () => {
    const ids = Array.from(
      { length: MAX_RECIPIENTS_PER_SEND + 1 },
      (_, i) => `u${i}`
    );
    givenCancelledTrials(ids);
    await expect(
      dispatchOffers(
        { segment: 'TRIAL_CANCELLED', adminId: 'a', expectedCount: ids.length },
        NOW
      )
    ).rejects.toThrow(/limited to/);
    expect(mockOfferCreateMany).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, 7],
    [Number.NaN, 7],
    [0, 1],
    [3, 3],
    [500, 30],
    ['5', 5],
  ])('clampValidDays(%p) is %p', (input, expected) => {
    expect(clampValidDays(input)).toBe(expected);
  });
});

describe('listBatches', () => {
  it('summarises each send: sent, open, bought, ended, price and sender', async () => {
    const future = new Date(Date.now() + DAY);
    const past = new Date(Date.now() - DAY);
    const base = {
      batchId: 'b1',
      priceUsd: '20.00',
      createdAt: new Date('2026-12-20T00:00:00Z'),
      createdBy: 'admin-1',
    };
    mockOfferFindMany.mockResolvedValue([
      { ...base, status: 'REDEEMED', expiresAt: future },
      { ...base, status: 'ACTIVE', expiresAt: future },
      { ...base, status: 'ACTIVE', expiresAt: past },
      { ...base, status: 'EXPIRED', expiresAt: past },
    ]);
    await expect(listBatches()).resolves.toEqual([
      {
        batchId: 'b1',
        sent: 4,
        redeemed: 1,
        active: 1,
        expired: 2,
        priceUsd: 20,
        createdAt: '2026-12-20T00:00:00.000Z',
        createdBy: 'admin-1',
      },
    ]);
  });
});

describe('dispatchAutoOffers (the 2nd and the 17th)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockOfferUpdateMany.mockResolvedValue({ count: 0 });
    // the price key, then the automatic validity key
    mockConfigFindUnique.mockImplementation(
      async ({ where }: { where: { key: string } }) =>
        where.key === 'private_monthly_offer_price'
          ? { value: '20.00' }
          : where.key === 'private_offer_auto_valid_days'
            ? { value: '5' }
            : null
    );
    mockOfferCreateMany.mockImplementation(
      async ({ data }: { data: unknown[] }) => ({ count: data.length })
    );
    mockOfferFindMany.mockResolvedValue([]); // nobody was ever sent an offer
  });

  it('sends to everyone who cancelled in time and was never offered, as "auto", for the automatic validity', async () => {
    givenCancelledTrials(['u1', 'u2']);

    const result = await dispatchAutoOffers(NOW);

    expect(result).toMatchObject({ status: 'SENT', sent: 2, priceUsd: 20 });
    const args = mockOfferCreateMany.mock.calls[0]?.[0] as {
      data: Record<string, unknown>[];
    };
    expect(args.data.map((row) => row['userId'])).toEqual(['u1', 'u2']);
    for (const row of args.data) {
      expect(row).toMatchObject({
        createdBy: AUTO_SENDER,
        status: 'ACTIVE',
        priceUsd: 20,
        expiresAt: new Date(NOW.getTime() + 5 * DAY), // the configured 5 days
      });
    }
  });

  it('never offers twice: someone who already had an offer, lapsed or not, is left alone', async () => {
    givenCancelledTrials(['u1', 'u2', 'u3']);
    mockOfferFindMany.mockResolvedValue([{ userId: 'u2' }]);

    const result = await dispatchAutoOffers(NOW);

    expect(result).toMatchObject({ status: 'SENT', sent: 2 });
    const args = mockOfferCreateMany.mock.calls[0]?.[0] as {
      data: Record<string, unknown>[];
    };
    expect(args.data.map((row) => row['userId'])).toEqual(['u1', 'u3']);
    // asks about every candidate, any status
    expect(mockOfferFindMany.mock.calls[0]?.[0]).toMatchObject({
      where: { userId: { in: ['u1', 'u2', 'u3'] } },
    });
  });

  it('sends nothing when nobody is eligible', async () => {
    givenCancelledTrials([]);
    await expect(dispatchAutoOffers(NOW)).resolves.toEqual({
      status: 'NOBODY',
    });
    expect(mockOfferCreateMany).not.toHaveBeenCalled();
  });

  it('sends nothing when everyone eligible was offered before (a repeated run is harmless)', async () => {
    givenCancelledTrials(['u1']);
    mockOfferFindMany.mockResolvedValue([{ userId: 'u1' }]);
    await expect(dispatchAutoOffers(NOW)).resolves.toEqual({
      status: 'NOBODY',
    });
    expect(mockOfferCreateMany).not.toHaveBeenCalled();
  });

  it('a big backlog goes out in batches: the first MAX recipients now, the rest next run', async () => {
    const ids = Array.from(
      { length: MAX_RECIPIENTS_PER_SEND + 30 },
      (_, i) => `u${i}`
    );
    givenCancelledTrials(ids);

    const result = await dispatchAutoOffers(NOW);

    expect(result).toMatchObject({
      status: 'SENT',
      sent: MAX_RECIPIENTS_PER_SEND,
    });
    const args = mockOfferCreateMany.mock.calls[0]?.[0] as { data: unknown[] };
    expect(args.data).toHaveLength(MAX_RECIPIENTS_PER_SEND);
  });

  it('marks stale offers EXPIRED first, so the one-ACTIVE index never blocks the run', async () => {
    givenCancelledTrials(['u1']);
    await dispatchAutoOffers(NOW);
    expect(mockOfferUpdateMany).toHaveBeenCalledWith({
      where: { status: 'ACTIVE', expiresAt: { lte: NOW } },
      data: { status: 'EXPIRED' },
    });
  });
});
