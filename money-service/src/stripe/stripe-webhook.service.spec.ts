/**
 * Stripe Webhook Service Tests (Session 4A-9, File 4/10, File 9/10)
 */
import { Test } from '@nestjs/testing';
import type Stripe from 'stripe';

import { ConversionProcessorService } from '../affiliate/conversion-processor.service';
import { OutboxService } from '../outbox/outbox.service';
import { AffiliateConfigService } from '../affiliate/affiliate-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { ResellerStripeSettlementService } from '../reseller/reseller-stripe-settlement.service';
import { createPrismaMock } from '../test-utils/prisma-mock';

import { addCalendarMonths } from './plan-cadence';

import { StripeService } from './stripe.service';
import { StripeWebhookService } from './stripe-webhook.service';

describe('StripeWebhookService', () => {
  let service: StripeWebhookService;
  let prismaMock: ReturnType<typeof createPrismaMock>;
  let conversionProcessorMock: {
    processAffiliateConversion: jest.Mock;
    reserveAffiliateCode: jest.Mock;
    creditAffiliateCommission: jest.Mock;
  };
  let outboxServiceMock: { recordInTransaction: jest.Mock };
  let resellerMock: {
    handleWholesaleCheckoutCompleted: jest.Mock;
    applyStripeReversal: jest.Mock;
  };
  let stripeServiceMock: {
    retrieveCharge: jest.Mock;
    getInvoiceMonthsById: jest.Mock;
    releaseSubscriptionSchedule: jest.Mock;
    cancelSubscription: jest.Mock;
    getSubscription: jest.Mock;
  };

  beforeEach(async () => {
    prismaMock = createPrismaMock();
    prismaMock.$transaction.mockImplementation(async (cb: unknown) =>
      (cb as (tx: unknown) => unknown)(prismaMock)
    );
    // No open remittance order unless a test says otherwise.
    prismaMock.remittanceOrder.findMany.mockResolvedValue([]);
    conversionProcessorMock = {
      processAffiliateConversion: jest.fn().mockResolvedValue({
        processed: false,
        reason: 'CODE_NOT_FOUND',
      }),
      reserveAffiliateCode: jest.fn().mockResolvedValue({
        reserved: false,
        reason: 'CODE_NOT_FOUND',
      }),
      creditAffiliateCommission: jest.fn().mockResolvedValue({
        processed: false,
        reason: 'CODE_NOT_FOUND',
      }),
    };
    outboxServiceMock = {
      recordInTransaction: jest.fn().mockResolvedValue(undefined),
    };
    stripeServiceMock = {
      retrieveCharge: jest.fn(),
      getSubscription: jest.fn().mockResolvedValue({ status: 'trialing' }),
      getInvoiceMonthsById: jest.fn().mockResolvedValue({}),
      releaseSubscriptionSchedule: jest.fn().mockResolvedValue('released'),
      cancelSubscription: jest.fn().mockResolvedValue({ id: 'sub_123' }),
    };

    resellerMock = {
      handleWholesaleCheckoutCompleted: jest.fn().mockResolvedValue('IGNORED'),
      applyStripeReversal: jest.fn().mockResolvedValue(false),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        StripeWebhookService,
        { provide: PrismaService, useValue: prismaMock },
        {
          provide: AffiliateConfigService,
          useValue: {
            getBasePriceUsd: jest.fn().mockResolvedValue(35),
            getThreeDayPriceUsd: jest.fn().mockResolvedValue(2.49),
            getCodesPerMonth: jest.fn().mockResolvedValue(12),
            getAnnualPriceUsd: jest.fn().mockResolvedValue(350),
            getFourMonthPriceUsd: jest.fn().mockResolvedValue(95),
          },
        },
        {
          provide: ConversionProcessorService,
          useValue: conversionProcessorMock,
        },
        { provide: OutboxService, useValue: outboxServiceMock },
        { provide: StripeService, useValue: stripeServiceMock },
        { provide: ResellerStripeSettlementService, useValue: resellerMock },
      ],
    }).compile();

    service = moduleRef.get(StripeWebhookService);
  });

  describe('handleCheckoutCompleted', () => {
    const baseSession = {
      metadata: { userId: 'user-1' },
      customer: 'cus_123',
      subscription: 'sub_123',
    } as unknown as Stripe.Checkout.Session;

    it('starts a re-subscribing user clean: the row of an earlier cancellation is not scheduled to end (S2)', async () => {
      await service.handleCheckoutCompleted(baseSession);

      // The update branch is what a returning user hits (Subscription.userId is
      // unique); the create branch gets the column defaults.
      const { update, create } =
        prismaMock.subscription.upsert.mock.calls[0]![0]!;
      expect(update).toMatchObject({
        cancelAtPeriodEnd: false,
        cancelRequestedAt: null,
        cancellationReason: null,
      });
      expect(create).not.toHaveProperty('cancelAtPeriodEnd');
    });

    describe('an account that already holds another PRO plan (no double payment)', () => {
      const DAY = 24 * 60 * 60 * 1000;
      const ahead = new Date(Date.now() + 20 * DAY);
      const behind = new Date(Date.now() - 2 * DAY);
      const session = {
        ...baseSession,
        id: 'cs_123',
      } as unknown as Stripe.Checkout.Session;

      const expectUntouched = () => {
        expect(prismaMock.user.update).not.toHaveBeenCalled();
        expect(prismaMock.subscription.upsert).not.toHaveBeenCalled();
        expect(outboxServiceMock.recordInTransaction).not.toHaveBeenCalled();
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
        'leaves the account as it was, cancels the NEW subscription and raises an alert when it holds %s',
        async (_label, plan, held) => {
          prismaMock.subscription.findUnique.mockResolvedValue(plan as never);

          await service.handleCheckoutCompleted(session);

          expectUntouched();
          // the new subscription is cancelled, never the one already held
          expect(stripeServiceMock.cancelSubscription).toHaveBeenCalledTimes(1);
          expect(stripeServiceMock.cancelSubscription).toHaveBeenCalledWith(
            'sub_123'
          );
          expect(prismaMock.fraudAlert.create).toHaveBeenCalledWith({
            data: expect.objectContaining({
              userId: 'user-1',
              pattern: 'DUPLICATE_PRO_PAYMENT',
              severity: 'HIGH',
              additionalData: {
                sessionId: 'cs_123',
                subscriptionId: 'sub_123',
                customerId: 'cus_123',
                held,
                cancelled: true,
              },
            }),
          });
          expect(prismaMock.notification.create).toHaveBeenCalledWith({
            data: expect.objectContaining({
              userId: 'user-1',
              type: 'SUBSCRIPTION',
              priority: 'HIGH',
            }),
          });
        }
      );

      it('still raises the alert, saying so, when the new subscription cannot be cancelled', async () => {
        prismaMock.subscription.findUnique.mockResolvedValue({
          status: 'ACTIVE',
          stripeSubscriptionId: 'sub_other',
          expiresAt: ahead,
        } as never);
        stripeServiceMock.cancelSubscription.mockRejectedValue(
          new Error('stripe is away')
        );

        await expect(
          service.handleCheckoutCompleted(session)
        ).resolves.toBeUndefined();

        expectUntouched();
        const { data } = prismaMock.fraudAlert.create.mock.calls[0]![0]!;
        expect(data.description).toContain('could NOT be cancelled');
        expect(data.additionalData).toMatchObject({ cancelled: false });
        expect(prismaMock.notification.create).toHaveBeenCalled();
      });

      it('answers Stripe even when the alert and the notice cannot be written (no retry into the same conflict)', async () => {
        prismaMock.subscription.findUnique.mockResolvedValue({
          status: 'ACTIVE',
          billingProvider: 'RESELLER_COMP',
          expiresAt: ahead,
        } as never);
        prismaMock.fraudAlert.create.mockRejectedValue(new Error('db blip'));
        prismaMock.notification.create.mockRejectedValue(new Error('db blip'));

        await expect(
          service.handleCheckoutCompleted(session)
        ).resolves.toBeUndefined();

        expect(stripeServiceMock.cancelSubscription).toHaveBeenCalledTimes(1);
        expectUntouched();
      });

      it('applies the checkout when the same subscription is delivered again (a replay)', async () => {
        prismaMock.subscription.findUnique.mockResolvedValue({
          status: 'ACTIVE',
          stripeSubscriptionId: 'sub_123',
          expiresAt: ahead,
        } as never);

        await service.handleCheckoutCompleted(session);

        expect(stripeServiceMock.cancelSubscription).not.toHaveBeenCalled();
        expect(prismaMock.fraudAlert.create).not.toHaveBeenCalled();
        expect(prismaMock.subscription.upsert).toHaveBeenCalledTimes(1);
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
          prismaMock.subscription.findUnique.mockResolvedValue(plan as never);

          await service.handleCheckoutCompleted(session);

          expect(stripeServiceMock.cancelSubscription).not.toHaveBeenCalled();
          expect(prismaMock.fraudAlert.create).not.toHaveBeenCalled();
          expect(prismaMock.user.update).toHaveBeenCalled();
          expect(prismaMock.subscription.upsert).toHaveBeenCalledTimes(1);
        }
      );
    });

    it('records a card TrialGrant when the session carries the trial marker (WP-B1)', async () => {
      const before = Date.now();
      await service.handleCheckoutCompleted({
        ...baseSession,
        metadata: { userId: 'user-1', trial: '1' },
      } as unknown as Stripe.Checkout.Session);

      expect(prismaMock.trialGrant.upsert).toHaveBeenCalledTimes(1);
      const arg = prismaMock.trialGrant.upsert.mock.calls[0]![0]!;
      expect(arg.where).toEqual({ userId: 'user-1' });
      expect(arg.create).toMatchObject({ userId: 'user-1', path: 'card' });
      const create = arg.create as { startedAt: Date; endsAt: Date };
      expect(create.startedAt.getTime()).toBeGreaterThanOrEqual(before);
      expect(create.endsAt.getTime() - create.startedAt.getTime()).toBe(
        7 * 24 * 60 * 60 * 1000
      );
      // A replay must not move an existing grant.
      expect(arg.update).toEqual({});
    });

    it('records no TrialGrant for a session without the marker', async () => {
      await service.handleCheckoutCompleted(baseSession);
      expect(prismaMock.trialGrant.upsert).not.toHaveBeenCalled();
    });

    it('a card checkout ends unpaid remittance orders, and a fault there never stops the upgrade', async () => {
      await service.handleCheckoutCompleted(baseSession);

      expect(prismaMock.remittanceOrder.findMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', status: 'WAITING_PAYMENT' },
        select: { id: true, userId: true, countryCode: true },
      });

      prismaMock.remittanceOrder.findMany.mockRejectedValue(
        new Error('remittance down')
      );
      await expect(
        service.handleCheckoutCompleted(baseSession)
      ).resolves.toBeUndefined();
    });

    it('a card checkout closes the unpaid transfer order, so it is not paid twice', async () => {
      await service.handleCheckoutCompleted(baseSession);

      // Only an order still waiting for its slip. One in review means money may
      // have moved: the admin decides, and approval refuses a live card plan.
      expect(prismaMock.transferOrder.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', status: 'AWAITING_SLIP' },
        data: { status: 'EXPIRED' },
      });
    });

    it('a card checkout clears every prepaid marker the row held (WP-P1)', async () => {
      await service.handleCheckoutCompleted(baseSession);

      // A customer who moves from a bank-transfer or dLocal plan to a card plan
      // reuses the row. Left in place, the marker would make the daily prepaid
      // cron downgrade a paying subscriber.
      const { update, create } =
        prismaMock.subscription.upsert.mock.calls[0]![0]!;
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

    it('...and with no switch to monthly waiting on the old subscription (S3)', async () => {
      await service.handleCheckoutCompleted(baseSession);

      const { update, create } =
        prismaMock.subscription.upsert.mock.calls[0]![0]!;
      expect(update).toMatchObject({
        pendingPlanType: null,
        pendingPlanEffectiveAt: null,
        stripeScheduleId: null,
      });
      expect(create).not.toHaveProperty('pendingPlanType');
    });

    it('upgrades the user to PRO, upserts the subscription, and emits TIER_UPGRADED', async () => {
      await service.handleCheckoutCompleted(baseSession);

      expect(prismaMock.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: expect.objectContaining({
          tier: 'PRO',
          hasUsedFreeTrial: true,
          trialStatus: 'CONVERTED',
        }),
      });
      expect(prismaMock.subscription.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-1' },
          create: expect.objectContaining({
            stripeCustomerId: 'cus_123',
            stripeSubscriptionId: 'sub_123',
            status: 'ACTIVE',
            amountUsd: 35, // the SystemConfig PRO price, as charged
            planType: 'MONTHLY',
          }),
        })
      );
      expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
        prismaMock,
        expect.objectContaining({
          eventType: 'TIER_UPGRADED',
          aggregateId: 'user-1',
          payload: {
            tier: 'PRO',
            provider: 'STRIPE',
            billingPeriod: 'monthly',
            priceUsd: 35,
            newTrial: false,
          },
        })
      );
    });

    it.each([
      ['has ended', () => Promise.resolve({ status: 'active' }), false],
      ['cannot be read', () => Promise.reject(new Error('away')), true],
    ])(
      'follows Stripe when the trial the checkout attached %s (D-5)',
      async (_label, answer: () => Promise<unknown>, newTrial) => {
        stripeServiceMock.getSubscription.mockImplementation(answer);

        await service.handleCheckoutCompleted({
          ...baseSession,
          metadata: { userId: 'user-1', trial: '1' },
        } as unknown as Stripe.Checkout.Session);

        expect(stripeServiceMock.getSubscription).toHaveBeenCalledWith(
          'sub_123'
        );
        expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
          prismaMock,
          expect.objectContaining({
            eventType: 'TIER_UPGRADED',
            payload: expect.objectContaining({ newTrial }),
          })
        );
      }
    );

    it('waits no longer than 5 seconds for that answer before it writes the upgrade (D-5)', async () => {
      jest.useFakeTimers();
      try {
        stripeServiceMock.getSubscription.mockImplementation(
          () => new Promise(() => undefined)
        );

        const handled = service.handleCheckoutCompleted({
          ...baseSession,
          metadata: { userId: 'user-1', trial: '1' },
        } as unknown as Stripe.Checkout.Session);

        await jest.advanceTimersByTimeAsync(4_999);
        expect(outboxServiceMock.recordInTransaction).not.toHaveBeenCalled();

        await jest.advanceTimersByTimeAsync(1);
        expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
          prismaMock,
          expect.objectContaining({
            eventType: 'TIER_UPGRADED',
            payload: expect.objectContaining({ newTrial: true }),
          })
        );
        await handled;
      } finally {
        jest.useRealTimers();
      }
    });

    it.each([
      ['attached a new trial', { trial: '1' }, true],
      ['attached none', {}, false],
      ['carries another value', { trial: 'true' }, false],
    ])(
      'tells the confirmation e-mail that the checkout %s (D-5)',
      async (_label, marker: Record<string, string>, newTrial) => {
        await service.handleCheckoutCompleted({
          ...baseSession,
          metadata: { userId: 'user-1', ...marker },
        } as unknown as Stripe.Checkout.Session);

        expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
          prismaMock,
          expect.objectContaining({
            eventType: 'TIER_UPGRADED',
            payload: expect.objectContaining({ newTrial }),
          })
        );
      }
    );

    it('carries the yearly SystemConfig price in the TIER_UPGRADED payload for a yearly checkout', async () => {
      await service.handleCheckoutCompleted({
        ...baseSession,
        metadata: { userId: 'user-1', billingPeriod: 'yearly' },
      } as unknown as Stripe.Checkout.Session);

      expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
        prismaMock,
        expect.objectContaining({
          eventType: 'TIER_UPGRADED',
          payload: expect.objectContaining({
            billingPeriod: 'yearly',
            priceUsd: 350,
          }),
        })
      );
    });

    it('records the four-month price, plan type and period for a four-month checkout (WP-A1)', async () => {
      const before = Date.now();
      await service.handleCheckoutCompleted({
        ...baseSession,
        metadata: { userId: 'user-1', billingPeriod: 'four_month' },
      } as unknown as Stripe.Checkout.Session);

      expect(prismaMock.subscription.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            amountUsd: 95,
            planType: 'FOUR_MONTH',
          }),
        })
      );
      const { create } = prismaMock.subscription.upsert.mock.calls[0]![0]! as {
        create: { expiresAt: Date };
      };
      const expected = addCalendarMonths(new Date(before), 4).getTime();
      expect(Math.abs(create.expiresAt.getTime() - expected)).toBeLessThan(
        60_000
      );
      expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
        prismaMock,
        expect.objectContaining({
          eventType: 'TIER_UPGRADED',
          payload: expect.objectContaining({
            billingPeriod: 'four_month',
            priceUsd: 95,
          }),
        })
      );
    });

    it('does nothing if userId is missing from metadata', async () => {
      await service.handleCheckoutCompleted({
        metadata: {},
        customer: 'cus_123',
        subscription: 'sub_123',
      } as unknown as Stripe.Checkout.Session);

      expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    it('reserves an affiliate code (marks USED) but does NOT credit a commission yet (commission-timing fix)', async () => {
      conversionProcessorMock.reserveAffiliateCode.mockResolvedValue({
        reserved: true,
        affiliateCodeId: 'code-1',
      });

      await service.handleCheckoutCompleted({
        ...baseSession,
        metadata: { userId: 'user-1', affiliateCode: 'AFF10' },
      } as unknown as Stripe.Checkout.Session);

      expect(conversionProcessorMock.reserveAffiliateCode).toHaveBeenCalledWith(
        { code: 'AFF10', userId: 'user-1', subscriptionId: 'sub_123' }
      );
      expect(prismaMock.subscription.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ affiliateCodeId: 'code-1' }),
        })
      );
      // The whole point of the fix: no money has been collected yet (7-day
      // trial), so no commission is credited at this stage.
      expect(
        conversionProcessorMock.creditAffiliateCommission
      ).not.toHaveBeenCalled();
      expect(outboxServiceMock.recordInTransaction).not.toHaveBeenCalledWith(
        prismaMock,
        expect.objectContaining({ eventType: 'COMMISSION_CREDITED' })
      );
    });

    it('clears a stale affiliateCodeId when re-subscribing without a code this time', async () => {
      await service.handleCheckoutCompleted(baseSession); // no affiliateCode in metadata

      expect(
        conversionProcessorMock.reserveAffiliateCode
      ).not.toHaveBeenCalled();
      expect(prismaMock.subscription.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: expect.objectContaining({ affiliateCodeId: null }),
          create: expect.objectContaining({ affiliateCodeId: null }),
        })
      );
    });

    it('does not fail the webhook if reserving the affiliate code throws', async () => {
      conversionProcessorMock.reserveAffiliateCode.mockRejectedValue(
        new Error('db blip')
      );

      await expect(
        service.handleCheckoutCompleted({
          ...baseSession,
          metadata: { userId: 'user-1', affiliateCode: 'AFF10' },
        } as unknown as Stripe.Checkout.Session)
      ).resolves.toBeUndefined();
      expect(prismaMock.subscription.upsert).toHaveBeenCalled();
    });
  });

  describe('handleSubscriptionUpdated', () => {
    it('downgrades the user to FREE when Stripe status is unpaid', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
      } as never);

      await service.handleSubscriptionUpdated({
        id: 'sub_123',
        status: 'unpaid',
        current_period_end: 1234567890,
      } as unknown as Stripe.Subscription);

      expect(prismaMock.subscription.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'sub-row-1' },
          data: expect.objectContaining({ status: 'UNPAID' }),
        })
      );
      expect(prismaMock.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { tier: 'FREE' },
      });
    });

    // Manage Subscription S2, defect B9: cancel_at_period_end follows Stripe.
    describe('cancel_at_period_end (B9)', () => {
      const row = { id: 'sub-row-1', userId: 'user-1' } as never;

      it('stores the scheduled cancellation and leaves the request details the cancel route wrote', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue(row);

        await service.handleSubscriptionUpdated({
          id: 'sub_123',
          status: 'active',
          current_period_end: 1234567890,
          cancel_at_period_end: true,
        } as unknown as Stripe.Subscription);

        const { data } = prismaMock.subscription.update.mock.calls[0]![0]!;
        expect(data).toMatchObject({ cancelAtPeriodEnd: true });
        expect(data).not.toHaveProperty('cancelRequestedAt');
        expect(data).not.toHaveProperty('cancellationReason');
        // A scheduled cancellation is still PRO until Stripe ends it.
        expect(prismaMock.user.update).not.toHaveBeenCalled();
      });

      it('clears the flag and the details of the earlier request when Stripe says it is off', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue(row);

        await service.handleSubscriptionUpdated({
          id: 'sub_123',
          status: 'active',
          current_period_end: 1234567890,
          cancel_at_period_end: false,
        } as unknown as Stripe.Subscription);

        expect(prismaMock.subscription.update).toHaveBeenCalledWith({
          where: { id: 'sub-row-1' },
          data: expect.objectContaining({
            cancelAtPeriodEnd: false,
            cancelRequestedAt: null,
            cancellationReason: null,
          }),
        });
      });

      it('reads a missing field as off, never as scheduled', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue(row);

        await service.handleSubscriptionUpdated({
          id: 'sub_123',
          status: 'active',
          current_period_end: 1234567890,
        } as unknown as Stripe.Subscription);

        expect(
          prismaMock.subscription.update.mock.calls[0]![0]!.data
        ).toMatchObject({ cancelAtPeriodEnd: false });
      });

      it('writes the flag in the same transaction as the tier, and still downgrades a subscription Stripe has ended', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue(row);

        await service.handleSubscriptionUpdated({
          id: 'sub_123',
          status: 'canceled',
          current_period_end: 1234567890,
          cancel_at_period_end: true,
        } as unknown as Stripe.Subscription);

        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        expect(prismaMock.user.update).toHaveBeenCalledWith({
          where: { id: 'user-1' },
          data: { tier: 'FREE' },
        });
      });
    });

    it('keeps the user on PRO while the subscription is past_due (B1: Stripe retry window)', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
      } as never);

      await service.handleSubscriptionUpdated({
        id: 'sub_123',
        status: 'past_due',
        current_period_end: 1234567890,
      } as unknown as Stripe.Subscription);

      expect(prismaMock.subscription.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'sub-row-1' },
          data: expect.objectContaining({ status: 'PAST_DUE' }),
        })
      );
      // The grace period: no tier write at all, so PRO stays.
      expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    // The tier rule of the Manage Subscription plan §5, driven through the
    // real handler. The same table runs against the monolith's handler in
    // __tests__/lib/stripe/webhook-handlers.test.ts.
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
        prismaMock.subscription.findFirst.mockResolvedValue({
          id: 'sub-row-1',
          userId: 'user-1',
        } as never);

        await service.handleSubscriptionUpdated({
          id: 'sub_123',
          status: stripeStatus,
          current_period_end: 1234567890,
        } as unknown as Stripe.Subscription);

        expect(prismaMock.subscription.update).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({ status: dbStatus }),
          })
        );
        if (removesPro) {
          expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: 'user-1' },
            data: { tier: 'FREE' },
          });
        } else {
          expect(prismaMock.user.update).not.toHaveBeenCalled();
        }
      }
    );

    it('never grants PRO from a subscription.updated event (invoice.payment_succeeded does)', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
      } as never);

      await service.handleSubscriptionUpdated({
        id: 'sub_123',
        status: 'active',
        current_period_end: 1234567890,
      } as unknown as Stripe.Subscription);

      expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    it('does not downgrade the user while trialing', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
      } as never);

      await service.handleSubscriptionUpdated({
        id: 'sub_123',
        status: 'trialing',
        current_period_end: 1234567890,
      } as unknown as Stripe.Subscription);

      expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    it('is a no-op when the subscription is not found locally', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue(null);

      await service.handleSubscriptionUpdated({
        id: 'sub_unknown',
        status: 'active',
        current_period_end: 1234567890,
      } as unknown as Stripe.Subscription);

      expect(prismaMock.subscription.update).not.toHaveBeenCalled();
    });

    // Manage Subscription S3, defect B9 (switch part): phase 2 of a scheduled
    // switch to monthly has started when the subscription bills monthly while
    // the row still holds the pending switch. Observed in test mode: the event
    // carries the item moving from the yearly to the monthly price, and the
    // schedule stays attached through phase 2.
    describe('a scheduled switch to monthly takes effect (B9, W5b)', () => {
      const pendingRow = (over: Record<string, unknown> = {}) =>
        ({
          id: 'sub-row-1',
          userId: 'user-1',
          pendingPlanType: 'MONTHLY',
          pendingPlanEffectiveAt: new Date('2027-10-31T00:00:00.000Z'),
          stripeScheduleId: 'sub_sched_1',
          ...over,
        }) as never;
      const subscriptionBilling = (
        interval: 'month' | 'year',
        over: Record<string, unknown> = {}
      ) =>
        ({
          id: 'sub_123',
          status: 'active',
          current_period_end: 1234567890,
          schedule: 'sub_sched_1',
          items: { data: [{ price: { recurring: { interval } } }] },
          ...over,
        }) as unknown as Stripe.Subscription;

      it('clears the three pending columns in the same write as the status, and releases the finished schedule', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue(pendingRow());

        await service.handleSubscriptionUpdated(subscriptionBilling('month'));

        expect(prismaMock.subscription.update).toHaveBeenCalledWith({
          where: { id: 'sub-row-1' },
          data: expect.objectContaining({
            status: 'ACTIVE',
            pendingPlanType: null,
            pendingPlanEffectiveAt: null,
            stripeScheduleId: null,
          }),
        });
        expect(prismaMock.subscription.update).toHaveBeenCalledTimes(1);
        expect(
          stripeServiceMock.releaseSubscriptionSchedule
        ).toHaveBeenCalledWith('sub_sched_1');
      });

      it('leaves the pending switch alone while the subscription still bills yearly (the schedule just changed, the renewal has not come)', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue(pendingRow());

        await service.handleSubscriptionUpdated(subscriptionBilling('year'));

        const { data } = prismaMock.subscription.update.mock.calls[0]![0]!;
        expect(data).not.toHaveProperty('pendingPlanType');
        expect(data).not.toHaveProperty('pendingPlanEffectiveAt');
        expect(data).not.toHaveProperty('stripeScheduleId');
        expect(
          stripeServiceMock.releaseSubscriptionSchedule
        ).not.toHaveBeenCalled();
      });

      it('a four-month item is not a monthly one: it does not end a pending switch to monthly (WP-A1)', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue(pendingRow());

        await service.handleSubscriptionUpdated(
          subscriptionBilling('month', {
            items: {
              data: [
                {
                  price: {
                    recurring: { interval: 'month', interval_count: 4 },
                  },
                },
              ],
            },
          })
        );

        const { data } = prismaMock.subscription.update.mock.calls[0]![0]!;
        expect(data).not.toHaveProperty('pendingPlanType');
        expect(
          stripeServiceMock.releaseSubscriptionSchedule
        ).not.toHaveBeenCalled();
      });

      it('does nothing about a switch when none is pending (an ordinary monthly renewal)', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue(
          pendingRow({ pendingPlanType: null, stripeScheduleId: null })
        );

        await service.handleSubscriptionUpdated(subscriptionBilling('month'));

        const { data } = prismaMock.subscription.update.mock.calls[0]![0]!;
        expect(data).not.toHaveProperty('pendingPlanType');
        expect(
          stripeServiceMock.releaseSubscriptionSchedule
        ).not.toHaveBeenCalled();
      });

      it('releases the schedule the row names when the event does not carry one', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue(pendingRow());

        await service.handleSubscriptionUpdated(
          subscriptionBilling('month', { schedule: null })
        );

        expect(
          stripeServiceMock.releaseSubscriptionSchedule
        ).toHaveBeenCalledWith('sub_sched_1');
      });

      it('reads the schedule id from an expanded schedule object too', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue(pendingRow());

        await service.handleSubscriptionUpdated(
          subscriptionBilling('month', { schedule: { id: 'sub_sched_9' } })
        );

        expect(
          stripeServiceMock.releaseSubscriptionSchedule
        ).toHaveBeenCalledWith('sub_sched_9');
      });

      it('releases nothing when there is no schedule id anywhere', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue(
          pendingRow({ stripeScheduleId: null })
        );

        await service.handleSubscriptionUpdated(
          subscriptionBilling('month', { schedule: null })
        );

        expect(
          stripeServiceMock.releaseSubscriptionSchedule
        ).not.toHaveBeenCalled();
        // ...but the pending columns are still cleared.
        expect(prismaMock.subscription.update).toHaveBeenCalledWith({
          where: { id: 'sub-row-1' },
          data: expect.objectContaining({ pendingPlanType: null }),
        });
      });

      it('a schedule that cannot be released does not fail the event: the row is already right and the cancel flow releases any schedule it finds', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue(pendingRow());
        stripeServiceMock.releaseSubscriptionSchedule.mockRejectedValue(
          new Error('Stripe is down')
        );

        await expect(
          service.handleSubscriptionUpdated(subscriptionBilling('month'))
        ).resolves.toBeUndefined();
        expect(prismaMock.subscription.update).toHaveBeenCalled();
      });

      it('never touches the tier: the user stays PRO through the switch', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue(pendingRow());

        await service.handleSubscriptionUpdated(subscriptionBilling('month'));

        expect(prismaMock.user.update).not.toHaveBeenCalled();
      });
    });

    describe('atomic write (Remediation Tier 2 §6.4, 4A-13 audit item b)', () => {
      // `unpaid` is a status that removes PRO, so it has a tier write to make
      // atomic (a `past_due` event writes none, see above).
      const unpaid = {
        id: 'sub_123',
        status: 'unpaid',
        current_period_end: 1234567890,
      } as unknown as Stripe.Subscription;

      beforeEach(() => {
        prismaMock.subscription.findFirst.mockResolvedValue({
          id: 'sub-row-1',
          userId: 'user-1',
        } as never);
      });

      it('writes the subscription and the user tier inside ONE transaction', async () => {
        await service.handleSubscriptionUpdated(unpaid);

        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
      });

      it('writes the subscription first and the downgrade second, in that transaction', async () => {
        await service.handleSubscriptionUpdated(unpaid);

        const subscriptionWrite = prismaMock.subscription.update.mock
          .invocationCallOrder[0] as number;
        const userWrite = prismaMock.user.update.mock
          .invocationCallOrder[0] as number;
        expect(subscriptionWrite).toBeLessThan(userWrite);
      });

      it('rolls the subscription change back, and rethrows, when the tier downgrade fails', async () => {
        prismaMock.user.update.mockRejectedValue(new Error('db blip'));
        // a real transaction rolls back every statement when the callback throws
        let rolledBack = false;
        prismaMock.$transaction.mockImplementation(async (cb: unknown) => {
          try {
            return await (cb as (tx: unknown) => unknown)(prismaMock);
          } catch (error) {
            rolledBack = true;
            throw error;
          }
        });

        await expect(service.handleSubscriptionUpdated(unpaid)).rejects.toThrow(
          'db blip'
        );

        expect(rolledBack).toBe(true);
      });

      it('does not open a transaction at all when the subscription is unknown', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue(null);

        await service.handleSubscriptionUpdated(unpaid);

        expect(prismaMock.$transaction).not.toHaveBeenCalled();
      });
    });
  });

  describe('handleSubscriptionDeleted', () => {
    it('downgrades the user, cancels the subscription, and emits SUBSCRIPTION_CANCELLED', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
      } as never);

      await service.handleSubscriptionDeleted({
        id: 'sub_123',
        cancel_at: null,
      } as unknown as Stripe.Subscription);

      expect(prismaMock.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: expect.objectContaining({
          tier: 'FREE',
          trialStatus: 'CANCELLED',
        }),
      });
      // Recurring-commission follow-up: affiliateCodeId explicitly cleared
      // so no further renewal can credit commission after cancellation.
      expect(prismaMock.subscription.update).toHaveBeenCalledWith({
        where: { id: 'sub-row-1' },
        data: { status: 'CANCELED', affiliateCodeId: null },
      });
      expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
        prismaMock,
        expect.objectContaining({ eventType: 'SUBSCRIPTION_CANCELLED' })
      );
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
      prismaMock.subscription.findFirst.mockImplementation((async (args: {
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

      await service.handleInvoiceSucceeded(invoice);
      await service.handleInvoiceFailed(invoice);

      expect(prismaMock.subscription.update).not.toHaveBeenCalled();
      expect(prismaMock.user.update).not.toHaveBeenCalled();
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

          await service.handleInvoiceSucceeded(noSubscription);
          await service.handleInvoiceFailed(noSubscription);

          expect(prismaMock.subscription.update).not.toHaveBeenCalled();
          expect(prismaMock.user.update).not.toHaveBeenCalled();
          expect(outboxServiceMock.recordInTransaction).not.toHaveBeenCalled();
        }
      );

      it.each(['BANK_TRANSFER', 'REMITTANCE_AGENT'])(
        'leaves a %s pass that ran out, but is not downgraded yet, untouched',
        async (billingProvider) => {
          sharesCustomer(pass(billingProvider, { expiresAt: ranOut }));

          await service.handleInvoiceSucceeded(invoice);
          await service.handleInvoiceFailed(invoice);

          expect(prismaMock.subscription.update).not.toHaveBeenCalled();
          expect(prismaMock.user.update).not.toHaveBeenCalled();
          expect(outboxServiceMock.recordInTransaction).not.toHaveBeenCalled();
        }
      );

      it('leaves a running remittance pass untouched when the invoice names another subscription', async () => {
        sharesCustomer(pass('REMITTANCE_AGENT', {}));

        await service.handleInvoiceSucceeded(invoice);
        await service.handleInvoiceFailed(invoice);

        expect(prismaMock.subscription.update).not.toHaveBeenCalled();
      });

      it('refuses an invoice with no subscription on a closed pass too', async () => {
        sharesCustomer(
          pass('REMITTANCE_AGENT', { status: 'CANCELED', expiresAt: ranOut })
        );

        await service.handleInvoiceSucceeded(noSubscription);

        expect(prismaMock.subscription.update).not.toHaveBeenCalled();
      });

      it('still applies to a closed pass: a returning customer whose first invoice arrives first', async () => {
        sharesCustomer(
          pass('REMITTANCE_AGENT', { status: 'CANCELED', expiresAt: ranOut })
        );

        await service.handleInvoiceSucceeded(invoice);

        expect(prismaMock.subscription.update).toHaveBeenCalledTimes(1);
      });

      it('does not refuse a card row over an invoice with no subscription', async () => {
        sharesCustomer({
          status: 'ACTIVE',
          stripeSubscriptionId: 'sub_kept',
          expiresAt: ahead,
        });

        await service.handleInvoiceSucceeded(noSubscription);

        expect(prismaMock.subscription.update).toHaveBeenCalledTimes(1);
      });
    });

    it('still applies to a dead card row: a returning customer whose first invoice arrives first', async () => {
      sharesCustomer({
        status: 'CANCELED',
        stripeSubscriptionId: 'sub_old',
        expiresAt: ahead,
      });

      await service.handleInvoiceSucceeded(invoice);

      expect(prismaMock.subscription.update).toHaveBeenCalledTimes(1);
    });
  });

  describe('handleInvoiceFailed', () => {
    const failedInvoice = {
      customer: 'cus_123',
      last_finalization_error: { message: 'card_declined' },
    } as unknown as Stripe.Invoice;

    it("marks the subscription PAST_DUE and emits PAYMENT_FAILED with the subscriber's own price and period", async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
        planType: 'MONTHLY',
        amountUsd: 29,
      } as never);

      await service.handleInvoiceFailed(failedInvoice);

      expect(prismaMock.subscription.update).toHaveBeenCalledWith({
        where: { id: 'sub-row-1' },
        data: { status: 'PAST_DUE' },
      });
      expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
        prismaMock,
        expect.objectContaining({
          eventType: 'PAYMENT_FAILED',
          payload: {
            provider: 'STRIPE',
            failureReason: 'card_declined',
            billingPeriod: 'monthly',
            priceUsd: 29,
            monthlyAtRisk: false,
          },
        })
      );
    });

    describe.each(['RESELLER_CODE', 'RESELLER_COMP'])(
      'a %s row with a leftover stripeCustomerId (H-12)',
      (billingProvider) => {
        it('emits no PAYMENT_FAILED (so no price can leave) and is never moved to PAST_DUE', async () => {
          prismaMock.subscription.findFirst.mockResolvedValue({
            id: 'sub-row-1',
            userId: 'user-1',
            stripeCustomerId: 'cus_123',
            stripeSubscriptionId: null,
            billingProvider,
            planType: 'MONTHLY',
            amountUsd: 0,
          } as never);

          await service.handleInvoiceFailed(failedInvoice);

          expect(prismaMock.subscription.update).not.toHaveBeenCalled();
          expect(outboxServiceMock.recordInTransaction).not.toHaveBeenCalled();
        });

        it('is still skipped when the invoice names a Stripe subscription that no row holds', async () => {
          prismaMock.subscription.findFirst
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce({
              id: 'sub-row-1',
              userId: 'user-1',
              stripeCustomerId: 'cus_123',
              stripeSubscriptionId: null,
              billingProvider,
              amountUsd: 0,
            } as never);

          await service.handleInvoiceFailed({
            ...failedInvoice,
            subscription: 'sub_gone',
          } as unknown as Stripe.Invoice);

          expect(prismaMock.subscription.findFirst).toHaveBeenNthCalledWith(1, {
            where: { stripeSubscriptionId: 'sub_gone' },
          });
          expect(prismaMock.subscription.update).not.toHaveBeenCalled();
          expect(outboxServiceMock.recordInTransaction).not.toHaveBeenCalled();
        });
      }
    );

    it('resolves by the invoice subscription id first', async () => {
      prismaMock.subscription.findFirst.mockResolvedValueOnce({
        id: 'sub-row-1',
        userId: 'user-1',
        stripeSubscriptionId: 'sub_live',
        planType: 'MONTHLY',
        amountUsd: 29,
      } as never);

      await service.handleInvoiceFailed({
        ...failedInvoice,
        subscription: 'sub_live',
      } as unknown as Stripe.Invoice);

      expect(prismaMock.subscription.findFirst).toHaveBeenCalledTimes(1);
      expect(prismaMock.subscription.findFirst).toHaveBeenCalledWith({
        where: { stripeSubscriptionId: 'sub_live' },
      });
      expect(prismaMock.subscription.update).toHaveBeenCalledWith({
        where: { id: 'sub-row-1' },
        data: { status: 'PAST_DUE' },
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
        prismaMock.subscription.findFirst.mockResolvedValue({
          id: 'sub-row-1',
          userId: 'user-1',
          planType: 'MONTHLY',
          amountUsd: 29,
          stripeSubscriptionId: 'sub_123',
          ...row,
        } as never);

        await service.handleInvoiceFailed(failedInvoice);

        return outboxServiceMock.recordInTransaction.mock.calls[0]?.[1].payload
          .monthlyAtRisk;
      }

      it('marks a monthly Stripe subscriber', async () => {
        expect(await monthlyAtRisk('true', {})).toBe(true);
      });

      it('does not mark one while monthly is still sold', async () => {
        expect(await monthlyAtRisk(undefined, {})).toBe(false);
      });

      it.each(['YEARLY', 'FOUR_MONTH'])(
        'does not mark a %s subscriber',
        async (planType) => {
          expect(await monthlyAtRisk('true', { planType })).toBe(false);
        }
      );

      it('does not mark a row with no Stripe subscription', async () => {
        expect(
          await monthlyAtRisk('true', { stripeSubscriptionId: null })
        ).toBe(false);
      });
    });

    it('reports a four-month subscriber as four_month, at the amount stored on the subscription (WP-A1)', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
        planType: 'FOUR_MONTH',
        amountUsd: 95,
      } as never);

      await service.handleInvoiceFailed(failedInvoice);

      expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
        prismaMock,
        expect.objectContaining({
          eventType: 'PAYMENT_FAILED',
          payload: expect.objectContaining({
            billingPeriod: 'four_month',
            priceUsd: 95,
          }),
        })
      );
    });

    it('reports a yearly subscriber as yearly, at the amount stored on the subscription', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
        planType: 'YEARLY',
        amountUsd: 290,
      } as never);

      await service.handleInvoiceFailed(failedInvoice);

      expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
        prismaMock,
        expect.objectContaining({
          payload: expect.objectContaining({
            billingPeriod: 'yearly',
            priceUsd: 290,
          }),
        })
      );
    });

    it('falls back to the SystemConfig price of the plan when the subscription has no amount', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
        planType: 'YEARLY',
        amountUsd: 0,
      } as never);

      await service.handleInvoiceFailed(failedInvoice);

      expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
        prismaMock,
        expect.objectContaining({
          payload: expect.objectContaining({
            billingPeriod: 'yearly',
            priceUsd: 350,
          }),
        })
      );
    });
  });

  describe('handleInvoiceSucceeded', () => {
    it('skips $0 invoices (trial period)', async () => {
      await service.handleInvoiceSucceeded({
        id: 'inv_trial',
        customer: 'cus_123',
        amount_paid: 0,
        currency: 'usd',
      } as unknown as Stripe.Invoice);

      expect(prismaMock.subscription.update).not.toHaveBeenCalled();
      // no PAYMENT_SUCCEEDED, so a free trial can never read as a Subscribe
      expect(outboxServiceMock.recordInTransaction).not.toHaveBeenCalled();
    });

    const baseInvoice = {
      id: 'inv_123',
      customer: 'cus_123',
      total: 2900,
      tax: 0,
      currency: 'usd',
      customer_address: { country: 'US' },
      customer_tax_ids: [],
      lines: { data: [{ tax_rates: [] }] },
      status_transitions: { paid_at: 1735689600 },
    };

    /** An invoice line carrying its Stripe Price (amount in cents). */
    const priceLine = (unitAmount: number, interval: 'month' | 'year') => ({
      data: [
        {
          tax_rates: [],
          price: {
            currency: 'usd',
            unit_amount: unitAmount,
            recurring: { interval },
          },
        },
      ],
    });

    describe.each(['RESELLER_CODE', 'RESELLER_COMP'])(
      'a %s row with a leftover stripeCustomerId (H-12)',
      (billingProvider) => {
        it('is never overwritten by a paid Stripe invoice and emits no PAYMENT_SUCCEEDED', async () => {
          prismaMock.subscription.findFirst.mockResolvedValue({
            id: 'sub-row-1',
            userId: 'user-1',
            stripeCustomerId: 'cus_123',
            stripeSubscriptionId: null,
            billingProvider,
            planType: 'MONTHLY',
            amountUsd: 0,
          } as never);

          await service.handleInvoiceSucceeded({
            ...baseInvoice,
            amount_paid: 2900,
            lines: priceLine(2900, 'month'),
          } as unknown as Stripe.Invoice);

          expect(prismaMock.subscription.update).not.toHaveBeenCalled();
          expect(prismaMock.user.update).not.toHaveBeenCalled();
          expect(prismaMock.invoice.upsert).not.toHaveBeenCalled();
          expect(outboxServiceMock.recordInTransaction).not.toHaveBeenCalled();
        });
      }
    );

    it('renews monthly and emits PAYMENT_SUCCEEDED for a $29 invoice', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
      } as never);

      await service.handleInvoiceSucceeded({
        ...baseInvoice,
        amount_paid: 2900,
        lines: priceLine(2900, 'month'),
      } as unknown as Stripe.Invoice);

      expect(prismaMock.subscription.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'sub-row-1' },
          data: expect.objectContaining({
            status: 'ACTIVE',
            planType: 'MONTHLY',
            amountUsd: 29,
          }),
        })
      );
      expect(prismaMock.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { tier: 'PRO' },
      });
      expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
        prismaMock,
        {
          aggregateType: 'User',
          aggregateId: 'user-1',
          eventType: 'PAYMENT_SUCCEEDED',
          payload: {
            provider: 'STRIPE',
            amountPaidUsd: 29,
            nextBillingDate: expect.any(String),
            // what operation-service needs to report the first paid invoice
            invoiceId: 'inv_123',
            currency: 'USD',
          },
        }
      );
    });

    it('keeps a high monthly price monthly (once "paid >= $280 means yearly")', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
      } as never);

      await service.handleInvoiceSucceeded({
        ...baseInvoice,
        total: 30000,
        amount_paid: 30000,
        lines: priceLine(30000, 'month'),
      } as unknown as Stripe.Invoice);

      expect(prismaMock.subscription.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            planType: 'MONTHLY',
            amountUsd: 300,
          }),
        })
      );
    });

    it('renews as FOUR_MONTH when the invoice line bills every 4 months, expiring four calendar months out (WP-A1)', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
      } as never);

      const before = Date.now();
      await service.handleInvoiceSucceeded({
        ...baseInvoice,
        total: 9500,
        amount_paid: 9500,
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
      } as unknown as Stripe.Invoice);

      const { data } = prismaMock.subscription.update.mock.calls[0]![0]! as {
        data: { planType: string; amountUsd: number; expiresAt: Date };
      };
      expect(data).toMatchObject({ planType: 'FOUR_MONTH', amountUsd: 95 });
      const expected = addCalendarMonths(new Date(before), 4).getTime();
      expect(Math.abs(data.expiresAt.getTime() - expected)).toBeLessThan(
        60_000
      );
    });

    it('keeps the stored plan type, and its period, when the invoice line is not a PRO cadence (WP-A1)', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
        planType: 'FOUR_MONTH',
      } as never);

      await service.handleInvoiceSucceeded({
        ...baseInvoice,
        amount_paid: 9500,
      } as unknown as Stripe.Invoice);

      const { data } = prismaMock.subscription.update.mock.calls[0]![0]! as {
        data: { planType: string; expiresAt: Date };
      };
      expect(data.planType).toBe('FOUR_MONTH');
      const expected = addCalendarMonths(new Date(), 4).getTime();
      expect(Math.abs(data.expiresAt.getTime() - expected)).toBeLessThan(
        60_000
      );
    });

    it('hands a four-month invoice to the commission service as four_month, with a four-month fallback for a four-month row (WP-A1)', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
        stripeSubscriptionId: 'sub_123',
        affiliateCodeId: 'code-1',
        planType: 'FOUR_MONTH',
      } as never);

      await service.handleInvoiceSucceeded({
        ...baseInvoice,
        total: 9500,
        amount_paid: 9500,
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
      } as unknown as Stripe.Invoice);

      expect(
        conversionProcessorMock.creditAffiliateCommission
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          interval: 'four_month',
          grossRevenueUsd: 95,
          fallbackPriorMonths: 4,
        })
      );
    });

    it('renews yearly when the invoice line bills per year', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
      } as never);

      await service.handleInvoiceSucceeded({
        ...baseInvoice,
        total: 29000,
        amount_paid: 29000,
        lines: priceLine(29000, 'year'),
      } as unknown as Stripe.Invoice);

      expect(prismaMock.subscription.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            planType: 'YEARLY',
            amountUsd: 290,
          }),
        })
      );
    });

    it('upserts the invoice tax breakdown keyed on stripeInvoiceId (davintrade-vat-stack)', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
      } as never);

      await service.handleInvoiceSucceeded({
        ...baseInvoice,
        amount_paid: 2900,
      } as unknown as Stripe.Invoice);

      expect(prismaMock.invoice.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { stripeInvoiceId: 'inv_123' },
          create: expect.objectContaining({
            userId: 'user-1',
            subscriptionId: 'sub-row-1',
            stripeInvoiceId: 'inv_123',
            stripeCustomerId: 'cus_123',
            amountTotal: 29,
            taxAmount: 0,
            taxRate: 0,
            currency: 'USD',
            taxCountry: 'US',
            reverseCharge: false,
          }),
        })
      );
    });

    it('marks reverseCharge for a validated EU VAT ID with 0% tax applied', async () => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
      } as never);

      await service.handleInvoiceSucceeded({
        ...baseInvoice,
        amount_paid: 2900,
        customer_address: { country: 'DE' },
        customer_tax_ids: [{ type: 'eu_vat', value: 'DE123456789' }],
      } as unknown as Stripe.Invoice);

      expect(prismaMock.invoice.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            taxCountry: 'DE',
            customerTaxId: 'DE123456789',
            reverseCharge: true,
          }),
        })
      );
    });

    describe('affiliate commission crediting (commission-timing fix + recurring-commission follow-up)', () => {
      // Decision E4: the cap counts months of lifetime covered, so the webhook
      // gives the commission service a way to ask Stripe what each earlier
      // invoice covered, and the plan the row had before this invoice as the
      // fallback.
      describe('months of lifetime (E4)', () => {
        const row = (over: Record<string, unknown> = {}) =>
          ({
            id: 'sub-row-1',
            userId: 'user-1',
            stripeSubscriptionId: 'sub_123',
            affiliateCodeId: 'code-1',
            planType: 'MONTHLY',
            ...over,
          }) as never;

        it('hands over a lookup that asks Stripe for the subscription’s own invoices, and runs it only when called', async () => {
          prismaMock.subscription.findFirst.mockResolvedValue(row());
          stripeServiceMock.getInvoiceMonthsById.mockResolvedValue({
            inv_1: 1,
            inv_2: 12,
          });

          await service.handleInvoiceSucceeded({
            ...baseInvoice,
            amount_paid: 2900,
          } as unknown as Stripe.Invoice);

          expect(stripeServiceMock.getInvoiceMonthsById).not.toHaveBeenCalled();
          const input =
            conversionProcessorMock.creditAffiliateCommission.mock
              .calls[0]![0]!;
          await expect(input.resolvePriorInvoiceMonths()).resolves.toEqual({
            inv_1: 1,
            inv_2: 12,
          });
          expect(stripeServiceMock.getInvoiceMonthsById).toHaveBeenCalledWith(
            'sub_123'
          );
        });

        it('falls back to the plan the row had BEFORE this invoice: a monthly row paid by a yearly upgrade invoice counts earlier invoices as 1 month', async () => {
          prismaMock.subscription.findFirst.mockResolvedValue(
            row({ planType: 'MONTHLY' })
          );

          await service.handleInvoiceSucceeded({
            ...baseInvoice,
            amount_paid: 27035,
            lines: priceLine(29000, 'year'),
          } as unknown as Stripe.Invoice);

          expect(
            conversionProcessorMock.creditAffiliateCommission
          ).toHaveBeenCalledWith(
            expect.objectContaining({
              interval: 'year',
              grossRevenueUsd: 270.35,
              fallbackPriorMonths: 1,
            })
          );
        });

        it('...and a yearly row paid by a monthly invoice (after the switch) counts earlier invoices as 12 months', async () => {
          prismaMock.subscription.findFirst.mockResolvedValue(
            row({ planType: 'YEARLY' })
          );

          await service.handleInvoiceSucceeded({
            ...baseInvoice,
            amount_paid: 2900,
          } as unknown as Stripe.Invoice);

          expect(
            conversionProcessorMock.creditAffiliateCommission
          ).toHaveBeenCalledWith(
            expect.objectContaining({
              interval: 'month',
              fallbackPriorMonths: 12,
            })
          );
        });

        it('the upgrade invoice is recorded as YEARLY at the yearly price even when its credit line comes first (B8)', async () => {
          prismaMock.subscription.findFirst.mockResolvedValue(row());
          const creditThenYearly = [
            {
              type: 'invoiceitem',
              proration: true,
              amount: -1965,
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
              price: {
                currency: 'usd',
                unit_amount: 29000,
                recurring: { interval: 'year' },
              },
            },
          ];

          await service.handleInvoiceSucceeded({
            ...baseInvoice,
            amount_paid: 27035,
            lines: { data: creditThenYearly },
          } as unknown as Stripe.Invoice);

          expect(prismaMock.subscription.update).toHaveBeenCalledWith({
            where: { id: 'sub-row-1' },
            data: expect.objectContaining({
              planType: 'YEARLY',
              amountUsd: 290,
            }),
          });
          expect(
            conversionProcessorMock.creditAffiliateCommission
          ).toHaveBeenCalledWith(
            expect.objectContaining({
              interval: 'year',
              grossRevenueUsd: 270.35,
            })
          );
        });
      });
      it('credits the commission but leaves the attribution in place when the cap has not been reached', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue({
          id: 'sub-row-1',
          userId: 'user-1',
          stripeSubscriptionId: 'sub_123',
          affiliateCodeId: 'code-1',
        } as never);
        conversionProcessorMock.creditAffiliateCommission.mockResolvedValue({
          processed: true,
          commissionId: 'comm-1',
          commissionAmount: 5.8,
          affiliateUserId: 'affiliate-user-1',
          code: 'AFF10',
          totalEarnings: 123.45,
          capReached: false,
        });

        await service.handleInvoiceSucceeded({
          ...baseInvoice,
          amount_paid: 2900,
        } as unknown as Stripe.Invoice);

        expect(
          conversionProcessorMock.creditAffiliateCommission
        ).toHaveBeenCalledWith({
          affiliateCodeId: 'code-1',
          userId: 'user-1',
          subscriptionId: 'sub_123',
          grossRevenueUsd: 29,
          stripeInvoiceId: 'inv_123',
          interval: 'month',
          resolvePriorInvoiceMonths: expect.any(Function),
          fallbackPriorMonths: 1,
        });
        expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
          prismaMock,
          expect.objectContaining({
            eventType: 'COMMISSION_CREDITED',
            // The affiliate who earned the commission, NOT the paying
            // subscriber ('user-1' above).
            aggregateId: 'affiliate-user-1',
            payload: expect.objectContaining({
              commissionId: 'comm-1',
              commissionAmount: 5.8,
              totalEarnings: 123.45,
              code: 'AFF10',
              provider: 'STRIPE',
            }),
          })
        );
        // NOT cleared -- the cap hasn't been reached, so the next renewal
        // must still see affiliateCodeId to keep crediting.
        expect(prismaMock.subscription.update).not.toHaveBeenCalledWith({
          where: { id: 'sub-row-1' },
          data: { affiliateCodeId: null },
        });
      });

      it('passes the annual interval so the cap is 2 annual invoices (24 months)', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue({
          id: 'sub-row-1',
          userId: 'user-1',
          stripeSubscriptionId: 'sub_123',
          affiliateCodeId: 'code-1',
        } as never);

        await service.handleInvoiceSucceeded({
          ...baseInvoice,
          amount_paid: 29000,
          lines: priceLine(29000, 'year'),
        } as unknown as Stripe.Invoice);

        expect(
          conversionProcessorMock.creditAffiliateCommission
        ).toHaveBeenCalledWith(
          expect.objectContaining({ grossRevenueUsd: 290, interval: 'year' })
        );
      });

      it('clears the attribution once creditAffiliateCommission reports capReached', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue({
          id: 'sub-row-1',
          userId: 'user-1',
          stripeSubscriptionId: 'sub_123',
          affiliateCodeId: 'code-1',
        } as never);
        conversionProcessorMock.creditAffiliateCommission.mockResolvedValue({
          processed: true,
          commissionId: 'comm-24',
          commissionAmount: 5.8,
          affiliateUserId: 'affiliate-user-1',
          code: 'AFF10',
          totalEarnings: 200,
          capReached: true,
        });

        await service.handleInvoiceSucceeded({
          ...baseInvoice,
          amount_paid: 2900,
        } as unknown as Stripe.Invoice);

        expect(prismaMock.subscription.update).toHaveBeenCalledWith({
          where: { id: 'sub-row-1' },
          data: { affiliateCodeId: null },
        });
      });

      it('clears the attribution when not processed but capReached (cap already hit on a prior cycle)', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue({
          id: 'sub-row-1',
          userId: 'user-1',
          stripeSubscriptionId: 'sub_123',
          affiliateCodeId: 'code-1',
        } as never);
        conversionProcessorMock.creditAffiliateCommission.mockResolvedValue({
          processed: false,
          reason: 'CAP_REACHED',
          capReached: true,
        });

        await service.handleInvoiceSucceeded({
          ...baseInvoice,
          amount_paid: 2900,
        } as unknown as Stripe.Invoice);

        expect(outboxServiceMock.recordInTransaction).not.toHaveBeenCalledWith(
          prismaMock,
          expect.objectContaining({ eventType: 'COMMISSION_CREDITED' })
        );
        expect(prismaMock.subscription.update).toHaveBeenCalledWith({
          where: { id: 'sub-row-1' },
          data: { affiliateCodeId: null },
        });
      });

      it('does not credit anything when the subscription has no pending affiliate attribution', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue({
          id: 'sub-row-1',
          userId: 'user-1',
        } as never); // no affiliateCodeId

        await service.handleInvoiceSucceeded({
          ...baseInvoice,
          amount_paid: 2900,
        } as unknown as Stripe.Invoice);

        expect(
          conversionProcessorMock.creditAffiliateCommission
        ).not.toHaveBeenCalled();
      });

      it('does not fail invoice processing if commission crediting throws', async () => {
        prismaMock.subscription.findFirst.mockResolvedValue({
          id: 'sub-row-1',
          userId: 'user-1',
          affiliateCodeId: 'code-1',
        } as never);
        conversionProcessorMock.creditAffiliateCommission.mockRejectedValue(
          new Error('db blip')
        );

        await expect(
          service.handleInvoiceSucceeded({
            ...baseInvoice,
            amount_paid: 2900,
          } as unknown as Stripe.Invoice)
        ).resolves.toBeUndefined();
        // The subscription renewal itself must still have gone through.
        expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
          prismaMock,
          expect.objectContaining({ eventType: 'PAYMENT_SUCCEEDED' })
        );
      });
    });
  });

  describe('handleChargeRefunded / handleChargeDisputeCreated (commission clawback)', () => {
    const mockCommission = {
      id: 'commission-1',
      affiliateProfileId: 'aff-1',
      affiliateCodeId: 'code-1',
      userId: 'user-1',
      subscriptionId: 'sub_123',
      grossRevenue: 29,
      discountAmount: 5.8,
      netRevenue: 23.2,
      commissionAmount: 5.8,
      status: 'PENDING',
    };

    beforeEach(() => {
      prismaMock.subscription.findFirst.mockResolvedValue({
        id: 'sub-row-1',
        userId: 'user-1',
        stripeSubscriptionId: 'sub_123',
      } as never);
      // Tier 2 §6.1: the cancel is a conditional update; count 1 = this delivery won it.
      prismaMock.commission.updateMany.mockResolvedValue({ count: 1 });
    });

    const cancelWhere = {
      id: 'commission-1',
      status: { in: ['PENDING', 'APPROVED'] },
    };

    it('cancels a PENDING commission and reverses the affiliate profile stats on refund', async () => {
      prismaMock.commission.findFirst.mockResolvedValue(
        mockCommission as never
      );

      await service.handleChargeRefunded({
        customer: 'cus_123',
      } as unknown as Stripe.Charge);

      expect(prismaMock.commission.updateMany).toHaveBeenCalledWith({
        where: cancelWhere,
        data: { status: 'CANCELLED', cancelledAt: expect.any(Date) },
      });
      expect(prismaMock.affiliateProfile.update).toHaveBeenCalledWith({
        where: { id: 'aff-1' },
        data: {
          totalCodesUsed: { decrement: 1 },
          totalEarnings: { decrement: 5.8 },
          pendingCommissions: { decrement: 5.8 },
        },
      });
    });

    it('recurring-commission follow-up: targets the exact commission cycle tied to the refunded invoice', async () => {
      prismaMock.commission.findFirst.mockResolvedValue(
        mockCommission as never
      );

      await service.handleChargeRefunded({
        customer: 'cus_123',
        invoice: 'inv_5',
      } as unknown as Stripe.Charge);

      expect(prismaMock.commission.findFirst).toHaveBeenCalledWith({
        where: { subscriptionId: 'sub_123', stripeInvoiceId: 'inv_5' },
      });
    });

    it('also cancels an APPROVED (not yet disbursed) commission', async () => {
      prismaMock.commission.findFirst.mockResolvedValue({
        ...mockCommission,
        status: 'APPROVED',
      } as never);

      await service.handleChargeRefunded({
        customer: 'cus_123',
      } as unknown as Stripe.Charge);

      expect(prismaMock.commission.updateMany).toHaveBeenCalledWith({
        where: cancelWhere,
        data: { status: 'CANCELLED', cancelledAt: expect.any(Date) },
      });
    });

    it('does NOT flip an already-PAID commission -- instead creates a negative clawback row netted against the next payout', async () => {
      prismaMock.commission.findFirst.mockResolvedValue({
        ...mockCommission,
        status: 'PAID',
      } as never);
      prismaMock.commission.create.mockResolvedValue({
        id: 'commission-clawback-1',
      } as never);

      await service.handleChargeRefunded({
        customer: 'cus_123',
      } as unknown as Stripe.Charge);

      // The original PAID row is never touched -- money already left, so
      // it can't be silently flipped back.
      expect(prismaMock.commission.update).not.toHaveBeenCalled();
      expect(prismaMock.commission.updateMany).not.toHaveBeenCalled();

      // Instead, a new negative-amount row is created, referencing the
      // original via clawbackOfCommissionId, immediately APPROVED (a
      // correction, not a new earning -- no trial-safety hold needed).
      expect(prismaMock.commission.create).toHaveBeenCalledWith({
        data: {
          affiliateProfileId: 'aff-1',
          affiliateCodeId: 'code-1',
          userId: 'user-1',
          subscriptionId: 'sub_123',
          grossRevenue: -29,
          discountAmount: -5.8,
          netRevenue: -23.2,
          commissionAmount: -5.8,
          status: 'APPROVED',
          approvedAt: expect.any(Date),
          clawbackOfCommissionId: 'commission-1',
        },
      });

      expect(prismaMock.affiliateProfile.update).toHaveBeenCalledWith({
        where: { id: 'aff-1' },
        data: {
          totalEarnings: { decrement: 5.8 },
          pendingCommissions: { decrement: 5.8 },
        },
      });
    });

    it('is idempotent: no-ops on an already-CANCELLED commission', async () => {
      prismaMock.commission.findFirst.mockResolvedValue({
        ...mockCommission,
        status: 'CANCELLED',
      } as never);

      await service.handleChargeRefunded({
        customer: 'cus_123',
      } as unknown as Stripe.Charge);

      expect(prismaMock.commission.update).not.toHaveBeenCalled();
      expect(prismaMock.commission.updateMany).not.toHaveBeenCalled();
    });

    it('no-ops when the refund has no associated affiliate commission at all', async () => {
      prismaMock.commission.findFirst.mockResolvedValue(null);

      await service.handleChargeRefunded({
        customer: 'cus_123',
      } as unknown as Stripe.Charge);

      expect(prismaMock.commission.update).not.toHaveBeenCalled();
      expect(prismaMock.commission.updateMany).not.toHaveBeenCalled();
    });

    describe('redelivery and dual delivery (Remediation Tier 2 §6.1)', () => {
      it('reverses the affiliate counters only once when a second delivery finds the commission already cancelled', async () => {
        prismaMock.commission.findFirst.mockResolvedValue(
          mockCommission as never
        );
        // The other delivery already changed the row: this one's conditional update matches nothing.
        prismaMock.commission.updateMany.mockResolvedValue({ count: 0 });

        await expect(
          service.handleChargeRefunded({
            customer: 'cus_123',
          } as unknown as Stripe.Charge)
        ).resolves.toBeUndefined();

        expect(prismaMock.commission.updateMany).toHaveBeenCalledTimes(1);
        expect(prismaMock.affiliateProfile.update).not.toHaveBeenCalled();
      });

      it('cancels and reverses inside ONE transaction, so a failed reversal rolls the cancellation back', async () => {
        prismaMock.commission.findFirst.mockResolvedValue(
          mockCommission as never
        );
        prismaMock.affiliateProfile.update.mockRejectedValue(
          new Error('db blip')
        );
        // A real transaction rolls the first statement back when the callback throws.
        let rolledBack = false;
        prismaMock.$transaction.mockImplementation(async (cb: unknown) => {
          try {
            return await (cb as (tx: unknown) => unknown)(prismaMock);
          } catch (error) {
            rolledBack = true;
            throw error;
          }
        });

        await service.handleChargeRefunded({
          customer: 'cus_123',
        } as unknown as Stripe.Charge);

        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        expect(prismaMock.commission.updateMany).toHaveBeenCalledTimes(1);
        expect(rolledBack).toBe(true);
      });

      it('writes no second clawback row, and deducts nothing again, when the clawback already exists (unique violation)', async () => {
        prismaMock.commission.findFirst.mockResolvedValue({
          ...mockCommission,
          status: 'PAID',
        } as never);
        prismaMock.commission.create.mockRejectedValue(
          Object.assign(new Error('Unique constraint failed'), {
            code: 'P2002',
          })
        );

        await expect(
          service.handleChargeRefunded({
            customer: 'cus_123',
          } as unknown as Stripe.Charge)
        ).resolves.toBeUndefined();

        expect(prismaMock.commission.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.affiliateProfile.update).not.toHaveBeenCalled();
      });

      it('still swallows any other database error while writing the clawback, and deducts nothing', async () => {
        prismaMock.commission.findFirst.mockResolvedValue({
          ...mockCommission,
          status: 'PAID',
        } as never);
        prismaMock.commission.create.mockRejectedValue(new Error('db blip'));

        await expect(
          service.handleChargeRefunded({
            customer: 'cus_123',
          } as unknown as Stripe.Charge)
        ).resolves.toBeUndefined();
        expect(prismaMock.affiliateProfile.update).not.toHaveBeenCalled();
      });
    });

    it('no-ops when there is no customer id on the charge', async () => {
      await service.handleChargeRefunded({
        customer: null,
      } as unknown as Stripe.Charge);

      expect(prismaMock.subscription.findFirst).not.toHaveBeenCalled();
    });

    it('does not throw if the database errors mid-clawback', async () => {
      prismaMock.commission.findFirst.mockRejectedValue(new Error('db blip'));

      await expect(
        service.handleChargeRefunded({
          customer: 'cus_123',
        } as unknown as Stripe.Charge)
      ).resolves.toBeUndefined();
    });

    it('resolves the charge from the dispute payload via StripeService, then applies the same clawback', async () => {
      prismaMock.commission.findFirst.mockResolvedValue(
        mockCommission as never
      );
      stripeServiceMock.retrieveCharge.mockResolvedValue({
        customer: 'cus_123',
      });

      await service.handleChargeDisputeCreated({
        charge: 'ch_123',
      } as unknown as Stripe.Dispute);

      expect(stripeServiceMock.retrieveCharge).toHaveBeenCalledWith('ch_123');
      expect(prismaMock.commission.updateMany).toHaveBeenCalledWith({
        where: cancelWhere,
        data: { status: 'CANCELLED', cancelledAt: expect.any(Date) },
      });
    });

    it('does not throw if resolving the disputed charge fails', async () => {
      stripeServiceMock.retrieveCharge.mockRejectedValue(
        new Error('stripe api down')
      );

      await expect(
        service.handleChargeDisputeCreated({
          charge: 'ch_123',
        } as unknown as Stripe.Dispute)
      ).resolves.toBeUndefined();
      expect(prismaMock.commission.findFirst).not.toHaveBeenCalled();
    });
  });
  describe('reseller wholesale payments (H-18)', () => {
    const wholesale = {
      id: 'cs_whl_1',
      mode: 'payment',
      metadata: { kind: 'reseller_wholesale', settlementId: 'set_1' },
    } as unknown as Stripe.Checkout.Session;

    it('hands a wholesale session to the reseller service BEFORE the userId guard, and writes nothing else', async () => {
      await service.handleCheckoutCompleted(wholesale);

      expect(
        resellerMock.handleWholesaleCheckoutCompleted
      ).toHaveBeenCalledWith(wholesale);
      expect(prismaMock.subscription.upsert).not.toHaveBeenCalled();
      expect(prismaMock.user.update).not.toHaveBeenCalled();
    });

    it('lets a failed wholesale confirm propagate, so the critical event answers 5xx and Stripe retries', async () => {
      resellerMock.handleWholesaleCheckoutCompleted.mockRejectedValueOnce(
        new Error('db down')
      );

      await expect(service.handleCheckoutCompleted(wholesale)).rejects.toThrow(
        'db down'
      );
    });

    it('does not route an ordinary subscription session to the reseller service', async () => {
      await service.handleCheckoutCompleted({
        metadata: { userId: 'user-1' },
        customer: 'cus_123',
        subscription: 'sub_123',
      } as unknown as Stripe.Checkout.Session);

      expect(
        resellerMock.handleWholesaleCheckoutCompleted
      ).not.toHaveBeenCalled();
    });

    it('applies a full refund to the settlement that owns the PaymentIntent and skips the customer clawback', async () => {
      resellerMock.applyStripeReversal.mockResolvedValueOnce(true);

      await service.handleChargeRefunded({
        id: 'ch_1',
        payment_intent: 'pi_1',
        refunded: true,
        customer: 'cus_1',
      } as unknown as Stripe.Charge);

      expect(resellerMock.applyStripeReversal).toHaveBeenCalledWith({
        paymentIntentId: 'pi_1',
        kind: 'REFUND',
        fullRefund: true,
        eventObjectId: 'ch_1',
      });
      expect(prismaMock.subscription.findFirst).not.toHaveBeenCalled();
    });

    it('treats a partial refund as partial', async () => {
      resellerMock.applyStripeReversal.mockResolvedValueOnce(true);

      await service.handleChargeRefunded({
        id: 'ch_1',
        payment_intent: { id: 'pi_1' },
        refunded: false,
      } as unknown as Stripe.Charge);

      expect(resellerMock.applyStripeReversal).toHaveBeenCalledWith(
        expect.objectContaining({ fullRefund: false, paymentIntentId: 'pi_1' })
      );
    });

    it('falls through to the customer clawback when the PaymentIntent is not a settlement', async () => {
      await service.handleChargeRefunded({
        id: 'ch_2',
        payment_intent: 'pi_other',
        refunded: true,
        customer: 'cus_2',
      } as unknown as Stripe.Charge);

      expect(prismaMock.subscription.findFirst).toHaveBeenCalledWith({
        where: { stripeCustomerId: 'cus_2' },
      });
    });

    it('falls through to the customer clawback when the reseller lookup fails (unapplied migration)', async () => {
      resellerMock.applyStripeReversal.mockRejectedValueOnce(
        new Error('relation "ResellerSettlement" does not exist')
      );

      await service.handleChargeRefunded({
        id: 'ch_3',
        payment_intent: 'pi_3',
        refunded: true,
        customer: 'cus_3',
      } as unknown as Stripe.Charge);

      expect(prismaMock.subscription.findFirst).toHaveBeenCalled();
    });

    it('applies a dispute to the settlement (PaymentIntent from the dispute) and skips the customer clawback', async () => {
      resellerMock.applyStripeReversal.mockResolvedValueOnce(true);
      stripeServiceMock.retrieveCharge.mockResolvedValueOnce({
        id: 'ch_1',
        customer: 'cus_1',
        payment_intent: 'pi_from_charge',
      });

      await service.handleChargeDisputeCreated({
        id: 'dp_1',
        charge: 'ch_1',
        payment_intent: 'pi_1',
      } as unknown as Stripe.Dispute);

      expect(resellerMock.applyStripeReversal).toHaveBeenCalledWith({
        paymentIntentId: 'pi_1',
        kind: 'DISPUTE',
        fullRefund: false,
        eventObjectId: 'dp_1',
      });
      expect(prismaMock.subscription.findFirst).not.toHaveBeenCalled();
    });

    it('resolves the PaymentIntent from the charge when the dispute does not carry it', async () => {
      stripeServiceMock.retrieveCharge.mockResolvedValueOnce({
        id: 'ch_9',
        customer: null,
        payment_intent: 'pi_from_charge',
      });

      await service.handleChargeDisputeCreated({
        id: 'dp_9',
        charge: 'ch_9',
      } as unknown as Stripe.Dispute);

      expect(resellerMock.applyStripeReversal).toHaveBeenCalledWith(
        expect.objectContaining({ paymentIntentId: 'pi_from_charge' })
      );
    });
  });
});
