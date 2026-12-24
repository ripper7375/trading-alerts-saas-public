/**
 * Stripe Service Tests (Session 4A-9, File 1/10)
 */
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';

import { StripeService } from './stripe.service';

const mockCouponsCreate = jest.fn();
const mockSessionsCreate = jest.fn();
const mockSubscriptionsCancel = jest.fn();
const mockSubscriptionsUpdate = jest.fn();
const mockPortalSessionsCreate = jest.fn();
const mockWebhooksConstructEvent = jest.fn();
const mockPricesRetrieve = jest.fn();

jest.mock('stripe', () => {
  return jest.fn().mockImplementation(() => ({
    coupons: { create: mockCouponsCreate },
    checkout: { sessions: { create: mockSessionsCreate } },
    billingPortal: { sessions: { create: mockPortalSessionsCreate } },
    subscriptions: {
      cancel: mockSubscriptionsCancel,
      update: mockSubscriptionsUpdate,
    },
    webhooks: { constructEvent: mockWebhooksConstructEvent },
    prices: { retrieve: mockPricesRetrieve },
  }));
});

/** The `pro_trial_days` SystemConfig row; none unless a test sets it. */
const mockTrialRow = jest.fn();

describe('StripeService', () => {
  let service: StripeService;
  let configMock: { get: jest.Mock };

  beforeEach(async () => {
    jest.clearAllMocks();
    configMock = {
      get: jest.fn((key: string) => {
        const values: Record<string, string> = {
          STRIPE_SECRET_KEY: 'sk_test_123',
          STRIPE_PRO_PRICE_ID: 'price_pro_123',
          STRIPE_WEBHOOK_SECRET: 'whsec_123',
        };
        return values[key];
      }),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        StripeService,
        { provide: ConfigService, useValue: configMock },
        {
          provide: PrismaService,
          useValue: { systemConfig: { findUnique: mockTrialRow } },
        },
      ],
    }).compile();

    service = moduleRef.get(StripeService);
  });

  describe('buildCheckoutIdempotencyKey', () => {
    it('is deterministic for the same user/code within the same window', () => {
      const a = service.buildCheckoutIdempotencyKey('user-1', 'CODE1');
      const b = service.buildCheckoutIdempotencyKey('user-1', 'CODE1');
      expect(a).toBe(b);
    });

    it('differs for different affiliate codes', () => {
      const a = service.buildCheckoutIdempotencyKey('user-1', 'CODE1');
      const b = service.buildCheckoutIdempotencyKey('user-1', 'CODE2');
      expect(a).not.toBe(b);
    });
  });

  describe('createCheckoutSession', () => {
    describe('single-use 7-day trial (TA-X1 / D12)', () => {
      const createSession = async (
        eligibleForTrial?: boolean
      ): Promise<Record<string, unknown>> => {
        mockSessionsCreate.mockResolvedValue({ id: 'cs_trial' });

        await service.createCheckoutSession(
          'user-1',
          'user@example.com',
          'https://app/success',
          'https://app/cancel',
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          'monthly',
          ...(eligibleForTrial === undefined ? [] : [eligibleForTrial])
        );

        return mockSessionsCreate.mock.calls[0][0] as Record<string, unknown>;
      };

      it('marks the session trial=1 when the trial is attached, so the webhook can record the grant (WP-B1)', async () => {
        const params = await createSession(true);
        expect(params['metadata']).toMatchObject({ trial: '1' });
      });

      it('leaves the marker off when no trial is attached', async () => {
        for (const eligible of [false, undefined]) {
          mockSessionsCreate.mockClear();
          const params = await createSession(eligible);
          expect(params['metadata']).not.toHaveProperty('trial');
        }
      });

      it('attaches trial_period_days: 7 when eligibleForTrial is true', async () => {
        const params = await createSession(true);

        expect(params['subscription_data']).toEqual(
          expect.objectContaining({ trial_period_days: 7 })
        );
      });

      it('takes the length from the admin setting', async () => {
        mockTrialRow.mockResolvedValueOnce({ value: '14' });
        await service.createCheckoutSession(
          'user-1',
          'a@example.com',
          'https://ok',
          'https://cancel',
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          'monthly',
          true
        );

        expect(mockSessionsCreate.mock.calls[0][0].subscription_data).toEqual(
          expect.objectContaining({ trial_period_days: 14 })
        );
      });

      it('omits trial_period_days when eligibleForTrial is false', async () => {
        const params = await createSession(false);
        const subscriptionData = params['subscription_data'] as Record<
          string,
          unknown
        >;

        expect(subscriptionData).not.toHaveProperty('trial_period_days');
        // Everything else on the session is preserved.
        expect(subscriptionData['metadata']).toEqual({
          userId: 'user-1',
          tier: 'PRO',
          billingPeriod: 'monthly',
        });
        expect(params['tax_id_collection']).toEqual({ enabled: true });
        expect(params['mode']).toBe('subscription');
      });

      it('fails closed: grants no trial when the flag is not passed', async () => {
        const params = await createSession(undefined);

        expect(params['subscription_data']).not.toHaveProperty(
          'trial_period_days'
        );
      });
    });

    describe('a trial the customer is already in (subscribing before it ends)', () => {
      const TRIAL_END = new Date('2026-12-30T10:00:00.000Z');

      const createWithCarry = async (
        eligibleForTrial: boolean,
        carryTrialUntil?: Date
      ): Promise<Record<string, unknown>> => {
        mockSessionsCreate.mockResolvedValue({ id: 'cs_carry' });

        await service.createCheckoutSession(
          'user-1',
          'user@example.com',
          'https://app/success',
          'https://app/cancel',
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          'monthly',
          eligibleForTrial,
          undefined,
          carryTrialUntil
        );

        return mockSessionsCreate.mock.calls[0][0] as Record<string, unknown>;
      };

      it('holds the first charge until the day the trial ends (trial_end, in seconds)', async () => {
        const params = await createWithCarry(false, TRIAL_END);

        expect(params['subscription_data']).toEqual(
          expect.objectContaining({
            trial_end: Math.floor(TRIAL_END.getTime() / 1000),
          })
        );
      });

      it('is not a new trial: no trial_period_days and no trial=1 marker for the webhook', async () => {
        const params = await createWithCarry(false, TRIAL_END);

        expect(params['subscription_data']).not.toHaveProperty(
          'trial_period_days'
        );
        expect(params['metadata']).not.toHaveProperty('trial');
      });

      it('takes one trial setting: a new 7-day trial wins, and trial_end is left off', async () => {
        const params = await createWithCarry(true, TRIAL_END);
        const subscriptionData = params['subscription_data'] as Record<
          string,
          unknown
        >;

        expect(subscriptionData).toHaveProperty('trial_period_days', 7);
        expect(subscriptionData).not.toHaveProperty('trial_end');
      });

      it('charges at once when no trial end is passed', async () => {
        const params = await createWithCarry(false);

        expect(params['subscription_data']).not.toHaveProperty('trial_end');
      });
    });

    it('creates a session with the PRO price, no trial by default and no idempotency key', async () => {
      mockSessionsCreate.mockResolvedValue({
        id: 'cs_123',
        url: 'https://checkout.stripe.com/pay/cs_123',
      });

      const result = await service.createCheckoutSession(
        'user-1',
        'user@example.com',
        'https://app/success',
        'https://app/cancel'
      );

      expect(result.id).toBe('cs_123');
      expect(mockSessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          customer_email: 'user@example.com',
          mode: 'subscription',
          line_items: [{ price: 'price_pro_123', quantity: 1 }],
          allow_promotion_codes: true,
          tax_id_collection: { enabled: true },
          billing_address_collection: 'required',
        })
      );
      expect(mockSessionsCreate.mock.calls[0][0].automatic_tax).toBeUndefined();
      // Called with exactly one arg (no options) when no idempotency key.
      expect(mockSessionsCreate.mock.calls[0]).toHaveLength(1);
    });

    it('enables automatic_tax when STRIPE_TAX_ENABLED is true', async () => {
      configMock.get.mockImplementation((key: string) => {
        if (key === 'STRIPE_TAX_ENABLED') return 'true';
        const values: Record<string, string> = {
          STRIPE_SECRET_KEY: 'sk_test_123',
          STRIPE_PRO_PRICE_ID: 'price_pro_123',
          STRIPE_WEBHOOK_SECRET: 'whsec_123',
        };
        return values[key];
      });
      mockSessionsCreate.mockResolvedValue({ id: 'cs_tax' });

      await service.createCheckoutSession(
        'user-1',
        'user@example.com',
        'https://app/success',
        'https://app/cancel'
      );

      expect(mockSessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          automatic_tax: { enabled: true },
        })
      );
    });

    it('attaches customer + customer_update when an existing Stripe customer ID is passed (davintrade-vat-stack)', async () => {
      mockSessionsCreate.mockResolvedValue({ id: 'cs_existing' });

      await service.createCheckoutSession(
        'user-1',
        'user@example.com',
        'https://app/success',
        'https://app/cancel',
        undefined,
        undefined,
        undefined,
        'cus_existing_1'
      );

      expect(mockSessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          customer: 'cus_existing_1',
          customer_email: undefined,
          customer_update: { address: 'auto', name: 'auto' },
        })
      );
    });

    it('propagates the idempotency key to the Stripe SDK call', async () => {
      mockSessionsCreate.mockResolvedValue({ id: 'cs_456' });

      await service.createCheckoutSession(
        'user-1',
        'user@example.com',
        'https://app/success',
        'https://app/cancel',
        undefined,
        undefined,
        'idem-key-abc'
      );

      expect(mockSessionsCreate).toHaveBeenCalledWith(expect.any(Object), {
        idempotencyKey: 'idem-key-abc',
      });
    });

    it('creates a one-time coupon and applies it as a discount when an affiliate discount is present', async () => {
      mockCouponsCreate.mockResolvedValue({ id: 'coupon_123' });
      mockSessionsCreate.mockResolvedValue({ id: 'cs_789' });

      await service.createCheckoutSession(
        'user-1',
        'user@example.com',
        'https://app/success',
        'https://app/cancel',
        'AFFCODE',
        20,
        'idem-key-xyz'
      );

      expect(mockCouponsCreate).toHaveBeenCalledWith(
        expect.objectContaining({ percent_off: 20, duration: 'once' }),
        { idempotencyKey: 'idem-key-xyz:coupon' }
      );
      expect(mockSessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({ discounts: [{ coupon: 'coupon_123' }] }),
        { idempotencyKey: 'idem-key-xyz' }
      );
    });

    it('throws if STRIPE_PRO_PRICE_ID is not configured', async () => {
      configMock.get.mockImplementation((key: string) =>
        key === 'STRIPE_PRO_PRICE_ID' ? undefined : 'sk_test_123'
      );

      await expect(
        service.createCheckoutSession(
          'user-1',
          'user@example.com',
          'https://app/success',
          'https://app/cancel'
        )
      ).rejects.toThrow('STRIPE_PRO_PRICE_ID environment variable is not set');
    });
  });

  describe('buildProLineItem (SystemConfig price)', () => {
    beforeEach(() => {
      mockPricesRetrieve.mockResolvedValue({
        id: 'price_pro_123',
        currency: 'usd',
        unit_amount: 2900,
        product: { id: 'prod_pro' },
        recurring: { interval: 'month', interval_count: 1 },
        tax_behavior: 'unspecified',
      });
    });

    it('uses the Stripe Price as-is when it already charges that amount', async () => {
      await expect(
        service.buildProLineItem('price_pro_123', 29)
      ).resolves.toEqual({ price: 'price_pro_123', quantity: 1 });
    });

    it('charges an admin price change on the same product and interval', async () => {
      await expect(
        service.buildProLineItem('price_pro_123', 35)
      ).resolves.toEqual({
        price_data: {
          currency: 'usd',
          unit_amount: 3500,
          product: 'prod_pro',
          recurring: { interval: 'month', interval_count: 1 },
        },
        quantity: 1,
      });
    });

    it('looks the Stripe Price up once and passes the item to the session', async () => {
      mockSessionsCreate.mockResolvedValue({ id: 'cs_1' });
      await service.createCheckoutSession(
        'user-1',
        'u@example.com',
        'https://s',
        'https://c',
        undefined,
        undefined,
        undefined,
        undefined,
        35
      );
      await service.buildProLineItem('price_pro_123', 40);
      expect(mockPricesRetrieve).toHaveBeenCalledTimes(1);
      expect(mockSessionsCreate.mock.calls[0][0].line_items).toEqual([
        expect.objectContaining({
          price_data: expect.objectContaining({ unit_amount: 3500 }),
        }),
      ]);
    });

    it('bills the annual plan once a year on the same product', async () => {
      await expect(
        service.buildProLineItem('price_pro_123', 290, 'yearly')
      ).resolves.toEqual({
        price_data: {
          currency: 'usd',
          unit_amount: 29000,
          product: 'prod_pro',
          recurring: { interval: 'year', interval_count: 1 },
        },
        quantity: 1,
      });
    });

    it('bills the four-month plan every 4 months on the same product (WP-A2)', async () => {
      await expect(
        service.buildProLineItem('price_pro_123', 95, 'four_month')
      ).resolves.toEqual({
        price_data: {
          currency: 'usd',
          unit_amount: 9500,
          product: 'prod_pro',
          recurring: { interval: 'month', interval_count: 4 },
        },
        quantity: 1,
      });
    });

    it('refuses a four-month checkout without the SystemConfig price', async () => {
      await expect(
        service.buildProLineItem('price_pro_123', undefined, 'four_month')
      ).rejects.toThrow('four-month checkout needs');
    });

    it('a four-month attempt has its own idempotency key (WP-A2)', () => {
      const monthly = service.buildCheckoutIdempotencyKey('u', undefined);
      const four = service.buildCheckoutIdempotencyKey(
        'u',
        undefined,
        'four_month'
      );
      const yearly = service.buildCheckoutIdempotencyKey(
        'u',
        undefined,
        'yearly'
      );
      expect(new Set([monthly, four, yearly]).size).toBe(3);
    });

    it('refuses an annual checkout without the SystemConfig annual price', async () => {
      await expect(
        service.buildProLineItem('price_pro_123', undefined, 'yearly')
      ).rejects.toThrow('annual checkout needs');
    });

    it('refuses a non-positive price', async () => {
      await expect(
        service.buildProLineItem('price_pro_123', -1)
      ).rejects.toThrow('Invalid PRO price');
    });
  });

  describe('cancelSubscription', () => {
    it('cancels the subscription via the Stripe SDK', async () => {
      mockSubscriptionsCancel.mockResolvedValue({
        id: 'sub_123',
        status: 'canceled',
      });

      const result = await service.cancelSubscription('sub_123');

      expect(mockSubscriptionsCancel).toHaveBeenCalledWith('sub_123');
      expect(result.status).toBe('canceled');
    });
  });

  describe('setCancelAtPeriodEnd (S2, W3/W4)', () => {
    it('schedules the cancellation at the end of the period, and only that', async () => {
      mockSubscriptionsUpdate.mockResolvedValue({
        id: 'sub_123',
        status: 'active',
        cancel_at_period_end: true,
      });

      const result = await service.setCancelAtPeriodEnd('sub_123', true);

      expect(mockSubscriptionsUpdate).toHaveBeenCalledTimes(1);
      expect(mockSubscriptionsUpdate).toHaveBeenCalledWith('sub_123', {
        cancel_at_period_end: true,
      });
      expect(result.cancel_at_period_end).toBe(true);
      // Not the immediate cancel.
      expect(mockSubscriptionsCancel).not.toHaveBeenCalled();
    });

    it('withdraws it when asked to', async () => {
      mockSubscriptionsUpdate.mockResolvedValue({
        id: 'sub_123',
        cancel_at_period_end: false,
      });

      await service.setCancelAtPeriodEnd('sub_123', false);

      expect(mockSubscriptionsUpdate).toHaveBeenCalledWith('sub_123', {
        cancel_at_period_end: false,
      });
    });

    it('passes Stripe’s refusal on to the caller', async () => {
      mockSubscriptionsUpdate.mockRejectedValue(
        new Error('No such subscription')
      );

      await expect(service.setCancelAtPeriodEnd('sub_x', true)).rejects.toThrow(
        'No such subscription'
      );
    });
  });

  describe('createPaymentMethodUpdateSession (W1)', () => {
    it('scopes the portal to the card form, under the given configuration, with a redirect after completion', async () => {
      mockPortalSessionsCreate.mockResolvedValue({
        url: 'https://billing.stripe.com/p/session/x',
      });

      const result = await service.createPaymentMethodUpdateSession(
        'cus_1',
        'bpc_test_1',
        'https://app.example.com/settings/billing',
        'https://app.example.com/settings/billing?done=card'
      );

      expect(result.url).toBe('https://billing.stripe.com/p/session/x');
      expect(mockPortalSessionsCreate).toHaveBeenCalledTimes(1);
      expect(mockPortalSessionsCreate).toHaveBeenCalledWith({
        customer: 'cus_1',
        configuration: 'bpc_test_1',
        return_url: 'https://app.example.com/settings/billing',
        flow_data: {
          type: 'payment_method_update',
          after_completion: {
            type: 'redirect',
            redirect: {
              return_url: 'https://app.example.com/settings/billing?done=card',
            },
          },
        },
      });
    });
  });

  describe('constructEvent', () => {
    it('verifies and constructs the event via the Stripe SDK', () => {
      mockWebhooksConstructEvent.mockReturnValue({
        type: 'checkout.session.completed',
      });

      const event = service.constructEvent('raw-body', 'sig-header');

      expect(mockWebhooksConstructEvent).toHaveBeenCalledWith(
        'raw-body',
        'sig-header',
        'whsec_123'
      );
      expect(event.type).toBe('checkout.session.completed');
    });

    it('throws if STRIPE_WEBHOOK_SECRET is not configured', () => {
      configMock.get.mockImplementation((key: string) =>
        key === 'STRIPE_WEBHOOK_SECRET' ? undefined : 'sk_test_123'
      );

      expect(() => service.constructEvent('raw-body', 'sig-header')).toThrow(
        'STRIPE_WEBHOOK_SECRET environment variable is not set'
      );
    });
  });
});
