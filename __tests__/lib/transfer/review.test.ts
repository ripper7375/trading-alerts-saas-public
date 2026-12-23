/**
 * @jest-environment node
 */

/**
 * WP-B3: approving, rejecting and refunding a transfer. This is where money
 * becomes access, so each rule has its own case:
 *
 *   - one approval grants once (a conditional update inside one transaction);
 *   - one bank reference pays one order;
 *   - underpaid is refused, overpaid is approved and the difference reported;
 *   - the period starts at the latest of now, the trial end and the current
 *     prepaid expiry, in calendar months, so paying early loses no days;
 *   - a transfer made BEFORE the trial ended earns one extra month, once;
 *   - a live card subscription blocks approval;
 *   - a refund takes back what that order bought, and nothing more.
 */

const tx = {
  $queryRaw: jest.fn(),
  transferOrder: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    updateMany: jest.fn(),
  },
  subscription: { findUnique: jest.fn(), upsert: jest.fn(), update: jest.fn() },
  trialGrant: { findUnique: jest.fn() },
  payment: { create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
  user: { findUnique: jest.fn(), update: jest.fn() },
  notification: { create: jest.fn() },
  outboxEvent: { create: jest.fn() },
};
let rolledBack = false;
const mockTransaction = jest.fn(async (fn: (t: typeof tx) => unknown) => {
  try {
    return await fn(tx);
  } catch (error) {
    rolledBack = true;
    throw error;
  }
});
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: { $transaction: (fn: never) => mockTransaction(fn) },
}));

import {
  approveTransfer,
  refundTransfer,
  rejectTransfer,
} from '@/lib/transfer/review';

const NOW = new Date('2026-12-15T10:00:00.000Z');
const day = (iso: string) => new Date(iso);

const ORDER = {
  id: 'ord-1',
  reference: 'DT23456789AB',
  userId: 'user-1',
  planType: 'FOUR_MONTH',
  priceUsd: 95,
  amountThb: 3325,
  country: 'TH',
  status: 'PENDING_REVIEW',
  bonusMonths: 0,
};

const approve = (patch: Record<string, unknown> = {}) =>
  approveTransfer({
    orderId: 'ord-1',
    adminId: 'admin-1',
    bankReference: ' BK-0001 ',
    amountReceivedThb: 3325,
    transferredAt: day('2026-12-15T09:00:00.000Z'),
    now: NOW,
    ...patch,
  } as never);

beforeEach(() => {
  jest.clearAllMocks();
  rolledBack = false;
  tx.transferOrder.findUnique.mockResolvedValue(ORDER);
  tx.transferOrder.findFirst.mockResolvedValue(null);
  tx.transferOrder.updateMany.mockResolvedValue({ count: 1 });
  tx.subscription.findUnique.mockResolvedValue(null);
  tx.subscription.upsert.mockResolvedValue({ id: 'sub-1' });
  tx.trialGrant.findUnique.mockResolvedValue(null);
  tx.payment.create.mockResolvedValue({ id: 'pay-1' });
  tx.payment.updateMany.mockResolvedValue({ count: 1 });
  tx.user.findUnique.mockResolvedValue({
    trialStatus: 'NOT_STARTED',
    tier: 'FREE',
  });
});

describe('approveTransfer', () => {
  it('grants the plan: order, payment, subscription, tier, outbox and notification in one transaction', async () => {
    const result = await approve();

    expect(result).toMatchObject({
      ok: true,
      bonusMonths: 0,
      differenceThb: 0,
      periodEndsAt: day('2027-04-15T10:00:00.000Z'),
    });
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(tx.transferOrder.updateMany).toHaveBeenCalledWith({
      where: { id: 'ord-1', status: { in: ['PENDING_REVIEW', 'EXPIRED'] } },
      data: {
        status: 'APPROVED',
        bankReference: 'BK-0001',
        amountReceivedThb: 3325,
        transferredAt: day('2026-12-15T09:00:00.000Z'),
        approvedAt: NOW,
        approvedBy: 'admin-1',
        bonusMonths: 0,
      },
    });
    expect(tx.payment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        provider: 'BANK_TRANSFER',
        providerPaymentId: 'DT23456789AB',
        status: 'COMPLETED',
        amount: 3325,
        amountUSD: 95,
        currency: 'THB',
        country: 'TH',
        planType: 'FOUR_MONTH',
        paidAt: day('2026-12-15T09:00:00.000Z'),
      }),
    });
    const upsert = tx.subscription.upsert.mock.calls[0]![0];
    expect(upsert.where).toEqual({ userId: 'user-1' });
    const data = {
      status: 'ACTIVE',
      planType: 'FOUR_MONTH',
      amountUsd: 95,
      billingProvider: 'BANK_TRANSFER',
      prepaidReference: 'DT23456789AB',
      expiresAt: day('2027-04-15T10:00:00.000Z'),
      renewalReminderSent: false,
    };
    expect(upsert.update).toMatchObject(data);
    expect(upsert.create).toMatchObject({ userId: 'user-1', ...data });
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: expect.objectContaining({ tier: 'PRO', hasUsedFreeTrial: true }),
    });
    expect(tx.outboxEvent.create).toHaveBeenCalledWith({
      data: {
        aggregateType: 'User',
        aggregateId: 'user-1',
        eventType: 'TIER_UPGRADED',
        payload: {
          tier: 'PRO',
          provider: 'BANK_TRANSFER',
          billingPeriod: 'four_month',
          priceUsd: 95,
        },
      },
    });
    expect(tx.notification.create).toHaveBeenCalled();
  });

  it('removes a dead card subscription and any dLocal marker, or the prepaid crons would never end the plan', async () => {
    tx.subscription.findUnique.mockResolvedValue({
      status: 'CANCELED',
      stripeSubscriptionId: 'sub_dead',
      dLocalPaymentId: 'dl_old',
      expiresAt: day('2027-06-01T00:00:00.000Z'),
    });
    await approve();
    const update = tx.subscription.upsert.mock.calls[0]![0].update;
    expect(update).toMatchObject({
      stripeSubscriptionId: null,
      stripeCurrentPeriodEnd: null,
      stripeScheduleId: null,
      cancelAtPeriodEnd: false,
      dLocalPaymentId: null,
    });
    // ...and the dead card row's future date is NOT stacked onto the new plan.
    expect(update.expiresAt).toEqual(day('2027-04-15T10:00:00.000Z'));
  });

  it('is refused while a card subscription is live, and grants nothing', async () => {
    tx.subscription.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      stripeSubscriptionId: 'sub_live',
    });
    expect(await approve()).toEqual({
      ok: false,
      reason: 'LIVE_CARD_SUBSCRIPTION',
    });
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(rolledBack).toBe(true);
  });

  it.each(['ACTIVE', 'TRIALING', 'PAST_DUE', 'UNPAID'])(
    'is refused for a %s card subscription (an UNPAID card row is not overwritten, H-12)',
    async (status) => {
      tx.subscription.findUnique.mockResolvedValue({
        status,
        stripeSubscriptionId: 'sub_live',
      });
      expect(await approve()).toEqual({
        ok: false,
        reason: 'LIVE_CARD_SUBSCRIPTION',
      });
      expect(tx.payment.create).not.toHaveBeenCalled();
    }
  );

  it("is refused while a partner's complimentary plan is running (a payment would only overlap it), and grants nothing", async () => {
    tx.subscription.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      billingProvider: 'RESELLER_COMP',
      stripeSubscriptionId: null,
      expiresAt: day('2027-03-01T00:00:00.000Z'),
    });
    expect(await approve()).toEqual({
      ok: false,
      reason: 'PARTNER_PLAN_ACTIVE',
    });
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(tx.subscription.upsert).not.toHaveBeenCalled();
    expect(rolledBack).toBe(true);
  });

  it('is approved when the partner plan has already ended', async () => {
    tx.subscription.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      billingProvider: 'RESELLER_COMP',
      stripeSubscriptionId: null,
      expiresAt: day('2026-12-01T00:00:00.000Z'),
    });
    expect(await approve()).toMatchObject({ ok: true });
  });

  it('starts at the end of a live prepaid plan, so paying early loses no days', async () => {
    tx.subscription.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      billingProvider: 'BANK_TRANSFER',
      stripeSubscriptionId: null,
      expiresAt: day('2027-01-31T00:00:00.000Z'),
    });
    const result = await approve();
    expect(result).toMatchObject({
      periodEndsAt: day('2027-05-31T00:00:00.000Z'),
    });
  });

  describe('days still left on an earlier plan or trial are kept, and the customer is told', () => {
    const outboxPayload = () =>
      tx.outboxEvent.create.mock.calls[0]![0].data.payload;
    const noticeBody = (): string =>
      tx.notification.create.mock.calls[0]![0].data.body;

    it.each([
      [
        'a bank-transfer plan',
        { status: 'ACTIVE', billingProvider: 'BANK_TRANSFER' },
      ],
      [
        'a redeemed reseller pass',
        { status: 'ACTIVE', billingProvider: 'RESELLER_CODE' },
      ],
    ])(
      'tells the customer how many days %s carried over and when PRO now ends',
      async (_label, plan) => {
        tx.subscription.findUnique.mockResolvedValue({
          ...plan,
          stripeSubscriptionId: null,
          // 46 days 14 hours after NOW: 47 whole days are shown
          expiresAt: day('2027-01-31T00:00:00.000Z'),
        });

        const result = await approve();

        expect(result).toMatchObject({
          ok: true,
          carriedDays: 47,
          periodEndsAt: day('2027-05-31T00:00:00.000Z'),
        });
        // the localized e-mail (operation-service) prints these two
        expect(outboxPayload()).toMatchObject({
          carriedDays: 47,
          endsAt: '2027-05-31T00:00:00.000Z',
        });
        // the in-app notice, day first, with the zone named
        expect(noticeBody()).toContain('Days carried over: 47.');
        expect(noticeBody()).toContain(
          'Your PRO now runs until 31/05/2027 00:00 UTC.'
        );
        expect(noticeBody()).toContain('they are kept');
      }
    );

    it('counts a running trial the same way', async () => {
      tx.trialGrant.findUnique.mockResolvedValue({
        endsAt: day('2026-12-20T10:00:00.000Z'),
      });

      const result = await approve({
        transferredAt: day('2026-12-15T09:00:00.000Z'),
      });

      expect(result).toMatchObject({ ok: true, carriedDays: 5 });
      expect(outboxPayload()).toMatchObject({ carriedDays: 5 });
      expect(noticeBody()).toContain('Days carried over: 5.');
    });

    it('says nothing about carried days when nothing was left (no plan)', async () => {
      const result = await approve();

      expect(result).toMatchObject({ ok: true, carriedDays: 0 });
      expect(outboxPayload()).not.toHaveProperty('carriedDays');
      expect(outboxPayload()).not.toHaveProperty('endsAt');
      expect(noticeBody()).not.toContain('carried over');
    });

    it('says nothing about carried days when the earlier plan has already ended', async () => {
      tx.subscription.findUnique.mockResolvedValue({
        status: 'ACTIVE',
        billingProvider: 'BANK_TRANSFER',
        stripeSubscriptionId: null,
        expiresAt: day('2026-12-10T00:00:00.000Z'),
      });

      const result = await approve();

      expect(result).toMatchObject({ ok: true, carriedDays: 0 });
      expect(outboxPayload()).not.toHaveProperty('carriedDays');
    });
  });

  it('starts at the end of the trial when that is later than now', async () => {
    tx.trialGrant.findUnique.mockResolvedValue({
      endsAt: day('2026-12-20T10:00:00.000Z'),
    });
    const result = await approve({
      transferredAt: day('2026-12-15T09:00:00.000Z'),
    });
    // transferred before the trial ended: 4 months + 1 bonus from the trial end
    expect(result).toMatchObject({
      bonusMonths: 1,
      periodEndsAt: day('2027-05-20T10:00:00.000Z'),
    });
  });

  it('gives the bonus month one minute before the trial ends, not one minute after', async () => {
    const trialEnd = day('2026-12-15T09:00:00.000Z');
    tx.trialGrant.findUnique.mockResolvedValue({ endsAt: trialEnd });

    const before = await approve({
      transferredAt: day('2026-12-15T08:59:00.000Z'),
    });
    expect(before).toMatchObject({ bonusMonths: 1 });

    const after = await approve({
      transferredAt: day('2026-12-15T09:01:00.000Z'),
    });
    expect(after).toMatchObject({ bonusMonths: 0 });
  });

  describe('a free sample trial earns no bonus month (D-2)', () => {
    const trialEnd = day('2026-12-20T10:00:00.000Z');
    const paidDuringTrial = { transferredAt: day('2026-12-15T09:00:00.000Z') };

    it('gets no bonus, and still keeps its sample days', async () => {
      tx.trialGrant.findUnique.mockResolvedValue({
        endsAt: trialEnd,
        path: 'sample_code',
      });
      const result = await approve(paidDuringTrial);
      // 4 months from the sample's end, not 5
      expect(result).toMatchObject({
        bonusMonths: 0,
        periodEndsAt: day('2027-04-20T10:00:00.000Z'),
      });
      expect(result.ok && result.carriedDays).toBeGreaterThan(0);
      expect(tx.transferOrder.findFirst).not.toHaveBeenCalled();
      expect(tx.trialGrant.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ select: { endsAt: true, path: true } })
      );
    });

    it.each([['no_card'], ['card']])(
      'leaves the bonus of a %s trial as it was',
      async (path) => {
        tx.trialGrant.findUnique.mockResolvedValue({ endsAt: trialEnd, path });
        expect(await approve(paidDuringTrial)).toMatchObject({
          bonusMonths: 1,
          periodEndsAt: day('2027-05-20T10:00:00.000Z'),
        });
      }
    );
  });

  it('locks the User row before it reads the plan and the trial (P-M2-1 F2)', async () => {
    await approve();

    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const [sql, userId] = tx.$queryRaw.mock.calls[0] as [string[], string];
    expect(sql.join('?')).toBe(
      'SELECT "id" FROM "User" WHERE "id" = ? FOR UPDATE'
    );
    expect(userId).toBe('user-1');
    const locked = tx.$queryRaw.mock.invocationCallOrder[0]!;
    expect(locked).toBeLessThan(
      tx.subscription.findUnique.mock.invocationCallOrder[0]!
    );
    expect(locked).toBeLessThan(
      tx.trialGrant.findUnique.mock.invocationCallOrder[0]!
    );
  });

  it('gives the bonus month only once per user', async () => {
    tx.trialGrant.findUnique.mockResolvedValue({
      endsAt: day('2026-12-20T00:00:00.000Z'),
    });
    tx.transferOrder.findFirst.mockResolvedValue({ id: 'earlier' });
    expect(await approve()).toMatchObject({ bonusMonths: 0 });
    expect(tx.transferOrder.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          bonusMonths: { gt: 0 },
          status: { in: ['APPROVED', 'REFUNDED'] },
        }),
      })
    );
  });

  it('turns an active no-card trial into a converted one, so the expiry job leaves it', async () => {
    tx.user.findUnique.mockResolvedValue({
      trialStatus: 'ACTIVE',
      tier: 'PRO',
    });
    await approve();
    expect(tx.user.update.mock.calls[0]![0].data).toMatchObject({
      trialStatus: 'CONVERTED',
      trialConvertedAt: NOW,
    });
  });

  it('prices a yearly order as twelve months', async () => {
    tx.transferOrder.findUnique.mockResolvedValue({
      ...ORDER,
      planType: 'YEARLY',
      priceUsd: 205,
      amountThb: 7175,
    });
    const result = await approve({ amountReceivedThb: 7175 });
    expect(result).toMatchObject({
      periodEndsAt: day('2027-12-15T10:00:00.000Z'),
    });
    expect(
      tx.outboxEvent.create.mock.calls[0]![0].data.payload.billingPeriod
    ).toBe('yearly');
  });

  it('refuses an underpayment and writes nothing', async () => {
    expect(await approve({ amountReceivedThb: 3324 })).toEqual({
      ok: false,
      reason: 'UNDERPAID',
    });
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(rolledBack).toBe(true);
  });

  it('approves an overpayment and reports the difference to be refunded', async () => {
    expect(await approve({ amountReceivedThb: 3400 })).toMatchObject({
      ok: true,
      differenceThb: 75,
    });
  });

  it('may approve money that arrived after the order lapsed, if the amount matches', async () => {
    tx.transferOrder.findUnique.mockResolvedValue({
      ...ORDER,
      status: 'EXPIRED',
    });
    expect(await approve()).toMatchObject({ ok: true });
  });

  it.each(['APPROVED', 'REJECTED', 'REFUNDED', 'AWAITING_SLIP'])(
    'refuses an order that is %s',
    async (status) => {
      tx.transferOrder.findUnique.mockResolvedValue({ ...ORDER, status });
      expect(await approve()).toEqual({ ok: false, reason: 'NOT_PENDING' });
      expect(tx.payment.create).not.toHaveBeenCalled();
    }
  );

  it('grants once when two approvals race: the loser matches no row', async () => {
    tx.transferOrder.updateMany.mockResolvedValue({ count: 0 });
    expect(await approve()).toEqual({ ok: false, reason: 'NOT_PENDING' });
    expect(tx.payment.create).not.toHaveBeenCalled();
  });

  it('refuses a bank reference another order already used', async () => {
    tx.transferOrder.updateMany.mockRejectedValue(
      Object.assign(new Error('unique'), { code: 'P2002' })
    );
    expect(await approve()).toEqual({
      ok: false,
      reason: 'BANK_REFERENCE_USED',
    });
  });

  it('is NOT_FOUND for an unknown order', async () => {
    tx.transferOrder.findUnique.mockResolvedValue(null);
    expect(await approve()).toEqual({ ok: false, reason: 'NOT_FOUND' });
  });

  it.each([
    ['no bank reference', { bankReference: '   ' }],
    ['a zero amount', { amountReceivedThb: 0 }],
    ['a fractional amount', { amountReceivedThb: 3325.5 }],
    ['an invalid transfer time', { transferredAt: new Date('nope') }],
    [
      'a transfer time in the future',
      { transferredAt: day('2026-12-16T00:00:00.000Z') },
    ],
  ])('refuses %s before touching the database', async (_label, patch) => {
    expect(await approve(patch)).toEqual({
      ok: false,
      reason: 'INVALID_INPUT',
    });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('lets an unexpected database error through', async () => {
    tx.payment.create.mockRejectedValue(new Error('connection lost'));
    await expect(approve()).rejects.toThrow('connection lost');
  });
});

describe('rejectTransfer', () => {
  it('records the reason and tells the user', async () => {
    const result = await rejectTransfer({
      orderId: 'ord-1',
      adminId: 'admin-1',
      reason: '  Amount does not match  ',
      now: NOW,
    });
    expect(result).toEqual({ ok: true });
    expect(tx.transferOrder.updateMany).toHaveBeenCalledWith({
      where: { id: 'ord-1', status: { in: ['PENDING_REVIEW', 'EXPIRED'] } },
      data: {
        status: 'REJECTED',
        rejectReason: 'Amount does not match',
        approvedBy: 'admin-1',
      },
    });
    expect(tx.notification.create).toHaveBeenCalled();
  });

  it.each(['', '   ', 'x'.repeat(501)])(
    'needs a reason of 1-500 characters (%#)',
    async (reason) => {
      expect(
        await rejectTransfer({
          orderId: 'ord-1',
          adminId: 'a',
          reason,
          now: NOW,
        })
      ).toEqual({
        ok: false,
        reason: 'INVALID_INPUT',
      });
      expect(mockTransaction).not.toHaveBeenCalled();
    }
  );

  it('is NOT_PENDING when the order was already decided', async () => {
    tx.transferOrder.updateMany.mockResolvedValue({ count: 0 });
    expect(
      await rejectTransfer({
        orderId: 'ord-1',
        adminId: 'a',
        reason: 'no',
        now: NOW,
      })
    ).toEqual({
      ok: false,
      reason: 'NOT_PENDING',
    });
  });

  it('is NOT_FOUND for an unknown order', async () => {
    tx.transferOrder.findUnique.mockResolvedValue(null);
    expect(
      await rejectTransfer({
        orderId: 'x',
        adminId: 'a',
        reason: 'no',
        now: NOW,
      })
    ).toEqual({
      ok: false,
      reason: 'NOT_FOUND',
    });
  });
});

describe('refundTransfer', () => {
  const approved = { ...ORDER, status: 'APPROVED', bonusMonths: 1 };
  const refund = () =>
    refundTransfer({ orderId: 'ord-1', adminId: 'admin-1', now: NOW });

  beforeEach(() => {
    tx.transferOrder.findUnique.mockResolvedValue(approved);
    tx.subscription.findUnique.mockResolvedValue({
      id: 'sub-1',
      status: 'ACTIVE',
      billingProvider: 'BANK_TRANSFER',
      stripeSubscriptionId: null,
      expiresAt: day('2027-05-15T10:00:00.000Z'),
    });
  });

  it('locks the User row before it writes anything or reads the plan', async () => {
    await refundTransfer({ orderId: 'order-1', adminId: 'admin-1' });

    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const [sql, userId] = tx.$queryRaw.mock.calls[0] as [string[], string];
    expect(sql.join('?')).toBe(
      'SELECT "id" FROM "User" WHERE "id" = ? FOR UPDATE'
    );
    expect(userId).toBe('user-1');
    const locked = tx.$queryRaw.mock.invocationCallOrder[0]!;
    for (const later of [
      tx.transferOrder.updateMany,
      tx.subscription.findUnique,
    ]) {
      expect(locked).toBeLessThan(later.mock.invocationCallOrder[0]!);
    }
  });

  it('takes no lock for an order that does not exist', async () => {
    tx.transferOrder.findUnique.mockResolvedValue(null);
    await refundTransfer({ orderId: 'nope', adminId: 'admin-1' });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('marks the order and payment refunded', async () => {
    await refund();
    expect(tx.transferOrder.updateMany).toHaveBeenCalledWith({
      where: { id: 'ord-1', status: 'APPROVED' },
      data: { status: 'REFUNDED', refundedAt: NOW },
    });
    expect(tx.payment.updateMany).toHaveBeenCalledWith({
      where: { providerPaymentId: 'DT23456789AB', provider: 'BANK_TRANSFER' },
      data: { status: 'REFUNDED', refundedAt: NOW },
    });
  });

  it('ends access when nothing paid for is left: 4 months + 1 bonus taken back', async () => {
    // expiry 2027-05-15 minus 5 months = 2026-12-15, which is now: nothing left
    const result = await refund();
    expect(result).toEqual({ ok: true, accessEnded: true });
    expect(tx.subscription.update).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      data: { status: 'CANCELED', expiresAt: NOW },
    });
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { tier: 'FREE' },
    });
    expect(tx.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: 'TIER_DOWNGRADED',
        payload: { tier: 'FREE', reason: 'REFUNDED' },
      }),
    });
  });

  it('only shortens the plan when time from another order remains', async () => {
    tx.subscription.findUnique.mockResolvedValue({
      id: 'sub-1',
      status: 'ACTIVE',
      billingProvider: 'BANK_TRANSFER',
      stripeSubscriptionId: null,
      expiresAt: day('2028-05-15T10:00:00.000Z'),
    });
    expect(await refund()).toEqual({ ok: true, accessEnded: false });
    expect(tx.subscription.update).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      data: { expiresAt: day('2027-12-15T10:00:00.000Z') },
    });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('leaves a customer who has since moved to a card plan alone', async () => {
    tx.subscription.findUnique.mockResolvedValue({
      id: 'sub-1',
      status: 'ACTIVE',
      billingProvider: null,
      stripeSubscriptionId: 'sub_new',
      expiresAt: day('2027-05-15T10:00:00.000Z'),
    });
    expect(await refund()).toEqual({ ok: true, accessEnded: false });
    expect(tx.subscription.update).not.toHaveBeenCalled();
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('only refunds an approved order, once', async () => {
    tx.transferOrder.updateMany.mockResolvedValue({ count: 0 });
    expect(await refund()).toEqual({ ok: false, reason: 'NOT_PENDING' });
    expect(tx.subscription.update).not.toHaveBeenCalled();
  });

  it('is NOT_FOUND for an unknown order', async () => {
    tx.transferOrder.findUnique.mockResolvedValue(null);
    expect(await refund()).toEqual({ ok: false, reason: 'NOT_FOUND' });
  });
});
