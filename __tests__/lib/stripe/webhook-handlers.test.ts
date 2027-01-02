/**
 * Unit Tests: Stripe Webhook Handlers
 * Tests all webhook event handlers in lib/stripe/webhook-handlers.ts
 */

import { describe, it, expect, beforeEach } from '@jest/globals';
import type Stripe from 'stripe';

// Mock Prisma
const mockUserUpdate = jest.fn();
const mockUserFindUnique = jest.fn();
const mockSubscriptionFindFirst = jest.fn();
const mockSubscriptionFindUnique = jest.fn();
const mockSubscriptionUpdate = jest.fn();
const mockSubscriptionUpsert = jest.fn();
const mockInvoiceUpsert = jest.fn();
const mockTrialGrantUpsert = jest.fn();
const mockAffiliateCodeFindUnique = jest.fn();
const mockAffiliateCodeUpdate = jest.fn();
const mockAffiliateCodeUpdateMany = jest.fn();
const mockCommissionFindFirst = jest.fn();
const mockCommissionFindMany = jest.fn();
const mockCommissionCreate = jest.fn();
const mockCommissionUpdate = jest.fn();
const mockCommissionUpdateMany = jest.fn();
const mockAffiliateProfileUpdate = jest.fn();
const mockTransaction = jest.fn();
const mockTransferOrderUpdateMany = jest.fn();
const mockPrivateOfferFindFirst = jest.fn();
const mockPrivateOfferUpdateMany = jest.fn();

// no SystemConfig rows here: the built-in trial length and alert limit apply
const mockReleaseUnpaidOrders = jest.fn();
jest.mock('@/lib/remittance/release-unpaid', () => ({
  releaseUnpaidOrdersQuietly: (...args: unknown[]) =>
    mockReleaseUnpaidOrders(...args),
}));

jest.mock('@/lib/billing/plan-terms', () => ({
  getPlanTerms: jest.fn(async () => ({ trialDays: 7, maxAlerts: 100 })),
}));
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: {
      update: (...args: unknown[]) => mockUserUpdate(...args),
      findUnique: (...args: unknown[]) => mockUserFindUnique(...args),
    },
    trialGrant: {
      upsert: (...args: unknown[]) => mockTrialGrantUpsert(...args),
    },
    transferOrder: {
      updateMany: (...args: unknown[]) => mockTransferOrderUpdateMany(...args),
    },
    privateOffer: {
      findFirst: (...args: unknown[]) => mockPrivateOfferFindFirst(...args),
      updateMany: (...args: unknown[]) => mockPrivateOfferUpdateMany(...args),
    },
    subscription: {
      findFirst: (...args: unknown[]) => mockSubscriptionFindFirst(...args),
      findUnique: (...args: unknown[]) => mockSubscriptionFindUnique(...args),
      update: (...args: unknown[]) => mockSubscriptionUpdate(...args),
      upsert: (...args: unknown[]) => mockSubscriptionUpsert(...args),
    },
    invoice: {
      upsert: (...args: unknown[]) => mockInvoiceUpsert(...args),
    },
    affiliateCode: {
      findUnique: (...args: unknown[]) => mockAffiliateCodeFindUnique(...args),
      update: (...args: unknown[]) => mockAffiliateCodeUpdate(...args),
      updateMany: (...args: unknown[]) => mockAffiliateCodeUpdateMany(...args),
    },
    commission: {
      findFirst: (...args: unknown[]) => mockCommissionFindFirst(...args),
      findMany: (...args: unknown[]) => mockCommissionFindMany(...args),
      create: (...args: unknown[]) => mockCommissionCreate(...args),
      update: (...args: unknown[]) => mockCommissionUpdate(...args),
      updateMany: (...args: unknown[]) => mockCommissionUpdateMany(...args),
    },
    affiliateProfile: {
      update: (...args: unknown[]) => mockAffiliateProfileUpdate(...args),
    },
    $transaction: (...args: unknown[]) => mockTransaction(...args),
  },
}));

// Mock email functions
const mockSendSubscriptionConfirmationEmail = jest.fn();
const mockSendSubscriptionCanceledEmail = jest.fn();
const mockSendPaymentFailedEmail = jest.fn();
const mockSendPaymentReceiptEmail = jest.fn();

jest.mock('@/lib/email/subscription-emails', () => ({
  __esModule: true,
  sendSubscriptionCanceledEmail: (...args: unknown[]) =>
    mockSendSubscriptionCanceledEmail(...args),
  sendPaymentFailedEmail: (...args: unknown[]) =>
    mockSendPaymentFailedEmail(...args),
  sendPaymentReceiptEmail: (...args: unknown[]) =>
    mockSendPaymentReceiptEmail(...args),
  sendAffiliateCommissionEmail: jest.fn(),
}));

// The admin's SystemConfig PRO price; deliberately not the $29 default so
// a hardcoded figure would fail these tests.
// The SystemConfig discount and commission percentages are a ceiling on a
// code's own (see lib/affiliate/effective-rate.ts); 20/20 matches the codes
// used below, so only the ceiling tests change them.
const mockGetAffiliateConfig = jest.fn();
jest.mock('@/lib/affiliate/db', () => ({
  __esModule: true,
  getBasePriceUsd: () => Promise.resolve(35),
  getAnnualPriceUsd: () => Promise.resolve(350),
  getFourMonthPriceUsd: () => Promise.resolve(95),
  getAffiliateConfigFromDB: (...args: unknown[]) =>
    mockGetAffiliateConfig(...args),
}));

jest.mock('@/lib/email/email', () => ({
  __esModule: true,
  sendSubscriptionConfirmationEmail: (...args: unknown[]) =>
    mockSendSubscriptionConfirmationEmail(...args),
}));

const mockCalculateFullBreakdown = jest.fn().mockReturnValue({
  grossRevenue: 29,
  discountAmount: 0,
  netRevenue: 29,
  commissionAmount: 5.8,
});

jest.mock('@/lib/affiliate/commission-calculator', () => ({
  __esModule: true,
  calculateFullBreakdown: (...args: unknown[]) =>
    mockCalculateFullBreakdown(...args),
}));

const mockChargesRetrieve = jest.fn();
const mockSubscriptionsRetrieve = jest.fn();
const mockGetInvoiceMonthsById = jest.fn();
const mockReleaseSchedule = jest.fn();

jest.mock('@/lib/stripe/stripe', () => ({
  __esModule: true,
  getStripeClient: () => ({
    charges: { retrieve: (...args: unknown[]) => mockChargesRetrieve(...args) },
    subscriptions: {
      retrieve: (...args: unknown[]) => mockSubscriptionsRetrieve(...args),
    },
  }),
  getInvoiceMonthsById: (...args: unknown[]) =>
    mockGetInvoiceMonthsById(...args),
  releaseSubscriptionSchedule: (...args: unknown[]) =>
    mockReleaseSchedule(...args),
}));

// A payment on an account that already holds PRO is parked: its own tests are in
// duplicate-card-payment.test.ts.
const mockParkDuplicateCardPayment = jest.fn();
jest.mock('@/lib/stripe/duplicate-card-payment', () => ({
  __esModule: true,
  parkDuplicateCardPayment: (...args: unknown[]) =>
    mockParkDuplicateCardPayment(...args),
}));

// One free trial per card: its own tests are in card-trial-guard.test.ts.
const mockEnforceOneTrialPerCard = jest.fn();
jest.mock('@/lib/stripe/card-trial-guard', () => ({
  __esModule: true,
  enforceOneTrialPerCard: (...args: unknown[]) =>
    mockEnforceOneTrialPerCard(...args),
}));

import { addCalendarMonths } from '@/lib/billing/plan-cadence';
import {
  handleCheckoutCompleted,
  handleSubscriptionUpdated,
  handleSubscriptionDeleted,
  handleInvoiceFailed,
  handleInvoiceSucceeded,
  handleChargeRefunded,
  handleChargeDisputeCreated,
} from '@/lib/stripe/webhook-handlers';

describe('Stripe Webhook Handlers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetInvoiceMonthsById.mockResolvedValue({});
    mockReleaseSchedule.mockResolvedValue('released');
    mockSubscriptionsRetrieve.mockResolvedValue({ status: 'trialing' });
    // An account that holds no plan yet: the common case for a checkout.
    mockSubscriptionFindUnique.mockResolvedValue(null);
    mockParkDuplicateCardPayment.mockResolvedValue({ cancelled: true });
    mockEnforceOneTrialPerCard.mockResolvedValue({
      trialStands: true,
      decision: { outcome: 'FIRST_USE' },
    });
  });

  describe('handleCheckoutCompleted', () => {
    const mockSession = {
      id: 'cs_test_123',
      metadata: { userId: 'user-123' },
      customer: 'cus_test_123',
      subscription: 'sub_test_123',
    } as unknown as Stripe.Checkout.Session;

    it('records the SystemConfig annual price for a yearly checkout', async () => {
      mockUserUpdate.mockResolvedValue({
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
      });
      mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });
      mockSendSubscriptionConfirmationEmail.mockResolvedValue(undefined);

      await handleCheckoutCompleted({
        ...mockSession,
        metadata: { userId: 'user-123', billingPeriod: 'yearly' },
      } as unknown as Stripe.Checkout.Session);

      expect(mockSubscriptionUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            amountUsd: 350,
            planType: 'YEARLY',
          }),
        })
      );
      expect(mockSendSubscriptionConfirmationEmail).toHaveBeenCalledWith(
        'user@example.com',
        'Test User',
        'PRO',
        'yearly',
        350,
        undefined,
        { showTrial: false }
      );
    });

    describe('an account that already holds another PRO plan (no double payment)', () => {
      const DAY = 24 * 60 * 60 * 1000;
      const ahead = new Date(Date.now() + 20 * DAY);
      const behind = new Date(Date.now() - 2 * DAY);

      const completeCheckout = () => {
        mockUserUpdate.mockResolvedValue({
          id: 'user-123',
          email: 'user@example.com',
          name: 'Test User',
        });
        mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });
        mockSendSubscriptionConfirmationEmail.mockResolvedValue(undefined);
        return handleCheckoutCompleted(mockSession);
      };

      const expectUntouched = () => {
        expect(mockUserUpdate).not.toHaveBeenCalled();
        expect(mockSubscriptionUpsert).not.toHaveBeenCalled();
        expect(mockSendSubscriptionConfirmationEmail).not.toHaveBeenCalled();
      };

      it.each([
        [
          'a different live card subscription (two tabs paid)',
          {
            status: 'ACTIVE',
            stripeSubscriptionId: 'sub_other',
            expiresAt: ahead,
          },
          'CARD',
        ],
        [
          'a running redeemed reseller pass (its days would be erased)',
          {
            status: 'ACTIVE',
            billingProvider: 'RESELLER_CODE',
            expiresAt: ahead,
          },
          'PREPAID',
        ],
        [
          'a running bank-transfer plan (its days would be erased)',
          {
            status: 'ACTIVE',
            billingProvider: 'BANK_TRANSFER',
            expiresAt: ahead,
          },
          'PREPAID',
        ],
        [
          "a partner's complimentary plan",
          {
            status: 'ACTIVE',
            billingProvider: 'RESELLER_COMP',
            expiresAt: ahead,
          },
          'PARTNER_COMP',
        ],
      ])(
        'parks the payment and leaves the account as it was when it holds %s',
        async (_label, plan, held) => {
          mockSubscriptionFindUnique.mockResolvedValue(plan);

          await completeCheckout();

          expect(mockParkDuplicateCardPayment).toHaveBeenCalledWith({
            userId: 'user-123',
            sessionId: 'cs_test_123',
            subscriptionId: 'sub_test_123',
            customerId: 'cus_test_123',
            held,
          });
          expectUntouched();
        }
      );

      it('applies the checkout when the same subscription is delivered again (a replay)', async () => {
        mockSubscriptionFindUnique.mockResolvedValue({
          status: 'ACTIVE',
          stripeSubscriptionId: 'sub_test_123',
          expiresAt: ahead,
        });

        await completeCheckout();

        expect(mockParkDuplicateCardPayment).not.toHaveBeenCalled();
        expect(mockSubscriptionUpsert).toHaveBeenCalled();
      });

      it.each([
        [
          'a cancelled card subscription (a customer who returns)',
          {
            status: 'CANCELED',
            stripeSubscriptionId: 'sub_old',
            expiresAt: ahead,
          },
        ],
        [
          'a reseller pass that has ended',
          {
            status: 'ACTIVE',
            billingProvider: 'RESELLER_CODE',
            expiresAt: behind,
          },
        ],
        ['no subscription row at all', null],
      ])(
        'applies the checkout when the account holds %s',
        async (_label, plan) => {
          mockSubscriptionFindUnique.mockResolvedValue(plan);

          await completeCheckout();

          expect(mockParkDuplicateCardPayment).not.toHaveBeenCalled();
          expect(mockUserUpdate).toHaveBeenCalled();
          expect(mockSubscriptionUpsert).toHaveBeenCalled();
        }
      );
    });

    describe('a private monthly offer (metadata offerId)', () => {
      const offerSession = {
        ...mockSession,
        metadata: {
          userId: 'user-123',
          billingPeriod: 'monthly',
          offerId: 'offer-1',
        },
      } as unknown as Stripe.Checkout.Session;

      beforeEach(() => {
        mockUserUpdate.mockResolvedValue({
          id: 'user-123',
          email: 'user@example.com',
          name: 'Test User',
        });
        mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });
        mockSendSubscriptionConfirmationEmail.mockResolvedValue(undefined);
        mockPrivateOfferFindFirst.mockResolvedValue({
          id: 'offer-1',
          priceUsd: '20.00',
        });
      });

      it("records the offer's own price as a MONTHLY plan, not the public monthly price", async () => {
        await handleCheckoutCompleted(offerSession);

        expect(mockPrivateOfferFindFirst).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { id: 'offer-1', userId: 'user-123' },
          })
        );
        expect(mockSubscriptionUpsert).toHaveBeenCalledWith(
          expect.objectContaining({
            create: expect.objectContaining({
              amountUsd: 20,
              planType: 'MONTHLY',
            }),
          })
        );
        expect(mockSendSubscriptionConfirmationEmail).toHaveBeenCalledWith(
          'user@example.com',
          'Test User',
          'PRO',
          'monthly',
          20,
          undefined,
          { showTrial: false }
        );
      });

      it('marks the offer redeemed only now, for its owner, with the Stripe session', async () => {
        await handleCheckoutCompleted(offerSession);

        expect(mockPrivateOfferUpdateMany).toHaveBeenCalledWith({
          where: {
            id: 'offer-1',
            userId: 'user-123',
            status: { in: ['ACTIVE', 'EXPIRED'] },
          },
          data: expect.objectContaining({
            status: 'REDEEMED',
            stripeSessionId: 'cs_test_123',
            redeemedAt: expect.any(Date),
          }),
        });
      });

      it("ignores an offerId that is not this user's: an ordinary monthly purchase, nothing redeemed", async () => {
        mockPrivateOfferFindFirst.mockResolvedValue(null);

        await handleCheckoutCompleted(offerSession);

        expect(mockPrivateOfferUpdateMany).not.toHaveBeenCalled();
        expect(mockSubscriptionUpsert).toHaveBeenCalledWith(
          expect.objectContaining({
            create: expect.objectContaining({ amountUsd: 35 }),
          })
        );
      });

      it('never touches an offer for an ordinary checkout', async () => {
        await handleCheckoutCompleted({
          ...mockSession,
          metadata: { userId: 'user-123', billingPeriod: 'yearly' },
        } as unknown as Stripe.Checkout.Session);

        expect(mockPrivateOfferFindFirst).not.toHaveBeenCalled();
        expect(mockPrivateOfferUpdateMany).not.toHaveBeenCalled();
      });
    });

    it('records the SystemConfig four-month price and plan type for a four-month checkout (WP-A1)', async () => {
      mockUserUpdate.mockResolvedValue({
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
      });
      mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });
      mockSendSubscriptionConfirmationEmail.mockResolvedValue(undefined);

      const before = Date.now();
      await handleCheckoutCompleted({
        ...mockSession,
        metadata: { userId: 'user-123', billingPeriod: 'four_month' },
      } as unknown as Stripe.Checkout.Session);

      const { create } = mockSubscriptionUpsert.mock.calls[0][0] as {
        create: { amountUsd: number; planType: string; expiresAt: Date };
      };
      expect(create).toMatchObject({ amountUsd: 95, planType: 'FOUR_MONTH' });
      // About four calendar months out, not 30 days and not a year.
      const expected = addCalendarMonths(new Date(before), 4).getTime();
      expect(Math.abs(create.expiresAt.getTime() - expected)).toBeLessThan(
        60_000
      );
      expect(mockSendSubscriptionConfirmationEmail).toHaveBeenCalledWith(
        'user@example.com',
        'Test User',
        'PRO',
        'four_month',
        95,
        undefined,
        { showTrial: false }
      );
    });

    it('starts a re-subscribing user clean: the row of an earlier cancellation is not scheduled to end (S2)', async () => {
      mockUserUpdate.mockResolvedValue({
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
      });
      mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });
      mockSendSubscriptionConfirmationEmail.mockResolvedValue(undefined);

      await handleCheckoutCompleted(mockSession);

      // The update branch is what a returning user hits (Subscription.userId
      // is unique); the create branch gets the column defaults.
      const { update, create } = mockSubscriptionUpsert.mock.calls[0][0];
      expect(update).toMatchObject({
        cancelAtPeriodEnd: false,
        cancelRequestedAt: null,
        cancellationReason: null,
      });
      expect(create).not.toHaveProperty('cancelAtPeriodEnd');
    });

    it('...and with no switch to monthly waiting on the old subscription (S3)', async () => {
      mockUserUpdate.mockResolvedValue({
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
      });
      mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });
      mockSendSubscriptionConfirmationEmail.mockResolvedValue(undefined);

      await handleCheckoutCompleted(mockSession);

      const { update, create } = mockSubscriptionUpsert.mock.calls[0][0];
      expect(update).toMatchObject({
        pendingPlanType: null,
        pendingPlanEffectiveAt: null,
        stripeScheduleId: null,
      });
      expect(create).not.toHaveProperty('pendingPlanType');
    });

    it('records a card TrialGrant when the session carries the trial marker (WP-B1)', async () => {
      mockUserUpdate.mockResolvedValue({
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
      });
      mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });
      mockSendSubscriptionConfirmationEmail.mockResolvedValue(undefined);

      const before = Date.now();
      await handleCheckoutCompleted({
        ...mockSession,
        metadata: { ...mockSession.metadata, trial: '1' },
      } as unknown as Stripe.Checkout.Session);

      expect(mockTrialGrantUpsert).toHaveBeenCalledTimes(1);
      const arg = mockTrialGrantUpsert.mock.calls[0][0] as {
        where: unknown;
        create: { startedAt: Date; endsAt: Date };
        update: unknown;
      };
      expect(arg.where).toEqual({ userId: 'user-123' });
      expect(arg.create).toMatchObject({ userId: 'user-123', path: 'card' });
      expect(arg.create.startedAt.getTime()).toBeGreaterThanOrEqual(before);
      expect(arg.create.endsAt.getTime() - arg.create.startedAt.getTime()).toBe(
        7 * 24 * 60 * 60 * 1000
      );
      // A replay must not move an existing grant.
      expect(arg.update).toEqual({});
    });

    it('asks the card check about the account, the subscription and the customer', async () => {
      mockUserUpdate.mockResolvedValue({
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
      });
      mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });

      await handleCheckoutCompleted({
        ...mockSession,
        metadata: { ...mockSession.metadata, trial: '1' },
      } as unknown as Stripe.Checkout.Session);

      expect(mockEnforceOneTrialPerCard).toHaveBeenCalledWith({
        userId: 'user-123',
        subscriptionId: 'sub_test_123',
        customerId: 'cus_test_123',
      });
    });

    it("keeps a repeated card's grant as a duplicate that began and ended together", async () => {
      mockUserUpdate.mockResolvedValue({
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
      });
      mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });
      mockEnforceOneTrialPerCard.mockResolvedValue({
        trialStands: false,
        decision: { outcome: 'REUSED', previousUserId: 'user-9' },
      });

      await handleCheckoutCompleted({
        ...mockSession,
        metadata: { ...mockSession.metadata, trial: '1' },
      } as unknown as Stripe.Checkout.Session);

      const arg = mockTrialGrantUpsert.mock.calls[0][0] as {
        create: { startedAt: Date; endsAt: Date; excluded?: string };
      };
      expect(arg.create.excluded).toBe('duplicate');
      expect(arg.create.endsAt.getTime()).toBe(arg.create.startedAt.getTime());
    });

    describe('the trial line of the confirmation e-mail (D-5)', () => {
      const send = async (marker: Record<string, string>) => {
        mockUserUpdate.mockResolvedValue({
          id: 'user-123',
          email: 'user@example.com',
          name: 'Test User',
        });
        mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });
        await handleCheckoutCompleted({
          ...mockSession,
          metadata: { ...mockSession.metadata, ...marker },
        } as unknown as Stripe.Checkout.Session);
        expect(mockSendSubscriptionConfirmationEmail).toHaveBeenCalledTimes(1);
        return mockSendSubscriptionConfirmationEmail.mock.calls[0];
      };
      const plain = ['user@example.com', 'Test User', 'PRO', 'monthly', 35];

      it('is printed when the checkout attached a new trial', async () => {
        await expect(send({ trial: '1' })).resolves.toEqual([
          ...plain,
          undefined,
          { showTrial: true },
        ]);
      });

      it('is left out when the checkout attached none', async () => {
        await expect(send({})).resolves.toEqual([
          ...plain,
          undefined,
          { showTrial: false },
        ]);
      });

      it('is left out when the card had a trial already and was charged at once', async () => {
        mockEnforceOneTrialPerCard.mockResolvedValue({
          trialStands: false,
          decision: { outcome: 'REUSED', previousUserId: 'user-9' },
        });
        await expect(send({ trial: '1' })).resolves.toEqual([
          ...plain,
          undefined,
          { showTrial: false },
        ]);
      });

      it('asks Stripe about the subscription of this checkout', async () => {
        await send({ trial: '1' });
        expect(mockSubscriptionsRetrieve).toHaveBeenCalledWith('sub_test_123');
      });

      it('stays off on a retry of a repeated card whose trial the first try ended', async () => {
        const session = {
          ...mockSession,
          metadata: { ...mockSession.metadata, trial: '1' },
        } as unknown as Stripe.Checkout.Session;
        mockUserUpdate.mockResolvedValue({
          id: 'user-123',
          email: 'user@example.com',
          name: 'Test User',
        });
        mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });
        // First try: the guard ends the trial, then the grant cannot be written.
        mockEnforceOneTrialPerCard.mockResolvedValueOnce({
          trialStands: false,
          decision: { outcome: 'REUSED', previousUserId: 'user-9' },
        });
        mockTrialGrantUpsert.mockRejectedValueOnce(new Error('database away'));
        // The retry: ending an ended trial fails, so the guard says it stands.
        mockEnforceOneTrialPerCard.mockResolvedValueOnce({
          trialStands: true,
          decision: { outcome: 'REUSED', previousUserId: 'user-9' },
        });
        mockSubscriptionsRetrieve.mockResolvedValue({ status: 'active' });

        await expect(handleCheckoutCompleted(session)).rejects.toThrow(
          'database away'
        );
        expect(mockSendSubscriptionConfirmationEmail).not.toHaveBeenCalled();
        await handleCheckoutCompleted(session);

        expect(mockSendSubscriptionConfirmationEmail.mock.calls).toEqual([
          [...plain, undefined, { showTrial: false }],
        ]);
      });

      it('keeps the card check answer when Stripe cannot be asked', async () => {
        mockSubscriptionsRetrieve.mockRejectedValue(
          new Error('Stripe is away')
        );
        await expect(send({ trial: '1' })).resolves.toEqual([
          ...plain,
          undefined,
          { showTrial: true },
        ]);
      });

      it('stays when a repeated card could not be charged early: the trial still runs', async () => {
        mockEnforceOneTrialPerCard.mockResolvedValue({
          trialStands: true,
          decision: { outcome: 'REUSED', previousUserId: 'user-9' },
        });
        await expect(send({ trial: '1' })).resolves.toEqual([
          ...plain,
          undefined,
          { showTrial: true },
        ]);
      });
    });

    it('does not run the card check for a session without the trial marker', async () => {
      mockUserUpdate.mockResolvedValue({
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
      });
      mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });

      await handleCheckoutCompleted(mockSession);

      expect(mockEnforceOneTrialPerCard).not.toHaveBeenCalled();
    });

    it('records no TrialGrant for a session without the marker', async () => {
      mockUserUpdate.mockResolvedValue({
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
      });
      mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });
      mockSendSubscriptionConfirmationEmail.mockResolvedValue(undefined);

      await handleCheckoutCompleted(mockSession);

      expect(mockTrialGrantUpsert).not.toHaveBeenCalled();
    });

    it('a card checkout closes the unpaid transfer order, so it is not paid twice', async () => {
      mockUserUpdate.mockResolvedValue({
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
      });
      mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });
      mockSendSubscriptionConfirmationEmail.mockResolvedValue(undefined);

      await handleCheckoutCompleted(mockSession);

      // Only an order still waiting for its slip. One in review means money may
      // have moved: the admin decides, and approval refuses a live card plan.
      expect(mockTransferOrderUpdateMany).toHaveBeenCalledWith({
        where: { userId: 'user-123', status: 'AWAITING_SLIP' },
        data: { status: 'EXPIRED' },
      });
      // Unpaid remittance orders end the same way, with their float released.
      expect(mockReleaseUnpaidOrders).toHaveBeenCalledWith(
        'user-123',
        'CARD_CHECKOUT'
      );
    });

    it('a card checkout clears every prepaid marker the row held (WP-P1)', async () => {
      mockUserUpdate.mockResolvedValue({
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
      });
      mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });
      mockSendSubscriptionConfirmationEmail.mockResolvedValue(undefined);

      await handleCheckoutCompleted(mockSession);

      // A customer who moves from a bank-transfer or dLocal plan to a card plan
      // reuses the row (Subscription.userId is unique). Left in place, the
      // marker would make the daily prepaid cron downgrade a paying subscriber.
      const { update, create } = mockSubscriptionUpsert.mock.calls[0][0];
      expect(update).toMatchObject({
        billingProvider: null,
        prepaidReference: null,
        dLocalPaymentId: null,
        dLocalPaymentMethod: null,
        dLocalCountry: null,
        dLocalCurrency: null,
      });
      expect(create).not.toHaveProperty('billingProvider');
    });

    it('should upgrade user to PRO and create subscription', async () => {
      const mockUser = {
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
      };
      mockUserUpdate.mockResolvedValue(mockUser);
      mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });
      mockSendSubscriptionConfirmationEmail.mockResolvedValue(undefined);

      await handleCheckoutCompleted(mockSession);

      // Verify user was upgraded to PRO
      expect(mockUserUpdate).toHaveBeenCalledWith({
        where: { id: 'user-123' },
        data: expect.objectContaining({
          tier: 'PRO',
          hasUsedFreeTrial: true,
          trialStatus: 'CONVERTED',
        }),
      });

      // Verify subscription was created
      expect(mockSubscriptionUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-123' },
          create: expect.objectContaining({
            userId: 'user-123',
            stripeCustomerId: 'cus_test_123',
            stripeSubscriptionId: 'sub_test_123',
            status: 'ACTIVE',
            amountUsd: 35,
          }),
        })
      );

      // Verify subscription confirmation email was sent
      expect(mockSendSubscriptionConfirmationEmail).toHaveBeenCalledWith(
        'user@example.com',
        'Test User',
        'PRO',
        'monthly',
        35,
        undefined,
        { showTrial: false }
      );
    });

    it('should return early if no userId in metadata', async () => {
      const sessionNoUser = {
        ...mockSession,
        metadata: {},
      } as unknown as Stripe.Checkout.Session;

      await handleCheckoutCompleted(sessionNoUser);

      expect(mockUserUpdate).not.toHaveBeenCalled();
      expect(mockSubscriptionUpsert).not.toHaveBeenCalled();
    });

    it('should return early if no customer ID', async () => {
      const sessionNoCustomer = {
        ...mockSession,
        customer: null,
      } as unknown as Stripe.Checkout.Session;

      await handleCheckoutCompleted(sessionNoCustomer);

      expect(mockUserUpdate).not.toHaveBeenCalled();
      expect(mockSubscriptionUpsert).not.toHaveBeenCalled();
    });

    it('should return early if no subscription ID', async () => {
      const sessionNoSub = {
        ...mockSession,
        subscription: null,
      } as unknown as Stripe.Checkout.Session;

      await handleCheckoutCompleted(sessionNoSub);

      expect(mockUserUpdate).not.toHaveBeenCalled();
      expect(mockSubscriptionUpsert).not.toHaveBeenCalled();
    });

    it('should use fallback name if user has no name', async () => {
      const mockUser = {
        id: 'user-123',
        email: 'user@example.com',
        name: null,
      };
      mockUserUpdate.mockResolvedValue(mockUser);
      mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });
      mockSendSubscriptionConfirmationEmail.mockResolvedValue(undefined);

      await handleCheckoutCompleted(mockSession);

      expect(mockSendSubscriptionConfirmationEmail).toHaveBeenCalledWith(
        'user@example.com',
        'User',
        'PRO',
        'monthly',
        35,
        undefined,
        { showTrial: false }
      );
    });

    it('should skip email if user has no email', async () => {
      const mockUser = {
        id: 'user-123',
        email: null,
        name: 'Test User',
      };
      mockUserUpdate.mockResolvedValue(mockUser);
      mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });

      await handleCheckoutCompleted(mockSession);

      expect(mockSendSubscriptionConfirmationEmail).not.toHaveBeenCalled();
    });

    it('should propagate database errors', async () => {
      mockUserUpdate.mockRejectedValue(new Error('Database error'));

      await expect(handleCheckoutCompleted(mockSession)).rejects.toThrow(
        'Database error'
      );
    });

    describe('affiliate code reservation (commission-timing fix)', () => {
      const sessionWithCode = {
        ...mockSession,
        metadata: { userId: 'user-123', affiliateCode: 'AFF10' },
      } as unknown as Stripe.Checkout.Session;

      beforeEach(() => {
        mockUserUpdate.mockResolvedValue({
          id: 'user-123',
          email: 'user@example.com',
          name: 'Test User',
        });
        mockSubscriptionUpsert.mockResolvedValue({ id: 'sub-db-123' });
      });

      it('reserves an active code (marks USED) but does NOT create a commission yet', async () => {
        mockAffiliateCodeFindUnique.mockResolvedValue({
          id: 'code-1',
          code: 'AFF10',
          status: 'ACTIVE',
          affiliateProfile: { status: 'ACTIVE' },
        });
        mockAffiliateCodeUpdateMany.mockResolvedValue({ count: 1 });

        await handleCheckoutCompleted(sessionWithCode);

        // A CONDITIONAL claim (only while still ACTIVE), not a plain update by id.
        expect(mockAffiliateCodeUpdate).not.toHaveBeenCalled();
        expect(mockAffiliateCodeUpdateMany).toHaveBeenCalledWith({
          where: { id: 'code-1', status: 'ACTIVE' },
          data: {
            status: 'USED',
            usedAt: expect.any(Date),
            usedBy: 'user-123',
            subscriptionId: 'sub_test_123',
          },
        });
        expect(mockSubscriptionUpsert).toHaveBeenCalledWith(
          expect.objectContaining({
            update: expect.objectContaining({ affiliateCodeId: 'code-1' }),
            create: expect.objectContaining({ affiliateCodeId: 'code-1' }),
          })
        );
        // The whole point of the fix: no money has been collected yet
        // (7-day trial), so no commission is paid at this stage.
        expect(mockCommissionCreate).not.toHaveBeenCalled();
        expect(mockAffiliateProfileUpdate).not.toHaveBeenCalled();
      });

      it('does not reserve a code whose affiliate is not ACTIVE', async () => {
        mockAffiliateCodeFindUnique.mockResolvedValue({
          id: 'code-1',
          code: 'AFF10',
          status: 'ACTIVE',
          affiliateProfile: { status: 'SUSPENDED' },
        });
        mockAffiliateCodeUpdateMany.mockResolvedValue({ count: 1 });

        await handleCheckoutCompleted(sessionWithCode);

        expect(mockAffiliateCodeUpdateMany).not.toHaveBeenCalled();
        expect(mockSubscriptionUpsert).toHaveBeenCalledWith(
          expect.objectContaining({
            create: expect.objectContaining({ affiliateCodeId: null }),
          })
        );
      });

      it('does not reserve an unknown code, and clears affiliateCodeId to null', async () => {
        mockAffiliateCodeFindUnique.mockResolvedValue(null);

        await handleCheckoutCompleted(sessionWithCode);

        expect(mockAffiliateCodeUpdateMany).not.toHaveBeenCalled();
        expect(mockSubscriptionUpsert).toHaveBeenCalledWith(
          expect.objectContaining({
            update: expect.objectContaining({ affiliateCodeId: null }),
            create: expect.objectContaining({ affiliateCodeId: null }),
          })
        );
      });

      it('does not reserve an already-used/inactive code', async () => {
        mockAffiliateCodeFindUnique.mockResolvedValue({
          id: 'code-1',
          code: 'AFF10',
          status: 'USED',
        });

        await handleCheckoutCompleted(sessionWithCode);

        expect(mockAffiliateCodeUpdateMany).not.toHaveBeenCalled();
        expect(mockSubscriptionUpsert).toHaveBeenCalledWith(
          expect.objectContaining({
            create: expect.objectContaining({ affiliateCodeId: null }),
          })
        );
      });

      it('does not attribute the code when a concurrent checkout claimed it between the read and the update (count 0)', async () => {
        // Both checkouts read the code as ACTIVE; the conditional update
        // matches nothing for the one that lost the race.
        mockAffiliateCodeFindUnique.mockResolvedValue({
          id: 'code-1',
          code: 'AFF10',
          status: 'ACTIVE',
          affiliateProfile: { status: 'ACTIVE' },
        });
        mockAffiliateCodeUpdateMany.mockResolvedValue({ count: 0 });

        await handleCheckoutCompleted(sessionWithCode);

        expect(mockAffiliateCodeUpdateMany).toHaveBeenCalledTimes(1);
        expect(mockAffiliateCodeUpdate).not.toHaveBeenCalled();
        expect(mockSubscriptionUpsert).toHaveBeenCalledWith(
          expect.objectContaining({
            update: expect.objectContaining({ affiliateCodeId: null }),
            create: expect.objectContaining({ affiliateCodeId: null }),
          })
        );
        expect(mockCommissionCreate).not.toHaveBeenCalled();
      });

      it('clears a stale affiliateCodeId when re-subscribing without a code this time', async () => {
        // No affiliateCode in metadata at all -- mockSession, not
        // sessionWithCode -- must still explicitly null out affiliateCodeId
        // so a prior abandoned attempt's attribution can't leak into this
        // signup and wrongly credit the old affiliate later.
        await handleCheckoutCompleted(mockSession);

        expect(mockAffiliateCodeFindUnique).not.toHaveBeenCalled();
        expect(mockSubscriptionUpsert).toHaveBeenCalledWith(
          expect.objectContaining({
            update: expect.objectContaining({ affiliateCodeId: null }),
            create: expect.objectContaining({ affiliateCodeId: null }),
          })
        );
      });

      it('does not fail checkout if reserving the code throws', async () => {
        mockAffiliateCodeFindUnique.mockRejectedValue(new Error('db blip'));

        await expect(
          handleCheckoutCompleted(sessionWithCode)
        ).resolves.toBeUndefined();
        expect(mockSubscriptionUpsert).toHaveBeenCalled();
      });
    });
  });

  describe('handleSubscriptionUpdated', () => {
    const mockSubscription = {
      id: 'sub_test_123',
      status: 'active',
      current_period_end: Math.floor(Date.now() / 1000) + 2592000, // 30 days
    } as unknown as Stripe.Subscription;

    const mockDbSubscription = {
      id: 'sub-db-123',
      userId: 'user-123',
      stripeSubscriptionId: 'sub_test_123',
      user: { id: 'user-123', email: 'user@example.com', name: 'Test User' },
    };

    it('should update subscription status to ACTIVE', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });

      await handleSubscriptionUpdated(mockSubscription);

      expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
        where: { id: 'sub-db-123' },
        data: expect.objectContaining({
          status: 'ACTIVE',
        }),
      });

      // Should not downgrade for active status
      expect(mockUserUpdate).not.toHaveBeenCalled();
    });

    it('should handle trialing status', async () => {
      const trialingSubscription = {
        ...mockSubscription,
        status: 'trialing',
      } as unknown as Stripe.Subscription;

      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });

      await handleSubscriptionUpdated(trialingSubscription);

      expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
        where: { id: 'sub-db-123' },
        data: expect.objectContaining({
          status: 'TRIALING',
        }),
      });

      // Should not downgrade for trialing status
      expect(mockUserUpdate).not.toHaveBeenCalled();
    });

    it('should downgrade user when subscription becomes inactive', async () => {
      const canceledSubscription = {
        ...mockSubscription,
        status: 'canceled',
      } as unknown as Stripe.Subscription;

      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockUserUpdate.mockResolvedValue({ id: 'user-123', tier: 'FREE' });

      await handleSubscriptionUpdated(canceledSubscription);

      expect(mockUserUpdate).toHaveBeenCalledWith({
        where: { id: 'user-123' },
        data: { tier: 'FREE' },
      });
    });

    it('keeps the user on PRO while the subscription is past_due (B1: Stripe retry window)', async () => {
      const pastDueSubscription = {
        ...mockSubscription,
        status: 'past_due',
      } as unknown as Stripe.Subscription;

      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockUserUpdate.mockResolvedValue({ id: 'user-123' });

      await handleSubscriptionUpdated(pastDueSubscription);

      expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
        where: { id: 'sub-db-123' },
        data: expect.objectContaining({
          status: 'PAST_DUE',
        }),
      });

      // The grace period: no tier write at all, so PRO stays.
      expect(mockUserUpdate).not.toHaveBeenCalled();
    });

    // The tier rule of the Manage Subscription plan §5, driven through the
    // real handler. The same table runs against money-service's handler in
    // money-service/src/stripe/stripe-webhook.service.spec.ts.
    it.each([
      ['active', 'ACTIVE', false],
      ['trialing', 'TRIALING', false],
      ['past_due', 'PAST_DUE', false],
      ['unpaid', 'UNPAID', true],
      ['canceled', 'CANCELED', true],
      ['incomplete', 'INACTIVE', true],
      ['incomplete_expired', 'INACTIVE', true],
      ['paused', 'INACTIVE', true],
    ])(
      'status %s is stored as %s and removes PRO: %s',
      async (stripeStatus, dbStatus, removesPro) => {
        mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
        mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
        mockUserUpdate.mockResolvedValue({ id: 'user-123' });

        await handleSubscriptionUpdated({
          ...mockSubscription,
          status: stripeStatus,
        } as unknown as Stripe.Subscription);

        expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
          where: { id: 'sub-db-123' },
          data: expect.objectContaining({ status: dbStatus }),
        });
        if (removesPro) {
          expect(mockUserUpdate).toHaveBeenCalledWith({
            where: { id: 'user-123' },
            data: { tier: 'FREE' },
          });
        } else {
          expect(mockUserUpdate).not.toHaveBeenCalled();
        }
      }
    );

    it('never grants PRO from a subscription.updated event (invoice.payment_succeeded does)', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });

      await handleSubscriptionUpdated(mockSubscription);

      expect(mockUserUpdate).not.toHaveBeenCalledWith(
        expect.objectContaining({ data: { tier: 'PRO' } })
      );
    });

    it('should return early if subscription not found', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(null);

      await handleSubscriptionUpdated(mockSubscription);

      expect(mockSubscriptionUpdate).not.toHaveBeenCalled();
    });

    it('should propagate database errors', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockRejectedValue(new Error('Database error'));

      await expect(handleSubscriptionUpdated(mockSubscription)).rejects.toThrow(
        'Database error'
      );
    });

    // Manage Subscription S2, defect B9: cancel_at_period_end follows Stripe.
    describe('cancel_at_period_end (B9)', () => {
      it('stores the scheduled cancellation and keeps the request details the cancel route wrote', async () => {
        mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
        mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });

        await handleSubscriptionUpdated({
          ...mockSubscription,
          cancel_at_period_end: true,
        } as unknown as Stripe.Subscription);

        const { data } = mockSubscriptionUpdate.mock.calls[0][0];
        expect(data.cancelAtPeriodEnd).toBe(true);
        // "When" and "why" are set by the cancel route; the webhook leaves them.
        expect(data).not.toHaveProperty('cancelRequestedAt');
        expect(data).not.toHaveProperty('cancellationReason');
        // A scheduled cancellation is still PRO until Stripe ends it.
        expect(mockUserUpdate).not.toHaveBeenCalled();
      });

      it('clears the flag and the details of the earlier request when Stripe says it is off', async () => {
        mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
        mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });

        await handleSubscriptionUpdated({
          ...mockSubscription,
          cancel_at_period_end: false,
        } as unknown as Stripe.Subscription);

        expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
          where: { id: 'sub-db-123' },
          data: expect.objectContaining({
            cancelAtPeriodEnd: false,
            cancelRequestedAt: null,
            cancellationReason: null,
          }),
        });
      });

      it('reads a missing field as off, never as scheduled', async () => {
        mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
        mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });

        await handleSubscriptionUpdated(mockSubscription);

        expect(mockSubscriptionUpdate.mock.calls[0][0].data).toMatchObject({
          cancelAtPeriodEnd: false,
        });
      });

      it('still downgrades a subscription that Stripe has ended, scheduled or not', async () => {
        mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
        mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
        mockUserUpdate.mockResolvedValue({ id: 'user-123' });

        await handleSubscriptionUpdated({
          ...mockSubscription,
          status: 'canceled',
          cancel_at_period_end: true,
        } as unknown as Stripe.Subscription);

        expect(mockUserUpdate).toHaveBeenCalledWith({
          where: { id: 'user-123' },
          data: { tier: 'FREE' },
        });
      });
    });
  });

  describe('handleSubscriptionDeleted', () => {
    const mockSubscription = {
      id: 'sub_test_123',
      status: 'canceled',
    } as unknown as Stripe.Subscription;

    const mockDbSubscription = {
      id: 'sub-db-123',
      userId: 'user-123',
      stripeSubscriptionId: 'sub_test_123',
    };

    // Subscription no longer carries a `user` relation (Session 2-3 FK
    // audit) — the handler looks it up separately via prisma.user.findUnique.
    beforeEach(() => {
      mockUserFindUnique.mockResolvedValue({
        email: 'user@example.com',
        name: 'Test User',
      });
    });

    it('should downgrade user to FREE and send cancellation email', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockUserUpdate.mockResolvedValue({ id: 'user-123' });
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockSendSubscriptionCanceledEmail.mockResolvedValue(undefined);

      await handleSubscriptionDeleted(mockSubscription);

      // Verify user was downgraded
      expect(mockUserUpdate).toHaveBeenCalledWith({
        where: { id: 'user-123' },
        data: expect.objectContaining({
          tier: 'FREE',
          trialStatus: 'CANCELLED',
        }),
      });

      // Verify subscription was marked as cancelled, and the affiliate
      // attribution explicitly cleared (recurring-commission follow-up:
      // stops any further renewal from crediting commission).
      expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
        where: { id: 'sub-db-123' },
        data: { status: 'CANCELED', affiliateCodeId: null },
      });

      // Verify subscription canceled email was sent with access end date
      expect(mockSendSubscriptionCanceledEmail).toHaveBeenCalledWith(
        'user@example.com',
        'Test User',
        'PRO',
        expect.any(Date)
      );
    });

    it('should use fallback name if user has no name', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockUserFindUnique.mockResolvedValue({
        email: 'user@example.com',
        name: null,
      });
      mockUserUpdate.mockResolvedValue({ id: 'user-123' });
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockSendSubscriptionCanceledEmail.mockResolvedValue(undefined);

      await handleSubscriptionDeleted(mockSubscription);

      expect(mockSendSubscriptionCanceledEmail).toHaveBeenCalledWith(
        'user@example.com',
        'User',
        'PRO',
        expect.any(Date)
      );
    });

    it('should skip email if user has no email', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockUserFindUnique.mockResolvedValue({ email: null, name: 'Test User' });
      mockUserUpdate.mockResolvedValue({ id: 'user-123' });
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });

      await handleSubscriptionDeleted(mockSubscription);

      expect(mockSendSubscriptionCanceledEmail).not.toHaveBeenCalled();
    });

    it('should return early if subscription not found', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(null);

      await handleSubscriptionDeleted(mockSubscription);

      expect(mockUserUpdate).not.toHaveBeenCalled();
      expect(mockSubscriptionUpdate).not.toHaveBeenCalled();
    });

    it('should propagate database errors', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockUserUpdate.mockRejectedValue(new Error('Database error'));

      await expect(handleSubscriptionDeleted(mockSubscription)).rejects.toThrow(
        'Database error'
      );
    });
  });

  // Manage Subscription S3, defect B9 (switch part): phase 2 of a scheduled
  // switch to monthly has started when the subscription bills monthly while the
  // row still holds the pending switch. Observed in test mode: the event carries
  // the item moving from the yearly to the monthly price, and the schedule stays
  // attached through phase 2.
  describe('handleSubscriptionUpdated: a scheduled switch to monthly takes effect (S3)', () => {
    const pendingRow = (over: Record<string, unknown> = {}) => ({
      id: 'sub-db-123',
      userId: 'user-123',
      stripeSubscriptionId: 'sub_test_123',
      pendingPlanType: 'MONTHLY',
      pendingPlanEffectiveAt: new Date('2027-10-31T00:00:00.000Z'),
      stripeScheduleId: 'sub_sched_1',
      ...over,
    });
    const billing = (
      interval: 'month' | 'year',
      over: Record<string, unknown> = {}
    ) =>
      ({
        id: 'sub_test_123',
        status: 'active',
        current_period_end: 1234567890,
        schedule: 'sub_sched_1',
        items: { data: [{ price: { recurring: { interval } } }] },
        ...over,
      }) as unknown as Stripe.Subscription;

    beforeEach(() => {
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
    });

    it('clears the three pending columns in the same write as the status, and releases the finished schedule', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(pendingRow());

      await handleSubscriptionUpdated(billing('month'));

      expect(mockSubscriptionUpdate).toHaveBeenCalledTimes(1);
      expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
        where: { id: 'sub-db-123' },
        data: expect.objectContaining({
          status: 'ACTIVE',
          pendingPlanType: null,
          pendingPlanEffectiveAt: null,
          stripeScheduleId: null,
        }),
      });
      expect(mockReleaseSchedule).toHaveBeenCalledWith('sub_sched_1');
    });

    it('leaves the pending switch alone while the subscription still bills yearly', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(pendingRow());

      await handleSubscriptionUpdated(billing('year'));

      const { data } = mockSubscriptionUpdate.mock.calls[0]![0] as {
        data: Record<string, unknown>;
      };
      expect(data).not.toHaveProperty('pendingPlanType');
      expect(data).not.toHaveProperty('stripeScheduleId');
      expect(mockReleaseSchedule).not.toHaveBeenCalled();
    });

    it('a four-month item is not a monthly one: it does not end a pending switch to monthly (WP-A1)', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(pendingRow());

      await handleSubscriptionUpdated(
        billing('month', {
          items: {
            data: [
              {
                price: { recurring: { interval: 'month', interval_count: 4 } },
              },
            ],
          },
        })
      );

      const { data } = mockSubscriptionUpdate.mock.calls[0]![0] as {
        data: Record<string, unknown>;
      };
      expect(data).not.toHaveProperty('pendingPlanType');
      expect(mockReleaseSchedule).not.toHaveBeenCalled();
    });

    it('does nothing about a switch when none is pending (an ordinary monthly event)', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(
        pendingRow({ pendingPlanType: null, stripeScheduleId: null })
      );

      await handleSubscriptionUpdated(billing('month'));

      const { data } = mockSubscriptionUpdate.mock.calls[0]![0] as {
        data: Record<string, unknown>;
      };
      expect(data).not.toHaveProperty('pendingPlanType');
      expect(mockReleaseSchedule).not.toHaveBeenCalled();
    });

    it('releases the schedule the row names when the event carries none, and reads an expanded schedule object', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(pendingRow());
      await handleSubscriptionUpdated(billing('month', { schedule: null }));
      expect(mockReleaseSchedule).toHaveBeenLastCalledWith('sub_sched_1');

      mockSubscriptionFindFirst.mockResolvedValue(pendingRow());
      await handleSubscriptionUpdated(
        billing('month', { schedule: { id: 'sub_sched_9' } })
      );
      expect(mockReleaseSchedule).toHaveBeenLastCalledWith('sub_sched_9');
    });

    it('a schedule that cannot be released does not fail the event: the row is already right', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(pendingRow());
      mockReleaseSchedule.mockRejectedValue(new Error('Stripe is down'));
      const errorSpy = jest.spyOn(console, 'error').mockImplementation();

      await expect(
        handleSubscriptionUpdated(billing('month'))
      ).resolves.toBeUndefined();

      expect(mockSubscriptionUpdate).toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalled();
      errorSpy.mockRestore();
    });

    it('never touches the tier: the user stays PRO through the switch', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(pendingRow());

      await handleSubscriptionUpdated(billing('month'));

      expect(mockUserUpdate).not.toHaveBeenCalled();
    });
  });

  describe('an invoice of a subscription the account does not hold (a parked duplicate)', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const ahead = new Date(Date.now() + 300 * DAY);
    const invoice = {
      id: 'in_parked',
      customer: 'cus_1',
      subscription: 'sub_parked',
      amount_paid: 9500,
      currency: 'usd',
      lines: { data: [] },
      status_transitions: {},
    } as unknown as Stripe.Invoice;

    /** No row holds the invoice's subscription id; `row` shares its customer. */
    const sharesCustomer = (row: Record<string, unknown>) => {
      mockSubscriptionFindFirst.mockImplementation((async (args: {
        where: { stripeCustomerId?: string };
      }) =>
        args.where.stripeCustomerId
          ? {
              id: 'row-1',
              userId: 'user-1',
              stripeCustomerId: 'cus_1',
              planType: 'YEARLY',
              affiliateCodeId: null,
              ...row,
            }
          : null) as never);
    };

    it.each([
      [
        'a running bank-transfer plan',
        {
          status: 'ACTIVE',
          billingProvider: 'BANK_TRANSFER',
          expiresAt: ahead,
        },
      ],
      [
        'a running dLocal plan',
        { status: 'ACTIVE', dLocalPaymentId: 'dl_1', expiresAt: ahead },
      ],
      [
        'another live card subscription',
        {
          status: 'ACTIVE',
          stripeSubscriptionId: 'sub_kept',
          expiresAt: ahead,
        },
      ],
    ])('leaves %s untouched, paid or failed', async (_label, row) => {
      sharesCustomer(row);

      await handleInvoiceSucceeded(invoice);
      await handleInvoiceFailed(invoice);

      expect(mockSubscriptionUpdate).not.toHaveBeenCalled();
      expect(mockUserUpdate).not.toHaveBeenCalled();
    });

    // D-2: a prepaid pass is never billed by Stripe.
    describe('a prepaid pass on the same Stripe customer (D-2)', () => {
      const noSubscription = {
        ...invoice,
        subscription: null,
      } as unknown as Stripe.Invoice;
      const ranOut = new Date(Date.now() - DAY);
      const pass = (billingProvider: string, row: Record<string, unknown>) => ({
        status: 'ACTIVE',
        billingProvider,
        stripeSubscriptionId: null,
        expiresAt: ahead,
        ...row,
      });

      it.each(['BANK_TRANSFER', 'REMITTANCE_AGENT'])(
        'leaves a running %s pass untouched when the invoice names no subscription',
        async (billingProvider) => {
          sharesCustomer(pass(billingProvider, {}));

          await handleInvoiceSucceeded(noSubscription);
          await handleInvoiceFailed(noSubscription);

          expect(mockSubscriptionUpdate).not.toHaveBeenCalled();
          expect(mockUserUpdate).not.toHaveBeenCalled();
          expect(mockSendPaymentReceiptEmail).not.toHaveBeenCalled();
          expect(mockSendPaymentFailedEmail).not.toHaveBeenCalled();
          expect(mockInvoiceUpsert).not.toHaveBeenCalled();
        }
      );

      it.each(['BANK_TRANSFER', 'REMITTANCE_AGENT'])(
        'leaves a %s pass that ran out, but is not downgraded yet, untouched',
        async (billingProvider) => {
          sharesCustomer(pass(billingProvider, { expiresAt: ranOut }));

          await handleInvoiceSucceeded(invoice);
          await handleInvoiceFailed(invoice);

          expect(mockSubscriptionUpdate).not.toHaveBeenCalled();
          expect(mockUserUpdate).not.toHaveBeenCalled();
          expect(mockSendPaymentReceiptEmail).not.toHaveBeenCalled();
          expect(mockSendPaymentFailedEmail).not.toHaveBeenCalled();
          expect(mockInvoiceUpsert).not.toHaveBeenCalled();
        }
      );

      it('leaves a running remittance pass untouched when the invoice names another subscription', async () => {
        sharesCustomer(pass('REMITTANCE_AGENT', {}));

        await handleInvoiceSucceeded(invoice);
        await handleInvoiceFailed(invoice);

        expect(mockSubscriptionUpdate).not.toHaveBeenCalled();
      });

      it('refuses an invoice with no subscription on a closed pass too', async () => {
        sharesCustomer(
          pass('REMITTANCE_AGENT', { status: 'CANCELED', expiresAt: ranOut })
        );

        await handleInvoiceSucceeded(noSubscription);

        expect(mockSubscriptionUpdate).not.toHaveBeenCalled();
      });

      it('still applies to a closed pass: a returning customer whose first invoice arrives first', async () => {
        mockUserUpdate.mockResolvedValue({});
        mockSubscriptionUpdate.mockResolvedValue({});
        sharesCustomer(
          pass('REMITTANCE_AGENT', { status: 'CANCELED', expiresAt: ranOut })
        );

        await handleInvoiceSucceeded(invoice);

        expect(mockSubscriptionUpdate).toHaveBeenCalledTimes(1);
      });

      it('does not refuse a card row over an invoice with no subscription', async () => {
        mockUserUpdate.mockResolvedValue({});
        mockSubscriptionUpdate.mockResolvedValue({});
        sharesCustomer({
          status: 'ACTIVE',
          stripeSubscriptionId: 'sub_kept',
          expiresAt: ahead,
        });

        await handleInvoiceSucceeded(noSubscription);

        expect(mockSubscriptionUpdate).toHaveBeenCalledTimes(1);
      });
    });

    it('still applies to a dead card row: a returning customer whose first invoice arrives first', async () => {
      // earlier tests leave rejecting mocks behind (clearAllMocks keeps them)
      mockUserUpdate.mockResolvedValue({});
      mockSubscriptionUpdate.mockResolvedValue({});
      sharesCustomer({
        status: 'CANCELED',
        stripeSubscriptionId: 'sub_old',
        expiresAt: ahead,
      });

      await handleInvoiceSucceeded(invoice);

      expect(mockSubscriptionUpdate).toHaveBeenCalledTimes(1);
    });
  });

  describe('handleInvoiceFailed', () => {
    const mockInvoice = {
      id: 'inv_test_123',
      customer: 'cus_test_123',
      last_finalization_error: {
        message: 'Card declined',
      },
    } as unknown as Stripe.Invoice;

    const mockDbSubscription = {
      id: 'sub-db-123',
      userId: 'user-123',
      stripeCustomerId: 'cus_test_123',
      stripeSubscriptionId: 'sub_test_123',
    };

    // Subscription no longer carries a `user` relation (Session 2-3 FK
    // audit) — the handler looks it up separately via prisma.user.findUnique.
    beforeEach(() => {
      mockUserFindUnique.mockResolvedValue({
        email: 'user@example.com',
        name: 'Test User',
      });
    });

    describe('a monthly plan that is no longer on sale', () => {
      const original = process.env['PRICING_V2_ENABLED'];

      afterEach(() => {
        if (original === undefined) delete process.env['PRICING_V2_ENABLED'];
        else process.env['PRICING_V2_ENABLED'] = original;
      });

      async function monthlyAtRisk(
        flag: string | undefined,
        row: Record<string, unknown>
      ): Promise<unknown> {
        if (flag === undefined) delete process.env['PRICING_V2_ENABLED'];
        else process.env['PRICING_V2_ENABLED'] = flag;
        mockSubscriptionFindFirst.mockResolvedValue({
          ...mockDbSubscription,
          ...row,
        });
        mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
        mockSendPaymentFailedEmail.mockResolvedValue(undefined);

        await handleInvoiceFailed(mockInvoice);

        return mockSendPaymentFailedEmail.mock.calls[0]?.[6];
      }

      it('warns a monthly Stripe subscriber', async () => {
        expect(await monthlyAtRisk('true', { planType: 'MONTHLY' })).toBe(true);
      });

      it('does not warn while monthly is still sold', async () => {
        expect(await monthlyAtRisk(undefined, { planType: 'MONTHLY' })).toBe(
          false
        );
      });

      it.each(['YEARLY', 'FOUR_MONTH'])(
        'does not warn a %s subscriber',
        async (planType) => {
          expect(await monthlyAtRisk('true', { planType })).toBe(false);
        }
      );

      it('does not warn when the row has no Stripe subscription', async () => {
        expect(
          await monthlyAtRisk('true', {
            planType: 'MONTHLY',
            stripeSubscriptionId: null,
          })
        ).toBe(false);
      });
    });

    it('quotes an annual subscriber the annual price and period', async () => {
      mockSubscriptionFindFirst.mockResolvedValue({
        ...mockDbSubscription,
        planType: 'YEARLY',
      });
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockSendPaymentFailedEmail.mockResolvedValue(undefined);

      await handleInvoiceFailed(mockInvoice);

      expect(mockSendPaymentFailedEmail).toHaveBeenCalledWith(
        'user@example.com',
        'Test User',
        'Card declined',
        350,
        'yearly',
        undefined,
        false
      );
    });

    it('quotes a four-month subscriber the four-month price and period (WP-A1)', async () => {
      mockSubscriptionFindFirst.mockResolvedValue({
        ...mockDbSubscription,
        planType: 'FOUR_MONTH',
      });
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockSendPaymentFailedEmail.mockResolvedValue(undefined);

      await handleInvoiceFailed(mockInvoice);

      expect(mockSendPaymentFailedEmail).toHaveBeenCalledWith(
        'user@example.com',
        'Test User',
        'Card declined',
        95,
        'four_month',
        undefined,
        false
      );
    });

    it('should update status to PAST_DUE and send failure email', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockSendPaymentFailedEmail.mockResolvedValue(undefined);

      await handleInvoiceFailed(mockInvoice);

      // Verify subscription was marked as past due
      expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
        where: { id: 'sub-db-123' },
        data: { status: 'PAST_DUE' },
      });

      // Verify failure email was sent
      expect(mockSendPaymentFailedEmail).toHaveBeenCalledWith(
        'user@example.com',
        'Test User',
        'Card declined',
        35,
        'monthly',
        undefined,
        false
      );
    });

    it('should use default failure message if none provided', async () => {
      const invoiceNoError = {
        ...mockInvoice,
        last_finalization_error: null,
      } as unknown as Stripe.Invoice;

      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockSendPaymentFailedEmail.mockResolvedValue(undefined);

      await handleInvoiceFailed(invoiceNoError);

      expect(mockSendPaymentFailedEmail).toHaveBeenCalledWith(
        'user@example.com',
        'Test User',
        'Payment method declined',
        35,
        'monthly',
        undefined,
        false
      );
    });

    it('should use fallback name if user has no name', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockUserFindUnique.mockResolvedValue({
        email: 'user@example.com',
        name: null,
      });
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockSendPaymentFailedEmail.mockResolvedValue(undefined);

      await handleInvoiceFailed(mockInvoice);

      expect(mockSendPaymentFailedEmail).toHaveBeenCalledWith(
        'user@example.com',
        'User',
        'Card declined',
        35,
        'monthly',
        undefined,
        false
      );
    });

    it('should skip email if user has no email', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockUserFindUnique.mockResolvedValue({ email: null, name: 'Test User' });
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });

      await handleInvoiceFailed(mockInvoice);

      expect(mockSendPaymentFailedEmail).not.toHaveBeenCalled();
    });

    it('should return early if no customer ID', async () => {
      const invoiceNoCustomer = {
        ...mockInvoice,
        customer: null,
      } as unknown as Stripe.Invoice;

      await handleInvoiceFailed(invoiceNoCustomer);

      expect(mockSubscriptionFindFirst).not.toHaveBeenCalled();
    });

    it('should return early if subscription not found', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(null);

      await handleInvoiceFailed(mockInvoice);

      expect(mockSubscriptionUpdate).not.toHaveBeenCalled();
      expect(mockSendPaymentFailedEmail).not.toHaveBeenCalled();
    });

    describe.each(['RESELLER_CODE', 'RESELLER_COMP'])(
      'a %s row with a leftover stripeCustomerId (H-12)',
      (billingProvider) => {
        const resellerRow = {
          id: 'sub-db-123',
          userId: 'user-123',
          stripeCustomerId: 'cus_test_123',
          stripeSubscriptionId: null,
          billingProvider,
          planType: 'MONTHLY',
          amountUsd: 0,
        };

        it('never receives a payment-failed e-mail and is never moved to PAST_DUE', async () => {
          mockSubscriptionFindFirst.mockResolvedValue(resellerRow);

          await handleInvoiceFailed(mockInvoice);

          expect(mockSendPaymentFailedEmail).not.toHaveBeenCalled();
          expect(mockSubscriptionUpdate).not.toHaveBeenCalled();
        });

        it('is still skipped when the invoice names a Stripe subscription that no row holds', async () => {
          mockSubscriptionFindFirst
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(resellerRow);

          await handleInvoiceFailed({
            ...mockInvoice,
            subscription: 'sub_gone',
          } as unknown as Stripe.Invoice);

          expect(mockSubscriptionFindFirst).toHaveBeenNthCalledWith(1, {
            where: { stripeSubscriptionId: 'sub_gone' },
          });
          expect(mockSendPaymentFailedEmail).not.toHaveBeenCalled();
          expect(mockSubscriptionUpdate).not.toHaveBeenCalled();
        });
      }
    );

    it('resolves by the invoice subscription id first, so a stale customer id on another row is not picked', async () => {
      mockSubscriptionFindFirst.mockResolvedValueOnce(mockDbSubscription);
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockSendPaymentFailedEmail.mockResolvedValue(undefined);

      await handleInvoiceFailed({
        ...mockInvoice,
        subscription: 'sub_test_123',
      } as unknown as Stripe.Invoice);

      expect(mockSubscriptionFindFirst).toHaveBeenCalledTimes(1);
      expect(mockSubscriptionFindFirst).toHaveBeenCalledWith({
        where: { stripeSubscriptionId: 'sub_test_123' },
      });
      expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
        where: { id: 'sub-db-123' },
        data: { status: 'PAST_DUE' },
      });
    });

    it('should propagate database errors', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockRejectedValue(new Error('Database error'));

      await expect(handleInvoiceFailed(mockInvoice)).rejects.toThrow(
        'Database error'
      );
    });
  });

  describe('handleInvoiceSucceeded', () => {
    const mockInvoice = {
      id: 'inv_test_123',
      customer: 'cus_test_123',
      amount_paid: 2900, // $29.00 in cents
      invoice_pdf: 'https://stripe.com/invoice.pdf',
      hosted_invoice_url: 'https://invoice.stripe.com/i/inv_test_123',
      total: 2900,
      tax: 0,
      currency: 'usd',
      customer_address: { country: 'US' },
      customer_tax_ids: [],
      lines: { data: [{ tax_rates: [] }] },
      status_transitions: { paid_at: 1735689600 },
    } as unknown as Stripe.Invoice;

    const mockDbSubscription = {
      id: 'sub-db-123',
      userId: 'user-123',
      stripeCustomerId: 'cus_test_123',
      stripeSubscriptionId: 'sub_test_123',
    };

    // Subscription no longer carries a `user` relation (Session 2-3 FK
    // audit) — the handler looks it up separately via prisma.user.findUnique.
    beforeEach(() => {
      mockUserFindUnique.mockResolvedValue({
        email: 'user@example.com',
        name: 'Test User',
      });
      mockInvoiceUpsert.mockResolvedValue({ id: 'invoice-db-123' });
    });

    describe.each(['RESELLER_CODE', 'RESELLER_COMP'])(
      'a %s row with a leftover stripeCustomerId (H-12)',
      (billingProvider) => {
        it('is never overwritten by a paid Stripe invoice and gets no receipt', async () => {
          mockSubscriptionFindFirst.mockResolvedValue({
            id: 'sub-db-123',
            userId: 'user-123',
            stripeCustomerId: 'cus_test_123',
            stripeSubscriptionId: null,
            billingProvider,
            planType: 'MONTHLY',
            amountUsd: 0,
          });

          await handleInvoiceSucceeded(mockInvoice);

          expect(mockSubscriptionUpdate).not.toHaveBeenCalled();
          expect(mockUserUpdate).not.toHaveBeenCalled();
          expect(mockInvoiceUpsert).not.toHaveBeenCalled();
          expect(mockSendPaymentReceiptEmail).not.toHaveBeenCalled();
        });
      }
    );

    it('takes the interval and list price from the invoice line, not the amount paid', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockUserUpdate.mockResolvedValue({ id: 'user-123' });
      mockSendPaymentReceiptEmail.mockResolvedValue(undefined);

      // A $300/month price once meant "yearly" (paid >= $280)
      await handleInvoiceSucceeded({
        ...mockInvoice,
        amount_paid: 30000,
        total: 30000,
        lines: {
          data: [
            {
              tax_rates: [],
              price: {
                currency: 'usd',
                unit_amount: 30000,
                recurring: { interval: 'month' },
              },
            },
          ],
        },
      } as unknown as Stripe.Invoice);

      expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
        where: { id: 'sub-db-123' },
        data: expect.objectContaining({ planType: 'MONTHLY', amountUsd: 300 }),
      });
    });

    describe('four-month plan (WP-A1)', () => {
      const fourMonthInvoice = {
        ...mockInvoice,
        amount_paid: 9500,
        total: 9500,
        lines: {
          data: [
            {
              tax_rates: [],
              price: {
                currency: 'usd',
                unit_amount: 9500,
                recurring: { interval: 'month', interval_count: 4 },
              },
            },
          ],
        },
      } as unknown as Stripe.Invoice;

      it('renews as FOUR_MONTH at the invoice list price, expiring four calendar months out', async () => {
        mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
        mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
        mockUserUpdate.mockResolvedValue({ id: 'user-123' });
        mockSendPaymentReceiptEmail.mockResolvedValue(undefined);

        const before = Date.now();
        await handleInvoiceSucceeded(fourMonthInvoice);

        const { data } = mockSubscriptionUpdate.mock.calls[0]![0] as {
          data: {
            planType: string;
            amountUsd: number;
            expiresAt: Date;
            stripeCurrentPeriodEnd: Date;
          };
        };
        expect(data).toMatchObject({ planType: 'FOUR_MONTH', amountUsd: 95 });
        const expected = addCalendarMonths(new Date(before), 4).getTime();
        expect(Math.abs(data.expiresAt.getTime() - expected)).toBeLessThan(
          60_000
        );
        expect(data.stripeCurrentPeriodEnd).toEqual(data.expiresAt);
      });

      it('keeps the stored plan type, and its period, when the invoice line is not a PRO cadence', async () => {
        mockSubscriptionFindFirst.mockResolvedValue({
          ...mockDbSubscription,
          planType: 'FOUR_MONTH',
        });
        mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
        mockUserUpdate.mockResolvedValue({ id: 'user-123' });
        mockSendPaymentReceiptEmail.mockResolvedValue(undefined);

        await handleInvoiceSucceeded(mockInvoice); // no recurring price line

        const { data } = mockSubscriptionUpdate.mock.calls[0]![0] as {
          data: { planType: string; expiresAt: Date };
        };
        expect(data.planType).toBe('FOUR_MONTH');
        const expected = addCalendarMonths(new Date(), 4).getTime();
        expect(Math.abs(data.expiresAt.getTime() - expected)).toBeLessThan(
          60_000
        );
      });
    });

    it('leaves the stored price alone when the invoice line has no price', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockUserUpdate.mockResolvedValue({ id: 'user-123' });
      mockSendPaymentReceiptEmail.mockResolvedValue(undefined);

      await handleInvoiceSucceeded(mockInvoice);

      const data = (
        mockSubscriptionUpdate.mock.calls[0]?.[0] as { data: object }
      ).data;
      expect(data).not.toHaveProperty('amountUsd');
      expect(data).toMatchObject({ planType: 'MONTHLY' });
    });

    it('should update subscription and send receipt email', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockUserUpdate.mockResolvedValue({ id: 'user-123' });
      mockSendPaymentReceiptEmail.mockResolvedValue(undefined);

      await handleInvoiceSucceeded(mockInvoice);

      // Verify subscription was updated
      expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
        where: { id: 'sub-db-123' },
        data: expect.objectContaining({
          status: 'ACTIVE',
          renewalReminderSent: false,
        }),
      });

      // Verify user tier was ensured PRO
      expect(mockUserUpdate).toHaveBeenCalledWith({
        where: { id: 'user-123' },
        data: { tier: 'PRO' },
      });

      // Verify receipt email was sent
      expect(mockSendPaymentReceiptEmail).toHaveBeenCalledWith(
        'user@example.com',
        'Test User',
        29, // Amount in dollars
        expect.any(Date),
        'https://stripe.com/invoice.pdf'
      );
    });

    it('should upsert the invoice tax breakdown keyed on stripeInvoiceId (davintrade-vat-stack)', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockUserUpdate.mockResolvedValue({ id: 'user-123' });
      mockSendPaymentReceiptEmail.mockResolvedValue(undefined);

      await handleInvoiceSucceeded(mockInvoice);

      expect(mockInvoiceUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { stripeInvoiceId: 'inv_test_123' },
          create: expect.objectContaining({
            userId: 'user-123',
            subscriptionId: 'sub-db-123',
            stripeInvoiceId: 'inv_test_123',
            stripeCustomerId: 'cus_test_123',
            amountTotal: 29,
            taxAmount: 0,
            taxRate: 0,
            currency: 'USD',
            taxCountry: 'US',
            customerTaxId: null,
            reverseCharge: false,
            invoicePdf: 'https://stripe.com/invoice.pdf',
            hostedInvoiceUrl: 'https://invoice.stripe.com/i/inv_test_123',
          }),
        })
      );
    });

    it('should mark reverseCharge when a validated EU VAT ID applied 0% tax', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockUserUpdate.mockResolvedValue({ id: 'user-123' });

      const b2bInvoice = {
        ...mockInvoice,
        customer_address: { country: 'DE' },
        customer_tax_ids: [{ type: 'eu_vat', value: 'DE123456789' }],
      } as unknown as Stripe.Invoice;

      await handleInvoiceSucceeded(b2bInvoice);

      expect(mockInvoiceUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            taxCountry: 'DE',
            customerTaxId: 'DE123456789',
            taxRate: 0,
            reverseCharge: true,
          }),
        })
      );
    });

    it('should compute the effective tax rate and country for an EU B2C invoice', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockUserUpdate.mockResolvedValue({ id: 'user-123' });

      const euB2cInvoice = {
        ...mockInvoice,
        tax: 551, // 19% German VAT on $29.00 (~$5.51)
        customer_address: { country: 'DE' },
        lines: { data: [{ tax_rates: [{ percentage: 19 }] }] },
      } as unknown as Stripe.Invoice;

      await handleInvoiceSucceeded(euB2cInvoice);

      expect(mockInvoiceUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            taxAmount: 5.51,
            taxRate: 0.19,
            taxCountry: 'DE',
            reverseCharge: false,
          }),
        })
      );
    });

    it('should default taxCountry to UNKNOWN when no customer address is present', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockUserUpdate.mockResolvedValue({ id: 'user-123' });

      const noAddressInvoice = {
        ...mockInvoice,
        customer_address: null,
      } as unknown as Stripe.Invoice;

      await handleInvoiceSucceeded(noAddressInvoice);

      expect(mockInvoiceUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ taxCountry: 'UNKNOWN' }),
        })
      );
    });

    describe('affiliate commission crediting (commission-timing fix + recurring-commission follow-up)', () => {
      const dbSubscriptionWithCode = {
        ...mockDbSubscription,
        affiliateCodeId: 'code-1',
      };

      beforeEach(() => {
        mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
        mockUserUpdate.mockResolvedValue({ id: 'user-123' });
        mockSendPaymentReceiptEmail.mockResolvedValue(undefined);
        mockAffiliateCodeFindUnique.mockResolvedValue({
          id: 'code-1',
          code: 'AFF10',
          affiliateProfileId: 'aff-1',
          discountPercent: 20,
          commissionPercent: 20,
        });
        mockGetAffiliateConfig.mockResolvedValue({
          discountPercent: 20,
          commissionPercent: 20,
        });
        // No prior cycles by default -- individual tests override to
        // simulate later renewals / the cap being reached.
        mockCommissionFindMany.mockResolvedValue([]);
        mockCommissionCreate.mockResolvedValue({ id: 'commission-1' });
        mockAffiliateProfileUpdate.mockResolvedValue({
          userId: 'affiliate-user-1',
          totalEarnings: 5.8,
        });
      });

      describe('SystemConfig percentages are a ceiling (the program is neutral at 0)', () => {
        it('SystemConfig 0/0 and a code issued at 20/20: the breakdown uses 0% discount and 0% commission', async () => {
          mockSubscriptionFindFirst.mockResolvedValue(dbSubscriptionWithCode);
          mockGetAffiliateConfig.mockResolvedValue({
            discountPercent: 0,
            commissionPercent: 0,
          });

          await handleInvoiceSucceeded(mockInvoice);

          expect(mockCalculateFullBreakdown).toHaveBeenCalledWith(
            expect.any(Number),
            0,
            0
          );
          // the attribution row is still written, so the program keeps working
          expect(mockCommissionCreate).toHaveBeenCalledTimes(1);
        });

        it('SystemConfig 20/20 and a code issued at 20/20: unchanged, 20% and 20%', async () => {
          mockSubscriptionFindFirst.mockResolvedValue(dbSubscriptionWithCode);
          mockGetAffiliateConfig.mockResolvedValue({
            discountPercent: 20,
            commissionPercent: 20,
          });

          await handleInvoiceSucceeded(mockInvoice);

          expect(mockCalculateFullBreakdown).toHaveBeenCalledWith(
            expect.any(Number),
            20,
            20
          );
        });

        it('only the commission at 0: the discount of the first cycle stays 20%', async () => {
          mockSubscriptionFindFirst.mockResolvedValue(dbSubscriptionWithCode);
          mockGetAffiliateConfig.mockResolvedValue({
            discountPercent: 20,
            commissionPercent: 0,
          });

          await handleInvoiceSucceeded(mockInvoice);

          expect(mockCalculateFullBreakdown).toHaveBeenCalledWith(
            expect.any(Number),
            20,
            0
          );
        });
      });

      it('treats a unique violation on (code, invoice) as a duplicate: no counters, no email, no attribution change (Remediation Tier 2 §6.1)', async () => {
        mockSubscriptionFindFirst.mockResolvedValue(dbSubscriptionWithCode);
        mockCommissionCreate.mockRejectedValue(
          Object.assign(new Error('Unique constraint failed'), {
            code: 'P2002',
          })
        );
        const logSpy = jest.spyOn(console, 'log').mockImplementation();
        const errorSpy = jest.spyOn(console, 'error').mockImplementation();

        await expect(handleInvoiceSucceeded(mockInvoice)).resolves.toBe(
          undefined
        );

        expect(mockAffiliateProfileUpdate).not.toHaveBeenCalled();
        // the plan was renewed by the invoice itself; the duplicate only skips the
        // commission, and must not touch the attribution
        expect(mockSubscriptionUpdate).not.toHaveBeenCalledWith({
          where: { id: 'sub-db-123' },
          data: { affiliateCodeId: null },
        });
        // reported as an expected duplicate, not as a failure
        expect(logSpy).toHaveBeenCalledWith(
          expect.stringContaining('already credited by a concurrent delivery'),
          expect.anything()
        );
        expect(errorSpy).not.toHaveBeenCalledWith(
          expect.stringContaining('Error processing affiliate commission'),
          expect.anything()
        );
        logSpy.mockRestore();
        errorSpy.mockRestore();
      });

      it('credits cycle 1 with the code discount, stamps the invoice id, and leaves the attribution in place for future renewals', async () => {
        mockSubscriptionFindFirst.mockResolvedValue(dbSubscriptionWithCode);

        await handleInvoiceSucceeded(mockInvoice);

        expect(mockCommissionCreate).toHaveBeenCalledWith({
          data: expect.objectContaining({
            affiliateProfileId: 'aff-1',
            affiliateCodeId: 'code-1',
            userId: 'user-123',
            subscriptionId: 'sub_test_123',
            stripeInvoiceId: 'inv_test_123',
            status: 'PENDING',
          }),
        });
        // mockInvoice.amount_paid is 2900 cents = $29.00; cycle 1 applies
        // the code's actual discountPercent (20).
        expect(mockCalculateFullBreakdown).toHaveBeenCalledWith(29, 20, 20);
        // NOT cleared -- the cap (24) hasn't been reached, so the next
        // renewal must still see affiliateCodeId to keep crediting.
        expect(mockSubscriptionUpdate).not.toHaveBeenCalledWith({
          where: { id: 'sub-db-123' },
          data: { affiliateCodeId: null },
        });
        expect(mockAffiliateProfileUpdate).toHaveBeenCalledWith({
          where: { id: 'aff-1' },
          data: {
            totalCodesUsed: { increment: 1 },
            totalEarnings: { increment: 5.8 },
            pendingCommissions: { increment: 5.8 },
          },
        });
      });

      it('credits a renewal cycle (2+) on the FULL price -- no discount, since the Stripe coupon is one-time only', async () => {
        mockSubscriptionFindFirst.mockResolvedValue(dbSubscriptionWithCode);
        // One prior cycle already credited -> this invoice is cycle 2.
        mockCommissionFindMany.mockResolvedValue([
          { stripeInvoiceId: 'inv_prev_1' },
        ]);

        await handleInvoiceSucceeded(mockInvoice);

        expect(mockCalculateFullBreakdown).toHaveBeenCalledWith(29, 0, 20);
        expect(mockCommissionCreate).toHaveBeenCalledWith({
          data: expect.objectContaining({ stripeInvoiceId: 'inv_test_123' }),
        });
        expect(mockSubscriptionUpdate).not.toHaveBeenCalledWith({
          where: { id: 'sub-db-123' },
          data: { affiliateCodeId: null },
        });
      });

      it('clears the attribution once the 24th cycle is credited', async () => {
        mockSubscriptionFindFirst.mockResolvedValue(dbSubscriptionWithCode);
        // 23 prior cycles -> this invoice is cycle 24, the cap.
        mockCommissionFindMany.mockResolvedValue(
          Array.from({ length: 23 }, (_, i) => ({
            stripeInvoiceId: `inv_prev_${i}`,
          }))
        );

        await handleInvoiceSucceeded(mockInvoice);

        expect(mockCommissionCreate).toHaveBeenCalled();
        expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
          where: { id: 'sub-db-123' },
          data: { affiliateCodeId: null },
        });
      });

      it('does not credit a 25th cycle once the cap was already reached, and defensively re-clears the attribution', async () => {
        mockSubscriptionFindFirst.mockResolvedValue(dbSubscriptionWithCode);
        // 24 prior cycles already credited -> the cap was already hit.
        mockCommissionFindMany.mockResolvedValue(
          Array.from({ length: 24 }, (_, i) => ({
            stripeInvoiceId: `inv_prev_${i}`,
          }))
        );

        await handleInvoiceSucceeded(mockInvoice);

        expect(mockCommissionCreate).not.toHaveBeenCalled();
        expect(mockAffiliateProfileUpdate).not.toHaveBeenCalled();
        expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
          where: { id: 'sub-db-123' },
          data: { affiliateCodeId: null },
        });
      });

      describe('four-month plan: the 24-month cap is 6 four-month invoices (WP-A1)', () => {
        const fourMonthInvoice = {
          ...mockInvoice,
          amount_paid: 9500,
          total: 9500,
          lines: {
            data: [
              {
                tax_rates: [],
                price: {
                  currency: 'usd',
                  unit_amount: 9500,
                  recurring: { interval: 'month', interval_count: 4 },
                },
              },
            ],
          },
        } as unknown as Stripe.Invoice;
        const fourMonthRow = {
          ...dbSubscriptionWithCode,
          planType: 'FOUR_MONTH',
        };
        const prior = (n: number) =>
          Array.from({ length: n }, (_, i) => ({
            stripeInvoiceId: `inv_four_${i + 1}`,
          }));

        it('credits the 1st four-month invoice with the discount and keeps the attribution', async () => {
          mockSubscriptionFindFirst.mockResolvedValue(dbSubscriptionWithCode);

          await handleInvoiceSucceeded(fourMonthInvoice);

          expect(mockCalculateFullBreakdown).toHaveBeenCalledWith(95, 20, 20);
          expect(mockSubscriptionUpdate).not.toHaveBeenCalledWith({
            where: { id: 'sub-db-123' },
            data: { affiliateCodeId: null },
          });
        });

        it('credits the 6th four-month invoice (20 months before it) and clears the attribution', async () => {
          mockSubscriptionFindFirst.mockResolvedValue(fourMonthRow);
          mockCommissionFindMany.mockResolvedValue(prior(5));

          await handleInvoiceSucceeded(fourMonthInvoice);

          expect(mockCommissionCreate).toHaveBeenCalled();
          expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
            where: { id: 'sub-db-123' },
            data: { affiliateCodeId: null },
          });
        });

        it('does not credit a 7th four-month invoice', async () => {
          mockSubscriptionFindFirst.mockResolvedValue(fourMonthRow);
          mockCommissionFindMany.mockResolvedValue(prior(6));

          await handleInvoiceSucceeded(fourMonthInvoice);

          expect(mockCommissionCreate).not.toHaveBeenCalled();
        });
      });

      describe('annual plan: the 24-month cap is 2 annual invoices', () => {
        const annualInvoice = {
          ...mockInvoice,
          amount_paid: 29000,
          total: 29000,
          lines: {
            data: [
              {
                tax_rates: [],
                price: {
                  currency: 'usd',
                  unit_amount: 29000,
                  recurring: { interval: 'year' },
                },
              },
            ],
          },
        } as unknown as Stripe.Invoice;

        it('credits the 1st annual invoice and keeps the attribution', async () => {
          mockSubscriptionFindFirst.mockResolvedValue(dbSubscriptionWithCode);

          await handleInvoiceSucceeded(annualInvoice);

          expect(mockCalculateFullBreakdown).toHaveBeenCalledWith(290, 20, 20);
          expect(mockSubscriptionUpdate).not.toHaveBeenCalledWith({
            where: { id: 'sub-db-123' },
            data: { affiliateCodeId: null },
          });
        });

        // A yearly subscriber's row says YEARLY, so an earlier invoice Stripe
        // cannot resolve counts as 12 months (decision E4's fallback).
        const yearlyRow = { ...dbSubscriptionWithCode, planType: 'YEARLY' };

        it('credits the 2nd annual invoice and clears the attribution (24 months reached)', async () => {
          mockSubscriptionFindFirst.mockResolvedValue(yearlyRow);
          mockCommissionFindMany.mockResolvedValue([
            { stripeInvoiceId: 'inv_year_1' },
          ]);

          await handleInvoiceSucceeded(annualInvoice);

          expect(mockCalculateFullBreakdown).toHaveBeenCalledWith(290, 0, 20);
          expect(mockCommissionCreate).toHaveBeenCalled();
          expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
            where: { id: 'sub-db-123' },
            data: { affiliateCodeId: null },
          });
        });

        it('does not credit a 3rd annual invoice', async () => {
          mockSubscriptionFindFirst.mockResolvedValue(yearlyRow);
          mockCommissionFindMany.mockResolvedValue([
            { stripeInvoiceId: 'inv_year_1' },
            { stripeInvoiceId: 'inv_year_2' },
          ]);

          await handleInvoiceSucceeded(annualInvoice);

          expect(mockCommissionCreate).not.toHaveBeenCalled();
          expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
            where: { id: 'sub-db-123' },
            data: { affiliateCodeId: null },
          });
        });
      });

      // Decision E4: the cap counts months of lifetime covered, so a switch of
      // billing period neither stops the commission early nor stretches it.
      describe('months of lifetime across a switch (E4)', () => {
        const creditThenYearly = [
          {
            type: 'invoiceitem',
            proration: true,
            amount: -1965,
            tax_rates: [],
            price: {
              currency: 'usd',
              unit_amount: 2900,
              recurring: { interval: 'month' },
            },
          },
          {
            type: 'subscription',
            proration: false,
            amount: 29000,
            tax_rates: [],
            price: {
              currency: 'usd',
              unit_amount: 29000,
              recurring: { interval: 'year' },
            },
          },
        ];
        // The prorated invoice of a monthly to yearly upgrade: the credit line
        // for the unused month first (as Stripe lists it), $270.35 collected.
        const upgradeInvoice = {
          ...mockInvoice,
          id: 'inv_upgrade',
          amount_paid: 27035,
          total: 27035,
          lines: { data: creditThenYearly },
        } as unknown as Stripe.Invoice;
        const monthlyRow = { ...dbSubscriptionWithCode, planType: 'MONTHLY' };
        const earlier = (n: number) =>
          Array.from({ length: n }, (_, i) => `inv_m${i}`);
        const asPriors = (ids: string[]) =>
          mockCommissionFindMany.mockResolvedValue(
            ids.map((stripeInvoiceId) => ({ stripeInvoiceId }))
          );
        const oneMonthEach = (ids: string[]) =>
          Object.fromEntries(ids.map((id) => [id, 1]));

        it('pays the upgrade invoice at invoice 5 on the amount actually collected, undiscounted, and keeps the attribution', async () => {
          mockSubscriptionFindFirst.mockResolvedValue(monthlyRow);
          asPriors(earlier(4));
          mockGetInvoiceMonthsById.mockResolvedValue(oneMonthEach(earlier(4)));

          await handleInvoiceSucceeded(upgradeInvoice);

          expect(mockGetInvoiceMonthsById).toHaveBeenCalledWith('sub_test_123');
          expect(mockCalculateFullBreakdown).toHaveBeenCalledWith(
            270.35,
            0,
            20
          );
          expect(mockCommissionCreate).toHaveBeenCalled();
          // 4 + 12 = 16 months: below the cap, the next renewal still counts.
          expect(mockSubscriptionUpdate).not.toHaveBeenCalledWith({
            where: { id: 'sub-db-123' },
            data: { affiliateCodeId: null },
          });
        });

        it('B8: the upgrade invoice is recorded YEARLY at the yearly price although its credit line comes first', async () => {
          mockSubscriptionFindFirst.mockResolvedValue(monthlyRow);

          await handleInvoiceSucceeded(upgradeInvoice);

          expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
            where: { id: 'sub-db-123' },
            data: expect.objectContaining({
              planType: 'YEARLY',
              amountUsd: 290,
            }),
          });
        });

        it('an invoice that crosses month 24 is paid in full and clears the attribution', async () => {
          mockSubscriptionFindFirst.mockResolvedValue(monthlyRow);
          asPriors(earlier(23));
          mockGetInvoiceMonthsById.mockResolvedValue(oneMonthEach(earlier(23)));

          await handleInvoiceSucceeded(upgradeInvoice);

          expect(mockCommissionCreate).toHaveBeenCalled();
          expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
            where: { id: 'sub-db-123' },
            data: { affiliateCodeId: null },
          });
        });

        it('the invoice after the cap is not paid: after 12 monthly invoices and a yearly one, nothing more', async () => {
          mockSubscriptionFindFirst.mockResolvedValue({
            ...dbSubscriptionWithCode,
            planType: 'YEARLY',
          });
          const ids = [...earlier(12), 'inv_year'];
          asPriors(ids);
          mockGetInvoiceMonthsById.mockResolvedValue({
            ...oneMonthEach(earlier(12)),
            inv_year: 12,
          });

          await handleInvoiceSucceeded(mockInvoice); // a monthly invoice after a downgrade

          expect(mockCommissionCreate).not.toHaveBeenCalled();
          expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
            where: { id: 'sub-db-123' },
            data: { affiliateCodeId: null },
          });
        });

        it('after a downgrade the monthly invoices run on to month 24', async () => {
          mockSubscriptionFindFirst.mockResolvedValue({
            ...dbSubscriptionWithCode,
            planType: 'MONTHLY',
          });
          const ids = ['inv_year', ...earlier(11)];
          asPriors(ids);
          mockGetInvoiceMonthsById.mockResolvedValue({
            inv_year: 12,
            ...oneMonthEach(earlier(11)),
          });

          await handleInvoiceSucceeded(mockInvoice);

          // 12 + 11 = 23 months before: this invoice reaches 24.
          expect(mockCommissionCreate).toHaveBeenCalled();
          expect(mockSubscriptionUpdate).toHaveBeenCalledWith({
            where: { id: 'sub-db-123' },
            data: { affiliateCodeId: null },
          });
        });

        it('asks Stripe only when an earlier commission exists', async () => {
          mockSubscriptionFindFirst.mockResolvedValue(monthlyRow);
          mockCommissionFindMany.mockResolvedValue([]);

          await handleInvoiceSucceeded(mockInvoice);

          expect(mockGetInvoiceMonthsById).not.toHaveBeenCalled();
          expect(mockCommissionCreate).toHaveBeenCalled();
        });

        it('when Stripe cannot be read it counts the earlier invoices as the plan the row had, and still credits', async () => {
          mockSubscriptionFindFirst.mockResolvedValue(monthlyRow);
          asPriors(earlier(4));
          mockGetInvoiceMonthsById.mockRejectedValue(
            new Error('Stripe is down')
          );
          const errorSpy = jest.spyOn(console, 'error').mockImplementation();

          await handleInvoiceSucceeded(upgradeInvoice);

          // 4 x 1 month before: the upgrade invoice is still paid.
          expect(mockCommissionCreate).toHaveBeenCalled();
          expect(errorSpy).toHaveBeenCalled();
          errorSpy.mockRestore();
        });

        it('an earlier commission with no invoice id counts as the plan the row had', async () => {
          mockSubscriptionFindFirst.mockResolvedValue({
            ...dbSubscriptionWithCode,
            planType: 'YEARLY',
          });
          mockCommissionFindMany.mockResolvedValue([
            { stripeInvoiceId: null },
            { stripeInvoiceId: null },
          ]);

          await handleInvoiceSucceeded(mockInvoice);

          // 2 x 12 months before: the cap is already reached.
          expect(mockCommissionCreate).not.toHaveBeenCalled();
        });
      });

      it('keeps crediting a monthly subscription on its 3rd invoice (cap is 24 monthly invoices)', async () => {
        mockSubscriptionFindFirst.mockResolvedValue(dbSubscriptionWithCode);
        mockCommissionFindMany.mockResolvedValue([
          { stripeInvoiceId: 'inv_prev_1' },
          { stripeInvoiceId: 'inv_prev_2' },
        ]);

        await handleInvoiceSucceeded(mockInvoice);

        expect(mockCommissionCreate).toHaveBeenCalled();
        expect(mockSubscriptionUpdate).not.toHaveBeenCalledWith({
          where: { id: 'sub-db-123' },
          data: { affiliateCodeId: null },
        });
      });

      it('does not credit anything when the subscription has no pending affiliate attribution', async () => {
        mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription); // no affiliateCodeId

        await handleInvoiceSucceeded(mockInvoice);

        expect(mockAffiliateCodeFindUnique).not.toHaveBeenCalled();
        expect(mockCommissionCreate).not.toHaveBeenCalled();
      });

      it('is idempotent: skips creating a duplicate commission for the SAME invoice on a redelivered webhook', async () => {
        mockSubscriptionFindFirst.mockResolvedValue(dbSubscriptionWithCode);
        mockCommissionFindMany.mockResolvedValue([
          { stripeInvoiceId: 'inv_test_123' },
        ]);

        await handleInvoiceSucceeded(mockInvoice);

        expect(mockCommissionCreate).not.toHaveBeenCalled();
        expect(mockAffiliateProfileUpdate).not.toHaveBeenCalled();
      });

      it('does not fail invoice processing if commission crediting throws', async () => {
        mockSubscriptionFindFirst.mockResolvedValue(dbSubscriptionWithCode);
        mockAffiliateCodeFindUnique.mockRejectedValue(new Error('db blip'));

        await expect(
          handleInvoiceSucceeded(mockInvoice)
        ).resolves.toBeUndefined();
        // The subscription renewal itself must still have gone through.
        expect(mockSendPaymentReceiptEmail).toHaveBeenCalled();
      });
    });

    it('should skip $0 invoices (trial period)', async () => {
      const trialInvoice = {
        ...mockInvoice,
        amount_paid: 0,
      } as unknown as Stripe.Invoice;

      await handleInvoiceSucceeded(trialInvoice);

      expect(mockSubscriptionFindFirst).not.toHaveBeenCalled();
      expect(mockSubscriptionUpdate).not.toHaveBeenCalled();
    });

    it('should handle invoice without PDF link', async () => {
      const invoiceNoPdf = {
        ...mockInvoice,
        invoice_pdf: null,
      } as unknown as Stripe.Invoice;

      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockUserUpdate.mockResolvedValue({ id: 'user-123' });
      mockSendPaymentReceiptEmail.mockResolvedValue(undefined);

      await handleInvoiceSucceeded(invoiceNoPdf);

      expect(mockSendPaymentReceiptEmail).toHaveBeenCalledWith(
        'user@example.com',
        'Test User',
        29,
        expect.any(Date),
        undefined
      );
    });

    it('should use fallback name if user has no name', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockUserFindUnique.mockResolvedValue({
        email: 'user@example.com',
        name: null,
      });
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockUserUpdate.mockResolvedValue({ id: 'user-123' });
      mockSendPaymentReceiptEmail.mockResolvedValue(undefined);

      await handleInvoiceSucceeded(mockInvoice);

      expect(mockSendPaymentReceiptEmail).toHaveBeenCalledWith(
        'user@example.com',
        'User',
        29,
        expect.any(Date),
        'https://stripe.com/invoice.pdf'
      );
    });

    it('should skip email if user has no email', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockUserFindUnique.mockResolvedValue({ email: null, name: 'Test User' });
      mockSubscriptionUpdate.mockResolvedValue({ id: 'sub-db-123' });
      mockUserUpdate.mockResolvedValue({ id: 'user-123' });

      await handleInvoiceSucceeded(mockInvoice);

      expect(mockSendPaymentReceiptEmail).not.toHaveBeenCalled();
    });

    it('should return early if no customer ID', async () => {
      const invoiceNoCustomer = {
        ...mockInvoice,
        customer: null,
      } as unknown as Stripe.Invoice;

      await handleInvoiceSucceeded(invoiceNoCustomer);

      expect(mockSubscriptionFindFirst).not.toHaveBeenCalled();
    });

    it('should return early if subscription not found', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(null);

      await handleInvoiceSucceeded(mockInvoice);

      expect(mockSubscriptionUpdate).not.toHaveBeenCalled();
      expect(mockUserUpdate).not.toHaveBeenCalled();
    });

    it('should propagate database errors', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      mockSubscriptionUpdate.mockRejectedValue(new Error('Database error'));

      await expect(handleInvoiceSucceeded(mockInvoice)).rejects.toThrow(
        'Database error'
      );
    });

    it('should handle invoices with amount_paid as undefined', async () => {
      const invoiceNoAmount = {
        ...mockInvoice,
        amount_paid: undefined,
      } as unknown as Stripe.Invoice;

      // undefined || 0 === 0, so it should skip as trial
      await handleInvoiceSucceeded(invoiceNoAmount);

      expect(mockSubscriptionFindFirst).not.toHaveBeenCalled();
    });
  });

  describe('handleChargeRefunded / handleChargeDisputeCreated (commission clawback)', () => {
    const mockDbSubscription = {
      id: 'sub-db-123',
      userId: 'user-123',
      stripeSubscriptionId: 'sub_test_123',
    };
    const mockCommission = {
      id: 'commission-1',
      affiliateProfileId: 'aff-1',
      affiliateCodeId: 'code-1',
      userId: 'user-123',
      subscriptionId: 'sub_test_123',
      grossRevenue: 29,
      discountAmount: 5.8,
      netRevenue: 23.2,
      commissionAmount: 5.8,
      status: 'PENDING',
    };

    // A small stand-in for the database row the cancel acts on: the status
    // change applies only when the `where` still matches (what a conditional
    // updateMany does), and a transaction that throws puts the status back.
    let storedStatus: string;
    const CANCEL_CLAIM = {
      where: { id: 'commission-1', status: { in: ['PENDING', 'APPROVED'] } },
      data: { status: 'CANCELLED', cancelledAt: expect.any(Date) },
    };

    beforeEach(() => {
      storedStatus = 'PENDING';
      mockSubscriptionFindFirst.mockResolvedValue(mockDbSubscription);
      // The unconditional by-id update (what the handler used to call): it
      // overwrites the row whatever its status is and sits outside any
      // transaction, so nothing undoes it if the counter update fails.
      mockCommissionUpdate.mockImplementation(
        async (args: { data: { status: string } }) => {
          storedStatus = args.data.status;
          return {};
        }
      );
      mockAffiliateProfileUpdate.mockResolvedValue({});
      mockCommissionUpdateMany.mockImplementation(
        async (args: {
          where: { id: string; status: { in: string[] } };
          data: { status: string };
        }) => {
          if (
            args.where.id === 'commission-1' &&
            args.where.status.in.includes(storedStatus)
          ) {
            storedStatus = args.data.status;
            return { count: 1 };
          }
          return { count: 0 };
        }
      );
      mockTransaction.mockImplementation(
        async (fn: (tx: unknown) => Promise<unknown>) => {
          const before = storedStatus;
          try {
            return await fn({
              commission: {
                updateMany: (...args: unknown[]) =>
                  mockCommissionUpdateMany(...args),
              },
              affiliateProfile: {
                update: (...args: unknown[]) =>
                  mockAffiliateProfileUpdate(...args),
              },
            });
          } catch (error) {
            storedStatus = before;
            throw error;
          }
        }
      );
    });

    it('cancels a PENDING commission and reverses the affiliate profile stats on refund', async () => {
      mockCommissionFindFirst.mockResolvedValue(mockCommission);

      await handleChargeRefunded({
        customer: 'cus_test_123',
      } as unknown as Stripe.Charge);

      // A CONDITIONAL cancel inside one transaction, not a plain update by id.
      expect(mockTransaction).toHaveBeenCalledTimes(1);
      expect(mockCommissionUpdateMany).toHaveBeenCalledWith(CANCEL_CLAIM);
      expect(mockCommissionUpdate).not.toHaveBeenCalled();
      expect(storedStatus).toBe('CANCELLED');
      expect(mockAffiliateProfileUpdate).toHaveBeenCalledWith({
        where: { id: 'aff-1' },
        data: {
          totalCodesUsed: { decrement: 1 },
          totalEarnings: { decrement: 5.8 },
          pendingCommissions: { decrement: 5.8 },
        },
      });
    });

    it('recurring-commission follow-up: targets the exact commission cycle tied to the refunded invoice', async () => {
      mockCommissionFindFirst.mockResolvedValue(mockCommission);

      await handleChargeRefunded({
        customer: 'cus_test_123',
        invoice: 'inv_5',
      } as unknown as Stripe.Charge);

      expect(mockCommissionFindFirst).toHaveBeenCalledWith({
        where: { subscriptionId: 'sub_test_123', stripeInvoiceId: 'inv_5' },
      });
    });

    it('writes no second clawback, and deducts nothing again, when it already exists (unique violation, Remediation Tier 2 §6.1)', async () => {
      mockCommissionFindFirst.mockResolvedValue({
        ...mockCommission,
        status: 'PAID',
      });
      mockCommissionCreate.mockRejectedValue(
        Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
      );
      const logSpy = jest.spyOn(console, 'log').mockImplementation();

      await expect(
        handleChargeRefunded({
          customer: 'cus_test_123',
        } as unknown as Stripe.Charge)
      ).resolves.toBeUndefined();

      expect(mockCommissionCreate).toHaveBeenCalledTimes(1);
      expect(mockAffiliateProfileUpdate).not.toHaveBeenCalled();
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('Clawback already recorded'),
        expect.anything()
      );
      logSpy.mockRestore();
    });

    it('also cancels an APPROVED (not yet disbursed) commission', async () => {
      storedStatus = 'APPROVED';
      mockCommissionFindFirst.mockResolvedValue({
        ...mockCommission,
        status: 'APPROVED',
      });

      await handleChargeRefunded({
        customer: 'cus_test_123',
      } as unknown as Stripe.Charge);

      expect(mockCommissionUpdateMany).toHaveBeenCalledWith(CANCEL_CLAIM);
      expect(mockCommissionUpdate).not.toHaveBeenCalled();
      expect(storedStatus).toBe('CANCELLED');
      expect(mockAffiliateProfileUpdate).toHaveBeenCalledTimes(1);
    });

    it('reverses the affiliate counters once when the same refund is delivered twice at once', async () => {
      // Both deliveries read the commission as PENDING before either writes
      // (the read holds no lock); only the conditional update tells them apart.
      mockCommissionFindFirst.mockResolvedValue(mockCommission);
      const charge = { customer: 'cus_test_123' } as unknown as Stripe.Charge;

      await Promise.all([
        handleChargeRefunded(charge),
        handleChargeRefunded(charge),
      ]);

      expect(mockCommissionUpdateMany).toHaveBeenCalledTimes(2);
      expect(storedStatus).toBe('CANCELLED');
      expect(mockAffiliateProfileUpdate).toHaveBeenCalledTimes(1);
    });

    it('reverses the affiliate counters once when a refund and a dispute for the same invoice arrive together', async () => {
      mockCommissionFindFirst.mockResolvedValue(mockCommission);
      mockChargesRetrieve.mockResolvedValue({ customer: 'cus_test_123' });

      await Promise.all([
        handleChargeRefunded({
          customer: 'cus_test_123',
        } as unknown as Stripe.Charge),
        handleChargeDisputeCreated({
          charge: 'ch_test_123',
        } as unknown as Stripe.Dispute),
      ]);

      expect(storedStatus).toBe('CANCELLED');
      expect(mockAffiliateProfileUpdate).toHaveBeenCalledTimes(1);
    });

    it('reverses nothing when the commission is no longer PENDING/APPROVED by the time of the update (count 0)', async () => {
      // Read as PENDING, then paid out (or cancelled by another delivery)
      // before the conditional update ran.
      mockCommissionFindFirst.mockResolvedValue(mockCommission);
      storedStatus = 'PAID';
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation();

      await expect(
        handleChargeRefunded({
          customer: 'cus_test_123',
        } as unknown as Stripe.Charge)
      ).resolves.toBeUndefined();

      expect(mockCommissionUpdateMany).toHaveBeenCalledWith(CANCEL_CLAIM);
      expect(storedStatus).toBe('PAID');
      expect(mockAffiliateProfileUpdate).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('no longer PENDING/APPROVED'),
        expect.anything()
      );
      warnSpy.mockRestore();
    });

    it('rolls the status change back when the counter reversal fails (one transaction)', async () => {
      mockCommissionFindFirst.mockResolvedValue(mockCommission);
      mockAffiliateProfileUpdate.mockRejectedValue(new Error('db blip'));
      const errorSpy = jest.spyOn(console, 'error').mockImplementation();

      await expect(
        handleChargeRefunded({
          customer: 'cus_test_123',
        } as unknown as Stripe.Charge)
      ).resolves.toBeUndefined();

      // The commission is still cancellable by a later delivery; it is not
      // left CANCELLED with the affiliate's counters never reversed.
      expect(storedStatus).toBe('PENDING');
      expect(errorSpy).toHaveBeenCalled();
      errorSpy.mockRestore();
    });

    it('does NOT flip an already-PAID commission -- instead creates a negative clawback row netted against the next payout', async () => {
      mockCommissionFindFirst.mockResolvedValue({
        ...mockCommission,
        status: 'PAID',
      });
      mockCommissionCreate.mockResolvedValue({ id: 'commission-clawback-1' });

      await handleChargeRefunded({
        customer: 'cus_test_123',
      } as unknown as Stripe.Charge);

      // The original PAID row is never touched -- money already left, so
      // it can't be silently flipped back.
      expect(mockCommissionUpdate).not.toHaveBeenCalled();
      expect(mockCommissionUpdateMany).not.toHaveBeenCalled();

      // Instead, a new negative-amount row is created, referencing the
      // original via clawbackOfCommissionId, immediately APPROVED (a
      // correction, not a new earning -- no trial-safety hold needed).
      expect(mockCommissionCreate).toHaveBeenCalledWith({
        data: {
          affiliateProfileId: 'aff-1',
          affiliateCodeId: 'code-1',
          userId: 'user-123',
          subscriptionId: 'sub_test_123',
          grossRevenue: -29,
          discountAmount: -5.8,
          netRevenue: -23.2,
          commissionAmount: -5.8,
          status: 'APPROVED',
          approvedAt: expect.any(Date),
          clawbackOfCommissionId: 'commission-1',
        },
      });

      expect(mockAffiliateProfileUpdate).toHaveBeenCalledWith({
        where: { id: 'aff-1' },
        data: {
          totalEarnings: { decrement: 5.8 },
          pendingCommissions: { decrement: 5.8 },
        },
      });
    });

    it('is idempotent: no-ops on an already-CANCELLED commission', async () => {
      mockCommissionFindFirst.mockResolvedValue({
        ...mockCommission,
        status: 'CANCELLED',
      });

      await handleChargeRefunded({
        customer: 'cus_test_123',
      } as unknown as Stripe.Charge);

      expect(mockCommissionUpdate).not.toHaveBeenCalled();
      expect(mockTransaction).not.toHaveBeenCalled();
      expect(mockAffiliateProfileUpdate).not.toHaveBeenCalled();
    });

    it('no-ops when the refund has no associated affiliate commission at all', async () => {
      mockCommissionFindFirst.mockResolvedValue(null);

      await handleChargeRefunded({
        customer: 'cus_test_123',
      } as unknown as Stripe.Charge);

      expect(mockCommissionUpdate).not.toHaveBeenCalled();
      expect(mockTransaction).not.toHaveBeenCalled();
    });

    it('no-ops when there is no customer id on the charge', async () => {
      await handleChargeRefunded({
        customer: null,
      } as unknown as Stripe.Charge);

      expect(mockSubscriptionFindFirst).not.toHaveBeenCalled();
    });

    it('no-ops when no subscription is found for the customer', async () => {
      mockSubscriptionFindFirst.mockResolvedValue(null);

      await handleChargeRefunded({
        customer: 'cus_unknown',
      } as unknown as Stripe.Charge);

      expect(mockCommissionFindFirst).not.toHaveBeenCalled();
    });

    it('does not throw if the database errors mid-clawback', async () => {
      mockCommissionFindFirst.mockRejectedValue(new Error('db blip'));

      await expect(
        handleChargeRefunded({
          customer: 'cus_test_123',
        } as unknown as Stripe.Charge)
      ).resolves.toBeUndefined();
    });

    it('resolves the charge from the dispute payload, then applies the same clawback', async () => {
      mockCommissionFindFirst.mockResolvedValue(mockCommission);
      mockChargesRetrieve.mockResolvedValue({ customer: 'cus_test_123' });

      await handleChargeDisputeCreated({
        charge: 'ch_test_123',
      } as unknown as Stripe.Dispute);

      expect(mockChargesRetrieve).toHaveBeenCalledWith('ch_test_123');
      expect(mockCommissionUpdateMany).toHaveBeenCalledWith(CANCEL_CLAIM);
      expect(mockCommissionUpdate).not.toHaveBeenCalled();
      expect(storedStatus).toBe('CANCELLED');
    });

    it('does not throw if resolving the disputed charge fails', async () => {
      mockChargesRetrieve.mockRejectedValue(new Error('stripe api down'));

      await expect(
        handleChargeDisputeCreated({
          charge: 'ch_test_123',
        } as unknown as Stripe.Dispute)
      ).resolves.toBeUndefined();
      expect(mockCommissionFindFirst).not.toHaveBeenCalled();
    });
  });
});
