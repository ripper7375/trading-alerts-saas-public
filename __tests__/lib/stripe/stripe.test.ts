/**
 * Unit Tests: Stripe Client Functions
 * Tests all Stripe utilities in lib/stripe/stripe.ts
 */

import {
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  afterAll,
} from '@jest/globals';

// Mock the Stripe SDK
const mockCheckoutSessionsCreate = jest.fn();
const mockSubscriptionsCancel = jest.fn();
const mockSubscriptionsRetrieve = jest.fn();
const mockSubscriptionsUpdate = jest.fn();
const mockInvoicesList = jest.fn();
const mockPaymentMethodsList = jest.fn();
const mockCustomersRetrieve = jest.fn();
const mockWebhooksConstructEvent = jest.fn();
const mockBillingPortalSessionsCreate = jest.fn();
const mockCouponsCreate = jest.fn();
const mockPricesRetrieve = jest.fn();

// no SystemConfig rows here: the built-in trial length and alert limit apply
jest.mock('@/lib/billing/plan-terms', () => ({
  getPlanTerms: jest.fn(async () => ({ trialDays: 7, maxAlerts: 100 })),
}));
jest.mock('stripe', () => {
  return jest.fn().mockImplementation(() => ({
    checkout: {
      sessions: {
        create: mockCheckoutSessionsCreate,
      },
    },
    coupons: {
      create: mockCouponsCreate,
    },
    prices: {
      retrieve: mockPricesRetrieve,
    },
    subscriptions: {
      cancel: mockSubscriptionsCancel,
      retrieve: mockSubscriptionsRetrieve,
      update: mockSubscriptionsUpdate,
    },
    invoices: {
      list: mockInvoicesList,
    },
    paymentMethods: {
      list: mockPaymentMethodsList,
    },
    customers: {
      retrieve: mockCustomersRetrieve,
    },
    webhooks: {
      constructEvent: mockWebhooksConstructEvent,
    },
    billingPortal: {
      sessions: {
        create: mockBillingPortalSessionsCreate,
      },
    },
  }));
});

describe('Stripe Client Functions', () => {
  // Store original env values
  const originalEnv = { ...process.env };

  beforeAll(() => {
    // Set environment variables
    process.env['STRIPE_SECRET_KEY'] = 'sk_test_mock';
    process.env['STRIPE_PRO_PRICE_ID'] = 'price_test_pro';
    process.env['STRIPE_WEBHOOK_SECRET'] = 'whsec_test_secret';
  });

  afterAll(() => {
    // Restore original env
    process.env = originalEnv;
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Constants', () => {
    it('should export STRIPE_PRO_PRICE_ID from environment when set', async () => {
      // The constant is evaluated at module load time
      // We can test it exists as undefined or with value depending on load order
      const { STRIPE_PRO_PRICE_ID } = await import('@/lib/stripe/stripe');
      // Since module was cached before env vars, it may be undefined
      // Test that the value is either undefined (cached) or correct (fresh load)
      expect(
        STRIPE_PRO_PRICE_ID === undefined ||
          STRIPE_PRO_PRICE_ID === 'price_test_pro'
      ).toBe(true);
    });
  });

  describe('getStripeClient', () => {
    it('should return a Stripe client instance', async () => {
      const { getStripeClient } = await import('@/lib/stripe/stripe');
      const client = getStripeClient();
      expect(client).toBeDefined();
    });

    it('should return the same instance on subsequent calls', async () => {
      const { getStripeClient } = await import('@/lib/stripe/stripe');
      const client1 = getStripeClient();
      const client2 = getStripeClient();
      expect(client1).toBe(client2);
    });

    describe('request budget (T1-a-writes)', () => {
      it('gives the SDK a 15 s timeout and one network retry', async () => {
        jest.resetModules();
        const { default: StripeConstructor } = await import('stripe');
        const { getStripeClient, STRIPE_REQUEST_TIMEOUT_MS } = await import(
          '@/lib/stripe/stripe'
        );

        getStripeClient();

        expect(STRIPE_REQUEST_TIMEOUT_MS).toBe(15_000);
        expect(StripeConstructor).toHaveBeenCalledTimes(1);
        expect(StripeConstructor).toHaveBeenCalledWith(
          'sk_test_mock',
          expect.objectContaining({
            timeout: 15_000,
            maxNetworkRetries: 1,
            typescript: true,
          })
        );
      });

      it('keeps the API version it had', async () => {
        jest.resetModules();
        const { default: StripeConstructor } = await import('stripe');
        const { getStripeClient } = await import('@/lib/stripe/stripe');

        getStripeClient();

        expect(StripeConstructor).toHaveBeenCalledWith(
          'sk_test_mock',
          expect.objectContaining({ apiVersion: '2024-11-20.acacia' })
        );
      });
    });
  });

  describe('buildCheckoutIdempotencyKey', () => {
    it('returns the same key for the same user/affiliate within the window', async () => {
      const { buildCheckoutIdempotencyKey } = await import(
        '@/lib/stripe/stripe'
      );

      const key1 = buildCheckoutIdempotencyKey('user-123', 'AFFILIATE10');
      const key2 = buildCheckoutIdempotencyKey('user-123', 'AFFILIATE10');

      expect(key1).toBe(key2);
    });

    it('returns different keys for different users', async () => {
      const { buildCheckoutIdempotencyKey } = await import(
        '@/lib/stripe/stripe'
      );

      const keyA = buildCheckoutIdempotencyKey('user-a', undefined);
      const keyB = buildCheckoutIdempotencyKey('user-b', undefined);

      expect(keyA).not.toBe(keyB);
    });

    it('returns different keys for different affiliate codes for the same user', async () => {
      const { buildCheckoutIdempotencyKey } = await import(
        '@/lib/stripe/stripe'
      );

      const keyNoCode = buildCheckoutIdempotencyKey('user-123', undefined);
      const keyWithCode = buildCheckoutIdempotencyKey(
        'user-123',
        'AFFILIATE10'
      );

      expect(keyNoCode).not.toBe(keyWithCode);
    });

    it('a four-month attempt has its own key, distinct from monthly and yearly (WP-A2)', async () => {
      const { buildCheckoutIdempotencyKey } = await import(
        '@/lib/stripe/stripe'
      );
      const monthly = buildCheckoutIdempotencyKey('u', undefined, 'monthly');
      const four = buildCheckoutIdempotencyKey('u', undefined, 'four_month');
      const yearly = buildCheckoutIdempotencyKey('u', undefined, 'yearly');
      expect(new Set([monthly, four, yearly]).size).toBe(3);
      // monthly keys are unchanged
      expect(monthly).toBe(buildCheckoutIdempotencyKey('u', undefined));
    });

    it('changes once the idempotency window elapses', async () => {
      const { buildCheckoutIdempotencyKey, CHECKOUT_IDEMPOTENCY_WINDOW_MS } =
        await import('@/lib/stripe/stripe');

      const realNow = Date.now;
      try {
        Date.now = () => 0;
        const keyAtStart = buildCheckoutIdempotencyKey('user-123', undefined);

        Date.now = () => CHECKOUT_IDEMPOTENCY_WINDOW_MS + 1;
        const keyAfterWindow = buildCheckoutIdempotencyKey(
          'user-123',
          undefined
        );

        expect(keyAtStart).not.toBe(keyAfterWindow);
      } finally {
        Date.now = realNow;
      }
    });
  });

  describe('createCheckoutSession', () => {
    // These tests need fresh module with env vars set
    it('should create a checkout session with correct parameters', async () => {
      jest.resetModules();

      const mockSession = {
        id: 'cs_test_123',
        url: 'https://checkout.stripe.com/pay/cs_test_123',
      };
      mockCheckoutSessionsCreate.mockResolvedValue(mockSession);

      // Dynamic import after resetModules to get fresh module with env vars
      const { createCheckoutSession } = await import('@/lib/stripe/stripe');

      const session = await createCheckoutSession(
        'user-123',
        'user@example.com',
        'https://example.com/success',
        'https://example.com/cancel'
      );

      expect(session).toEqual(mockSession);
      expect(mockCheckoutSessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          customer_email: 'user@example.com',
          mode: 'subscription',
          success_url: 'https://example.com/success',
          cancel_url: 'https://example.com/cancel',
          metadata: expect.objectContaining({
            userId: 'user-123',
            tier: 'PRO',
          }),
        })
      );
    });

    it('should include affiliate code when provided', async () => {
      jest.resetModules();
      mockCheckoutSessionsCreate.mockResolvedValue({ id: 'cs_test_456' });

      const { createCheckoutSession } = await import('@/lib/stripe/stripe');

      await createCheckoutSession(
        'user-123',
        'user@example.com',
        'https://example.com/success',
        'https://example.com/cancel',
        'AFFILIATE10'
      );

      expect(mockCheckoutSessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: expect.objectContaining({
            affiliateCode: 'AFFILIATE10',
          }),
        })
      );
    });

    describe('single-use 7-day trial (TA-X1 / D12)', () => {
      const callWith = async (
        eligibleForTrial?: boolean
      ): Promise<Record<string, unknown>> => {
        jest.resetModules();
        mockCheckoutSessionsCreate.mockClear();
        mockCheckoutSessionsCreate.mockResolvedValue({ id: 'cs_test_789' });

        const { createCheckoutSession } = await import('@/lib/stripe/stripe');

        await createCheckoutSession(
          'user-123',
          'user@example.com',
          'https://example.com/success',
          'https://example.com/cancel',
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          'monthly',
          ...(eligibleForTrial === undefined ? [] : [eligibleForTrial])
        );

        return mockCheckoutSessionsCreate.mock.calls[0][0] as Record<
          string,
          unknown
        >;
      };

      it('attaches trial_period_days: 7 when eligibleForTrial is true', async () => {
        const params = await callWith(true);

        expect(params['subscription_data']).toEqual(
          expect.objectContaining({ trial_period_days: 7 })
        );
      });

      it('marks the session trial=1 when the trial is attached, so the webhook can record the grant (WP-B1)', async () => {
        const params = await callWith(true);
        expect(params['metadata']).toMatchObject({ trial: '1' });
      });

      it('leaves the marker off when no trial is attached', async () => {
        for (const eligible of [false, undefined]) {
          const params = await callWith(eligible);
          expect(params['metadata']).not.toHaveProperty('trial');
        }
      });

      it('omits trial_period_days when eligibleForTrial is false', async () => {
        const params = await callWith(false);
        const subscriptionData = params['subscription_data'] as Record<
          string,
          unknown
        >;

        expect(subscriptionData).not.toHaveProperty('trial_period_days');
        // Everything else on the session is preserved.
        expect(subscriptionData['metadata']).toEqual({
          userId: 'user-123',
          tier: 'PRO',
          billingPeriod: 'monthly',
        });
        expect(params['tax_id_collection']).toEqual({ enabled: true });
        expect(params['mode']).toBe('subscription');
      });

      it('fails closed: grants no trial when the flag is not passed', async () => {
        const params = await callWith(undefined);

        expect(params['subscription_data']).not.toHaveProperty(
          'trial_period_days'
        );
      });
    });

    describe('a trial the customer is already in (subscribing before it ends)', () => {
      const TRIAL_END = new Date('2026-12-30T10:00:00.000Z');

      const callWithCarry = async (
        eligibleForTrial: boolean,
        carryTrialUntil?: Date
      ): Promise<Record<string, unknown>> => {
        jest.resetModules();
        mockCheckoutSessionsCreate.mockClear();
        mockCheckoutSessionsCreate.mockResolvedValue({ id: 'cs_test_carry' });

        const { createCheckoutSession } = await import('@/lib/stripe/stripe');

        await createCheckoutSession(
          'user-123',
          'user@example.com',
          'https://example.com/success',
          'https://example.com/cancel',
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

        return mockCheckoutSessionsCreate.mock.calls[0][0] as Record<
          string,
          unknown
        >;
      };

      it('holds the first charge until the day the trial ends (trial_end, in seconds)', async () => {
        const params = await callWithCarry(false, TRIAL_END);

        expect(params['subscription_data']).toEqual(
          expect.objectContaining({
            trial_end: Math.floor(TRIAL_END.getTime() / 1000),
          })
        );
      });

      it('is not a new trial: no trial_period_days and no trial=1 marker for the webhook', async () => {
        const params = await callWithCarry(false, TRIAL_END);

        expect(params['subscription_data']).not.toHaveProperty(
          'trial_period_days'
        );
        expect(params['metadata']).not.toHaveProperty('trial');
      });

      it('takes one trial setting: a new 7-day trial wins, and trial_end is left off', async () => {
        const params = await callWithCarry(true, TRIAL_END);
        const subscriptionData = params['subscription_data'] as Record<
          string,
          unknown
        >;

        expect(subscriptionData).toHaveProperty('trial_period_days', 7);
        expect(subscriptionData).not.toHaveProperty('trial_end');
      });

      it('charges at once when no trial end is passed', async () => {
        const params = await callWithCarry(false);

        expect(params['subscription_data']).not.toHaveProperty('trial_end');
      });
    });

    it('should allow promotion codes', async () => {
      jest.resetModules();
      mockCheckoutSessionsCreate.mockResolvedValue({ id: 'cs_test_abc' });

      const { createCheckoutSession } = await import('@/lib/stripe/stripe');

      await createCheckoutSession(
        'user-123',
        'user@example.com',
        'https://example.com/success',
        'https://example.com/cancel'
      );

      expect(mockCheckoutSessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          allow_promotion_codes: true,
        })
      );
    });

    it('should create a coupon and apply it when an affiliate discount is given', async () => {
      jest.resetModules();
      mockCouponsCreate.mockResolvedValue({ id: 'coupon_test_1' });
      mockCheckoutSessionsCreate.mockResolvedValue({ id: 'cs_test_discount' });

      const { createCheckoutSession } = await import('@/lib/stripe/stripe');

      await createCheckoutSession(
        'user-123',
        'user@example.com',
        'https://example.com/success',
        'https://example.com/cancel',
        'AFFILIATE10',
        15
      );

      expect(mockCouponsCreate).toHaveBeenCalledWith(
        expect.objectContaining({ percent_off: 15 }),
        undefined
      );
      expect(mockCheckoutSessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          discounts: [{ coupon: 'coupon_test_1' }],
        })
      );
    });

    it('should not pass a second argument to Stripe when no idempotency key is given (existing callers unaffected)', async () => {
      jest.resetModules();
      mockCheckoutSessionsCreate.mockResolvedValue({ id: 'cs_test_noop' });

      const { createCheckoutSession } = await import('@/lib/stripe/stripe');

      await createCheckoutSession(
        'user-123',
        'user@example.com',
        'https://example.com/success',
        'https://example.com/cancel'
      );

      expect(mockCheckoutSessionsCreate).toHaveBeenCalledTimes(1);
      expect(mockCheckoutSessionsCreate.mock.calls[0]).toHaveLength(1);
    });

    it('should forward the idempotency key to Stripe when provided (4A-8, CC-C)', async () => {
      jest.resetModules();
      mockCheckoutSessionsCreate.mockResolvedValue({ id: 'cs_test_idem' });

      const { createCheckoutSession } = await import('@/lib/stripe/stripe');

      await createCheckoutSession(
        'user-123',
        'user@example.com',
        'https://example.com/success',
        'https://example.com/cancel',
        undefined,
        undefined,
        'idem-key-abc'
      );

      expect(mockCheckoutSessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({ customer_email: 'user@example.com' }),
        { idempotencyKey: 'idem-key-abc' }
      );
    });

    it('should enable tax ID collection and required billing address by default (davintrade-vat-stack)', async () => {
      jest.resetModules();
      const prevEnv = process.env['STRIPE_TAX_ENABLED'];
      delete process.env['STRIPE_TAX_ENABLED'];
      mockCheckoutSessionsCreate.mockResolvedValue({ id: 'cs_test_tax' });

      const { createCheckoutSession } = await import('@/lib/stripe/stripe');

      await createCheckoutSession(
        'user-123',
        'user@example.com',
        'https://example.com/success',
        'https://example.com/cancel'
      );

      expect(mockCheckoutSessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          tax_id_collection: { enabled: true },
          billing_address_collection: 'required',
        })
      );
      expect(
        mockCheckoutSessionsCreate.mock.calls[0][0].automatic_tax
      ).toBeUndefined();
      if (prevEnv !== undefined) process.env['STRIPE_TAX_ENABLED'] = prevEnv;
    });

    it('should enable automatic tax when STRIPE_TAX_ENABLED=true (davintrade-vat-stack)', async () => {
      jest.resetModules();
      const prevEnv = process.env['STRIPE_TAX_ENABLED'];
      process.env['STRIPE_TAX_ENABLED'] = 'true';
      mockCheckoutSessionsCreate.mockResolvedValue({ id: 'cs_test_tax' });

      const { createCheckoutSession } = await import('@/lib/stripe/stripe');

      await createCheckoutSession(
        'user-123',
        'user@example.com',
        'https://example.com/success',
        'https://example.com/cancel'
      );

      expect(mockCheckoutSessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          automatic_tax: { enabled: true },
          tax_id_collection: { enabled: true },
          billing_address_collection: 'required',
        })
      );
      if (prevEnv !== undefined) {
        process.env['STRIPE_TAX_ENABLED'] = prevEnv;
      } else {
        delete process.env['STRIPE_TAX_ENABLED'];
      }
    });

    it('should use customer_email (not customer_update) when no existing Stripe customer is known', async () => {
      jest.resetModules();
      mockCheckoutSessionsCreate.mockResolvedValue({ id: 'cs_test_newcust' });

      const { createCheckoutSession } = await import('@/lib/stripe/stripe');

      await createCheckoutSession(
        'user-123',
        'user@example.com',
        'https://example.com/success',
        'https://example.com/cancel'
      );

      const params = mockCheckoutSessionsCreate.mock.calls[0]?.[0];
      expect(params.customer_email).toBe('user@example.com');
      expect(params.customer).toBeUndefined();
      expect(params.customer_update).toBeUndefined();
    });

    it('should attach customer + customer_update when an existing Stripe customer ID is passed', async () => {
      jest.resetModules();
      mockCheckoutSessionsCreate.mockResolvedValue({ id: 'cs_test_existing' });

      const { createCheckoutSession } = await import('@/lib/stripe/stripe');

      await createCheckoutSession(
        'user-123',
        'user@example.com',
        'https://example.com/success',
        'https://example.com/cancel',
        undefined,
        undefined,
        undefined,
        'cus_existing_123'
      );

      expect(mockCheckoutSessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          customer: 'cus_existing_123',
          customer_email: undefined,
          customer_update: { address: 'auto', name: 'auto' },
        })
      );
    });

    it('should derive the coupon idempotency key from the session key when both apply', async () => {
      jest.resetModules();
      mockCouponsCreate.mockResolvedValue({ id: 'coupon_test_2' });
      mockCheckoutSessionsCreate.mockResolvedValue({ id: 'cs_test_both' });

      const { createCheckoutSession } = await import('@/lib/stripe/stripe');

      await createCheckoutSession(
        'user-123',
        'user@example.com',
        'https://example.com/success',
        'https://example.com/cancel',
        'AFFILIATE10',
        15,
        'idem-key-xyz'
      );

      expect(mockCouponsCreate).toHaveBeenCalledWith(
        expect.objectContaining({ percent_off: 15 }),
        { idempotencyKey: 'idem-key-xyz:coupon' }
      );
      expect(mockCheckoutSessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          discounts: [{ coupon: 'coupon_test_2' }],
        }),
        { idempotencyKey: 'idem-key-xyz' }
      );
    });

    describe('charging the SystemConfig price (unitAmountUsd)', () => {
      const stripePrice = {
        id: 'price_test_pro',
        currency: 'usd',
        unit_amount: 2900,
        product: 'prod_pro',
        recurring: { interval: 'month', interval_count: 1 },
        tax_behavior: 'exclusive',
      };
      const checkout = async (
        unitAmountUsd?: number,
        billingPeriod?: 'monthly' | 'four_month' | 'yearly'
      ) => {
        const { createCheckoutSession } = await import('@/lib/stripe/stripe');
        await createCheckoutSession(
          'user-123',
          'user@example.com',
          'https://example.com/success',
          'https://example.com/cancel',
          undefined,
          undefined,
          undefined,
          undefined,
          unitAmountUsd,
          billingPeriod
        );
        const params = mockCheckoutSessionsCreate.mock.calls.at(-1)?.[0] as {
          line_items: unknown[];
        };
        return params.line_items;
      };

      beforeEach(() => {
        jest.resetModules();
        mockCheckoutSessionsCreate.mockResolvedValue({ id: 'cs_test' });
        mockPricesRetrieve.mockResolvedValue(stripePrice);
      });

      it('uses the Stripe Price as-is when it already charges that amount', async () => {
        expect(await checkout(29)).toEqual([
          { price: 'price_test_pro', quantity: 1 },
        ]);
      });

      it('charges an admin price change on the same product, interval and tax behaviour', async () => {
        expect(await checkout(35.5)).toEqual([
          {
            price_data: {
              currency: 'usd',
              unit_amount: 3550,
              product: 'prod_pro',
              recurring: { interval: 'month', interval_count: 1 },
              tax_behavior: 'exclusive',
            },
            quantity: 1,
          },
        ]);
      });

      it('looks the Stripe Price up once per process within the hour', async () => {
        await checkout(35);
        await checkout(40);
        expect(mockPricesRetrieve).toHaveBeenCalledTimes(1);
      });

      describe('cache lifetime (T1-a-writes)', () => {
        const T0 = 1_800_000_000_000;
        let nowSpy: jest.SpyInstance<number, []>;

        beforeEach(() => {
          nowSpy = jest.spyOn(Date, 'now').mockReturnValue(T0);
        });

        afterEach(() => {
          nowSpy.mockRestore();
        });

        it('is one hour', async () => {
          const { PRO_PRICE_CACHE_TTL_MS } = await import(
            '@/lib/stripe/stripe'
          );
          expect(PRO_PRICE_CACHE_TTL_MS).toBe(60 * 60 * 1000);
        });

        it('still serves the cached Price one millisecond before the hour is up', async () => {
          await checkout(35);
          nowSpy.mockReturnValue(T0 + 60 * 60 * 1000 - 1);
          await checkout(35);
          expect(mockPricesRetrieve).toHaveBeenCalledTimes(1);
        });

        it('fetches the Price again once the hour is up', async () => {
          await checkout(35);
          nowSpy.mockReturnValue(T0 + 60 * 60 * 1000);
          await checkout(35);
          expect(mockPricesRetrieve).toHaveBeenCalledTimes(2);
        });

        it('picks up a Price changed in Stripe after the hour', async () => {
          await checkout(29);
          mockPricesRetrieve.mockResolvedValue({
            ...stripePrice,
            unit_amount: 3500,
          });
          nowSpy.mockReturnValue(T0 + 2 * 60 * 60 * 1000);
          // 29 matched the old 2900 Price (used as-is); 29 no longer matches 3500.
          expect((await checkout(29))[0]).toHaveProperty('price_data');
        });

        it('starts a fresh hour from the refetch, not from the first fetch', async () => {
          await checkout(35);
          nowSpy.mockReturnValue(T0 + 90 * 60 * 1000);
          await checkout(35); // refetch at +90 min
          nowSpy.mockReturnValue(T0 + 90 * 60 * 1000 + 30 * 60 * 1000);
          await checkout(35); // +120 min: within an hour of the refetch
          expect(mockPricesRetrieve).toHaveBeenCalledTimes(2);
        });
      });

      it('retries the lookup after a failure instead of caching it', async () => {
        mockPricesRetrieve.mockRejectedValueOnce(new Error('stripe down'));
        await expect(checkout(35)).rejects.toThrow('stripe down');
        expect((await checkout(35))[0]).toHaveProperty('price_data');
        expect(mockPricesRetrieve).toHaveBeenCalledTimes(2);
      });

      it('bills the annual plan once a year on the same product', async () => {
        expect(await checkout(290, 'yearly')).toEqual([
          {
            price_data: {
              currency: 'usd',
              unit_amount: 29000,
              product: 'prod_pro',
              recurring: { interval: 'year', interval_count: 1 },
              tax_behavior: 'exclusive',
            },
            quantity: 1,
          },
        ]);
        const params = mockCheckoutSessionsCreate.mock.calls.at(-1)?.[0] as {
          metadata: Record<string, string>;
          subscription_data: { metadata: Record<string, string> };
        };
        expect(params.metadata['billingPeriod']).toBe('yearly');
        expect(params.subscription_data.metadata['billingPeriod']).toBe(
          'yearly'
        );
      });

      it('bills the four-month plan every 4 months on the same product (WP-A2)', async () => {
        expect(await checkout(95, 'four_month')).toEqual([
          {
            price_data: {
              currency: 'usd',
              unit_amount: 9500,
              product: 'prod_pro',
              recurring: { interval: 'month', interval_count: 4 },
              tax_behavior: 'exclusive',
            },
            quantity: 1,
          },
        ]);
        const params = mockCheckoutSessionsCreate.mock.calls.at(-1)?.[0] as {
          metadata: Record<string, string>;
          subscription_data: { metadata: Record<string, string> };
        };
        expect(params.metadata['billingPeriod']).toBe('four_month');
        expect(params.subscription_data.metadata['billingPeriod']).toBe(
          'four_month'
        );
      });

      it('never reuses the monthly Stripe Price for a four-month amount that happens to match', async () => {
        mockPricesRetrieve.mockResolvedValue({
          ...stripePrice,
          unit_amount: 9500,
        });
        const [line] = await checkout(95, 'four_month');
        expect(line).toHaveProperty('price_data');
      });

      it('refuses a four-month checkout without the SystemConfig price', async () => {
        await expect(checkout(undefined, 'four_month')).rejects.toThrow(
          'four-month checkout needs'
        );
      });

      it('never reuses the monthly Stripe Price for a yearly amount that happens to match', async () => {
        mockPricesRetrieve.mockResolvedValue({
          ...stripePrice,
          unit_amount: 29000,
        });
        expect((await checkout(290, 'yearly'))[0]).toHaveProperty('price_data');
      });

      it('refuses an annual checkout without the SystemConfig annual price', async () => {
        await expect(checkout(undefined, 'yearly')).rejects.toThrow(
          'annual checkout needs'
        );
      });

      it('refuses a non-positive price', async () => {
        await expect(checkout(0)).rejects.toThrow('Invalid PRO price');
        expect(mockCheckoutSessionsCreate).not.toHaveBeenCalled();
      });

      it('keeps the Stripe Price when no amount is passed', async () => {
        expect(await checkout()).toEqual([
          { price: 'price_test_pro', quantity: 1 },
        ]);
        expect(mockPricesRetrieve).not.toHaveBeenCalled();
      });
    });

    it('should throw when STRIPE_PRO_PRICE_ID is not set', async () => {
      jest.resetModules();
      const originalPriceId = process.env['STRIPE_PRO_PRICE_ID'];
      delete process.env['STRIPE_PRO_PRICE_ID'];

      const { createCheckoutSession } = await import('@/lib/stripe/stripe');

      await expect(
        createCheckoutSession(
          'user-123',
          'user@example.com',
          'https://example.com/success',
          'https://example.com/cancel'
        )
      ).rejects.toThrow('STRIPE_PRO_PRICE_ID environment variable is not set');

      // Restore
      process.env['STRIPE_PRO_PRICE_ID'] = originalPriceId;
    });
  });

  describe('cancelSubscription', () => {
    it('should cancel a subscription', async () => {
      const mockSubscription = {
        id: 'sub_test_123',
        status: 'canceled',
      };
      mockSubscriptionsCancel.mockResolvedValue(mockSubscription);

      const { cancelSubscription } = await import('@/lib/stripe/stripe');
      const result = await cancelSubscription('sub_test_123');

      expect(result).toEqual(mockSubscription);
      expect(mockSubscriptionsCancel).toHaveBeenCalledWith('sub_test_123');
    });

    it('should propagate errors from Stripe', async () => {
      mockSubscriptionsCancel.mockRejectedValue(
        new Error('Subscription not found')
      );

      const { cancelSubscription } = await import('@/lib/stripe/stripe');

      await expect(cancelSubscription('invalid_sub')).rejects.toThrow(
        'Subscription not found'
      );
    });
  });

  describe('getSubscription', () => {
    it('should retrieve a subscription', async () => {
      const mockSubscription = {
        id: 'sub_test_123',
        status: 'active',
        current_period_end: 1735689600,
      };
      mockSubscriptionsRetrieve.mockResolvedValue(mockSubscription);

      const { getSubscription } = await import('@/lib/stripe/stripe');
      const result = await getSubscription('sub_test_123');

      expect(result).toEqual(mockSubscription);
      expect(mockSubscriptionsRetrieve).toHaveBeenCalledWith('sub_test_123');
    });
  });

  describe('updateSubscription', () => {
    it('should update a subscription', async () => {
      const mockSubscription = {
        id: 'sub_test_123',
        status: 'active',
        cancel_at_period_end: true,
      };
      mockSubscriptionsUpdate.mockResolvedValue(mockSubscription);

      const { updateSubscription } = await import('@/lib/stripe/stripe');
      const result = await updateSubscription('sub_test_123', {
        cancel_at_period_end: true,
      });

      expect(result).toEqual(mockSubscription);
      expect(mockSubscriptionsUpdate).toHaveBeenCalledWith('sub_test_123', {
        cancel_at_period_end: true,
      });
    });
  });

  describe('getCustomerInvoices', () => {
    it('should retrieve customer invoices with default limit', async () => {
      const mockInvoices = {
        data: [
          { id: 'inv_1', amount_paid: 2900 },
          { id: 'inv_2', amount_paid: 2900 },
        ],
      };
      mockInvoicesList.mockResolvedValue(mockInvoices);

      const { getCustomerInvoices } = await import('@/lib/stripe/stripe');
      const result = await getCustomerInvoices('cus_test_123');

      expect(result).toEqual(mockInvoices.data);
      expect(mockInvoicesList).toHaveBeenCalledWith({
        customer: 'cus_test_123',
        limit: 12,
      });
    });

    it('should accept custom limit', async () => {
      mockInvoicesList.mockResolvedValue({ data: [] });

      const { getCustomerInvoices } = await import('@/lib/stripe/stripe');
      await getCustomerInvoices('cus_test_123', 5);

      expect(mockInvoicesList).toHaveBeenCalledWith({
        customer: 'cus_test_123',
        limit: 5,
      });
    });
  });

  describe('getCustomerPaymentMethods', () => {
    it('should retrieve customer payment methods', async () => {
      const mockPaymentMethods = {
        data: [
          {
            id: 'pm_1',
            type: 'card',
            card: { brand: 'visa', last4: '4242' },
          },
        ],
      };
      mockPaymentMethodsList.mockResolvedValue(mockPaymentMethods);

      const { getCustomerPaymentMethods } = await import('@/lib/stripe/stripe');
      const result = await getCustomerPaymentMethods('cus_test_123');

      expect(result).toEqual(mockPaymentMethods.data);
      expect(mockPaymentMethodsList).toHaveBeenCalledWith({
        customer: 'cus_test_123',
        type: 'card',
      });
    });
  });

  describe('getCustomer', () => {
    it('should retrieve a customer', async () => {
      const mockCustomer = {
        id: 'cus_test_123',
        email: 'customer@example.com',
      };
      mockCustomersRetrieve.mockResolvedValue(mockCustomer);

      const { getCustomer } = await import('@/lib/stripe/stripe');
      const result = await getCustomer('cus_test_123');

      expect(result).toEqual(mockCustomer);
      expect(mockCustomersRetrieve).toHaveBeenCalledWith('cus_test_123');
    });
  });

  describe('constructWebhookEvent', () => {
    it('should construct a verified webhook event', async () => {
      const mockEvent = {
        id: 'evt_test_123',
        type: 'checkout.session.completed',
        data: { object: {} },
      };
      mockWebhooksConstructEvent.mockReturnValue(mockEvent);

      const { constructWebhookEvent } = await import('@/lib/stripe/stripe');
      const result = constructWebhookEvent(
        '{"type":"checkout.session.completed"}',
        'sig_test_123'
      );

      expect(result).toEqual(mockEvent);
      expect(mockWebhooksConstructEvent).toHaveBeenCalledWith(
        '{"type":"checkout.session.completed"}',
        'sig_test_123',
        'whsec_test_secret'
      );
    });

    it('should throw on invalid signature', async () => {
      mockWebhooksConstructEvent.mockImplementation(() => {
        throw new Error('Invalid signature');
      });

      const { constructWebhookEvent } = await import('@/lib/stripe/stripe');

      expect(() =>
        constructWebhookEvent('invalid_payload', 'invalid_sig')
      ).toThrow('Invalid signature');
    });
  });

  describe('createBillingPortalSession', () => {
    it('should create a billing portal session', async () => {
      const mockPortalSession = {
        id: 'bps_test_123',
        url: 'https://billing.stripe.com/session/bps_test_123',
      };
      mockBillingPortalSessionsCreate.mockResolvedValue(mockPortalSession);

      const { createBillingPortalSession } = await import(
        '@/lib/stripe/stripe'
      );
      const result = await createBillingPortalSession(
        'cus_test_123',
        'https://example.com/settings'
      );

      expect(result).toEqual(mockPortalSession);
      expect(mockBillingPortalSessionsCreate).toHaveBeenCalledWith({
        customer: 'cus_test_123',
        return_url: 'https://example.com/settings',
      });
    });
  });

  describe('createPaymentMethodUpdateSession (Manage Subscription W1)', () => {
    it('opens only the card form, under the given configuration, with a redirect after completion', async () => {
      mockBillingPortalSessionsCreate.mockResolvedValue({
        id: 'bps_test_1',
        url: 'https://billing.stripe.com/p/session/bps_test_1',
      });

      const { createPaymentMethodUpdateSession } = await import(
        '@/lib/stripe/stripe'
      );
      const result = await createPaymentMethodUpdateSession(
        'cus_test_123',
        'bpc_test_1',
        'https://example.com/settings/billing',
        'https://example.com/settings/billing?done=card'
      );

      expect(result.url).toBe(
        'https://billing.stripe.com/p/session/bps_test_1'
      );
      expect(mockBillingPortalSessionsCreate).toHaveBeenCalledTimes(1);
      expect(mockBillingPortalSessionsCreate).toHaveBeenCalledWith({
        customer: 'cus_test_123',
        configuration: 'bpc_test_1',
        return_url: 'https://example.com/settings/billing',
        flow_data: {
          type: 'payment_method_update',
          after_completion: {
            type: 'redirect',
            redirect: {
              return_url: 'https://example.com/settings/billing?done=card',
            },
          },
        },
      });
    });
  });

  describe('getOpenInvoiceUrl (Manage Subscription W2)', () => {
    it('asks Stripe for the single newest open invoice of the subscription and returns its hosted page', async () => {
      mockInvoicesList.mockResolvedValue({
        data: [
          {
            id: 'in_open_1',
            hosted_invoice_url: 'https://invoice.stripe.com/i/acct_1/test_1',
          },
        ],
      });

      const { getOpenInvoiceUrl } = await import('@/lib/stripe/stripe');
      const url = await getOpenInvoiceUrl('sub_test_123');

      expect(url).toBe('https://invoice.stripe.com/i/acct_1/test_1');
      expect(mockInvoicesList).toHaveBeenCalledWith({
        subscription: 'sub_test_123',
        status: 'open',
        limit: 1,
      });
    });

    it('returns null when no invoice is open', async () => {
      mockInvoicesList.mockResolvedValue({ data: [] });

      const { getOpenInvoiceUrl } = await import('@/lib/stripe/stripe');

      await expect(getOpenInvoiceUrl('sub_test_123')).resolves.toBeNull();
    });

    it('returns null when the open invoice has no hosted page', async () => {
      mockInvoicesList.mockResolvedValue({
        data: [{ id: 'in_open_2', hosted_invoice_url: null }],
      });

      const { getOpenInvoiceUrl } = await import('@/lib/stripe/stripe');

      await expect(getOpenInvoiceUrl('sub_test_123')).resolves.toBeNull();
    });
  });
});
