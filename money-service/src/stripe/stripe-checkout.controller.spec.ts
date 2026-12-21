/**
 * Stripe Checkout Controller Tests (Session 4A-9, File 2/10)
 */
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';

import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { IdempotencyInterceptor } from '../common/idempotency/idempotency.interceptor';
import { IdempotencyStore } from '../common/idempotency/idempotency.store';
import { AffiliateConfigService } from '../affiliate/affiliate-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { createPrismaMock } from '../test-utils/prisma-mock';

import { StripeCheckoutController } from './stripe-checkout.controller';
import { StripeService } from './stripe.service';

describe('StripeCheckoutController', () => {
  let controller: StripeCheckoutController;
  let prismaMock: ReturnType<typeof createPrismaMock>;
  let stripeServiceMock: {
    createCheckoutSession: jest.Mock;
    buildCheckoutIdempotencyKey: jest.Mock;
  };
  let configServiceMock: { get: jest.Mock };

  const makeRequest = (
    overrides: Partial<AuthenticatedRequest['user']> = {}
  ): AuthenticatedRequest =>
    ({
      user: {
        id: 'user-1',
        email: 'user@example.com',
        tier: 'FREE',
        role: 'USER',
        isAffiliate: false,
        ...overrides,
      },
    }) as AuthenticatedRequest;

  let getDiscountPercentMock: jest.Mock;

  beforeEach(async () => {
    getDiscountPercentMock = jest.fn().mockResolvedValue(20);
    prismaMock = createPrismaMock();
    stripeServiceMock = {
      createCheckoutSession: jest.fn(),
      buildCheckoutIdempotencyKey: jest.fn().mockReturnValue('idem-key-1'),
    };
    configServiceMock = {
      get: jest
        .fn()
        .mockImplementation((key: string) =>
          key === 'NEXTAUTH_URL' ? 'https://app.example.test' : undefined
        ),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [StripeCheckoutController],
      providers: [
        { provide: StripeService, useValue: stripeServiceMock },
        { provide: PrismaService, useValue: prismaMock },
        {
          provide: AffiliateConfigService,
          useValue: {
            getBasePriceUsd: jest.fn().mockResolvedValue(35),
            getThreeDayPriceUsd: jest.fn().mockResolvedValue(2.49),
            getCodesPerMonth: jest.fn().mockResolvedValue(12),
            getAnnualPriceUsd: jest.fn().mockResolvedValue(350),
            getFourMonthPriceUsd: jest.fn().mockResolvedValue(95),
            // the SystemConfig discount: a ceiling on a code's own discount
            getDiscountPercent: getDiscountPercentMock,
          },
        },
        {
          provide: ConfigService,
          // NEXTAUTH_URL is required (Remediation Tier 2 §6.5): no localhost fallback
          useValue: configServiceMock,
        },
        IdempotencyInterceptor,
        {
          provide: IdempotencyStore,
          useValue: {
            get: jest.fn().mockResolvedValue(null),
            claim: jest.fn().mockResolvedValue(true),
            save: jest.fn().mockResolvedValue(undefined),
            release: jest.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compile();

    controller = moduleRef.get(StripeCheckoutController);

    // Default: a first-time user who has never used the free trial (TA-X1).
    prismaMock.user.findUnique.mockResolvedValue({
      hasUsedFreeTrial: false,
    } as never);
    prismaMock.subscription.findUnique.mockResolvedValue(null);
  });

  it('returns sessionId and url on success', async () => {
    stripeServiceMock.createCheckoutSession.mockResolvedValue({
      id: 'cs_123',
      url: 'https://checkout.stripe.com/pay/cs_123',
    });

    const result = await controller.createCheckout(makeRequest(), undefined);

    expect(result).toEqual({
      sessionId: 'cs_123',
      url: 'https://checkout.stripe.com/pay/cs_123',
    });
  });

  describe('NEXTAUTH_URL is required (Remediation Tier 2 §6.5)', () => {
    it('sends Stripe the configured origin for the success and cancel return URLs', async () => {
      stripeServiceMock.createCheckoutSession.mockResolvedValue({
        id: 'cs_123',
        url: 'https://checkout.stripe.com/pay/cs_123',
      });

      await controller.createCheckout(makeRequest(), undefined);

      const args = stripeServiceMock.createCheckoutSession.mock.calls[0] as [
        string,
        string,
        string,
        string,
      ];
      expect(args[2]).toBe(
        'https://app.example.test/upgrade/success?upgrade=success'
      );
      expect(args[3]).toBe(
        'https://app.example.test/pricing?upgrade=cancelled'
      );
    });

    it.each([undefined, ''])(
      'refuses with 503 CHECKOUT_NOT_CONFIGURED, and creates no Stripe session, when NEXTAUTH_URL is %p',
      async (value) => {
        configServiceMock.get.mockReturnValue(value);
        jest.spyOn(console, 'error').mockImplementation(() => undefined);

        await expect(
          controller.createCheckout(makeRequest(), undefined)
        ).rejects.toMatchObject({
          status: 503,
          response: expect.objectContaining({
            code: 'CHECKOUT_NOT_CONFIGURED',
          }),
        });

        expect(stripeServiceMock.createCheckoutSession).not.toHaveBeenCalled();
      }
    );

    it('never falls back to localhost', async () => {
      configServiceMock.get.mockReturnValue(undefined);
      jest.spyOn(console, 'error').mockImplementation(() => undefined);

      await controller.createCheckout(makeRequest(), undefined).catch(() => {
        /* expected: 503 */
      });

      expect(
        JSON.stringify(stripeServiceMock.createCheckoutSession.mock.calls)
      ).not.toContain('localhost');
    });
  });

  it('passes an existing Stripe customer ID through when the user already has a subscription row (davintrade-vat-stack)', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({
      stripeCustomerId: 'cus_returning_1',
    } as never);
    stripeServiceMock.createCheckoutSession.mockResolvedValue({
      id: 'cs_returning',
      url: 'https://checkout.stripe.com/pay/cs_returning',
    });

    await controller.createCheckout(makeRequest(), undefined);

    expect(stripeServiceMock.createCheckoutSession).toHaveBeenCalledWith(
      'user-1',
      'user@example.com',
      expect.any(String),
      expect.any(String),
      undefined,
      0,
      'idem-key-1',
      'cus_returning_1',
      35, // the SystemConfig PRO price
      'monthly',
      false // a prior Subscription row: no repeat trial
    );
  });

  it('throws 400 ALREADY_PRO if the user already holds PRO tier', async () => {
    await expect(
      controller.createCheckout(makeRequest({ tier: 'PRO' }), undefined)
    ).rejects.toMatchObject({
      response: { code: 'ALREADY_PRO' },
      status: 400,
    });
    expect(stripeServiceMock.createCheckoutSession).not.toHaveBeenCalled();
  });

  it('throws 400 INVALID_AFFILIATE_CODE for an unknown/expired/inactive code', async () => {
    prismaMock.affiliateCode.findFirst.mockResolvedValue(null);

    await expect(
      controller.createCheckout(makeRequest(), { affiliateCode: 'BADCODE' })
    ).rejects.toMatchObject({
      response: { code: 'INVALID_AFFILIATE_CODE' },
      status: 400,
    });
    expect(stripeServiceMock.createCheckoutSession).not.toHaveBeenCalled();
  });

  it('charges the SystemConfig annual price for billingPeriod yearly', async () => {
    stripeServiceMock.createCheckoutSession.mockResolvedValue({
      id: 'cs_year',
      url: 'https://checkout.stripe.com/pay/cs_year',
    });

    await controller.createCheckout(makeRequest(), { billingPeriod: 'yearly' });

    expect(stripeServiceMock.buildCheckoutIdempotencyKey).toHaveBeenCalledWith(
      'user-1',
      undefined,
      'yearly'
    );
    expect(stripeServiceMock.createCheckoutSession).toHaveBeenCalledWith(
      'user-1',
      'user@example.com',
      expect.any(String),
      expect.any(String),
      undefined,
      0,
      'idem-key-1',
      undefined,
      350, // the SystemConfig annual price
      'yearly',
      true
    );
  });

  describe('PRICING_V2_ENABLED (WP-A2)', () => {
    const setFlag = (value: string | undefined) => {
      configServiceMock.get.mockImplementation((key: string) =>
        key === 'NEXTAUTH_URL'
          ? 'https://app.example.test'
          : key === 'PRICING_V2_ENABLED'
            ? value
            : undefined
      );
    };

    beforeEach(() => {
      stripeServiceMock.createCheckoutSession.mockResolvedValue({
        id: 'cs_1',
        url: 'https://checkout.stripe.com/pay/cs_1',
      });
    });

    const charged = () => {
      const call = stripeServiceMock.createCheckoutSession.mock.calls[0] ?? [];
      return [call[8], call[9]];
    };

    it('flag off: no period is monthly; four_month is not honoured', async () => {
      setFlag(undefined);
      await controller.createCheckout(makeRequest(), {});
      expect(charged()).toEqual([35, 'monthly']);
      stripeServiceMock.createCheckoutSession.mockClear();
      await controller.createCheckout(makeRequest(), {
        billingPeriod: 'four_month',
      });
      expect(charged()).toEqual([35, 'monthly']);
    });

    it('flag on: four_month charges the SystemConfig four-month price', async () => {
      setFlag('true');
      await controller.createCheckout(makeRequest(), {
        billingPeriod: 'four_month',
      });
      expect(charged()).toEqual([95, 'four_month']);
      expect(
        stripeServiceMock.buildCheckoutIdempotencyKey
      ).toHaveBeenCalledWith('user-1', undefined, 'four_month');
    });

    it('flag on: yearly charges the annual price', async () => {
      setFlag('true');
      await controller.createCheckout(makeRequest(), {
        billingPeriod: 'yearly',
      });
      expect(charged()).toEqual([350, 'yearly']);
    });

    it.each([
      [{ billingPeriod: 'monthly' as const }],
      [{ billingPeriod: 'three_day' as never }],
      [{}],
    ])('flag on: %j is refused with 400 PLAN_NOT_AVAILABLE', async (body) => {
      setFlag('true');
      await expect(
        controller.createCheckout(makeRequest(), body)
      ).rejects.toMatchObject({
        response: { code: 'PLAN_NOT_AVAILABLE' },
        status: 400,
      });
      expect(stripeServiceMock.createCheckoutSession).not.toHaveBeenCalled();
    });
  });

  it('applies the discount from a valid affiliate code', async () => {
    prismaMock.affiliateCode.findFirst.mockResolvedValue({
      discountPercent: 15,
      affiliateProfile: { status: 'ACTIVE' },
    } as never);
    stripeServiceMock.createCheckoutSession.mockResolvedValue({
      id: 'cs_456',
      url: 'https://checkout.stripe.com/pay/cs_456',
    });

    await controller.createCheckout(makeRequest(), {
      affiliateCode: 'good10',
    });

    expect(stripeServiceMock.createCheckoutSession).toHaveBeenCalledWith(
      'user-1',
      'user@example.com',
      expect.any(String),
      expect.any(String),
      'GOOD10',
      15,
      'idem-key-1',
      undefined,
      35, // the SystemConfig PRO price
      'monthly',
      true
    );
  });

  describe('SystemConfig discount is a ceiling on the code (the program is neutral at 0)', () => {
    const checkoutWithCode = async (): Promise<void> => {
      prismaMock.affiliateCode.findFirst.mockResolvedValue({
        discountPercent: 20,
        affiliateProfile: { status: 'ACTIVE' },
      } as never);
      stripeServiceMock.createCheckoutSession.mockResolvedValue({
        id: 'cs_ceiling',
        url: 'https://checkout.stripe.com/pay/cs_ceiling',
      });
      await controller.createCheckout(makeRequest(), {
        affiliateCode: 'good10',
      });
    };
    const discountPassed = (): unknown =>
      stripeServiceMock.createCheckoutSession.mock.calls[0]?.[5];

    it('SystemConfig 0 and a code issued at 20: accepted and attributed, at 0%', async () => {
      getDiscountPercentMock.mockResolvedValue(0);

      await checkoutWithCode();

      expect(discountPassed()).toBe(0);
      expect(stripeServiceMock.createCheckoutSession.mock.calls[0]?.[4]).toBe(
        'GOOD10'
      );
    });

    it('SystemConfig 10 and a code issued at 20: 10%', async () => {
      getDiscountPercentMock.mockResolvedValue(10);

      await checkoutWithCode();

      expect(discountPassed()).toBe(10);
    });

    it('no code: the ceiling is not read', async () => {
      stripeServiceMock.createCheckoutSession.mockResolvedValue({
        id: 'cs_plain',
        url: 'https://checkout.stripe.com/pay/cs_plain',
      });

      await controller.createCheckout(makeRequest(), undefined);

      expect(getDiscountPercentMock).not.toHaveBeenCalled();
    });
  });

  it('throws 400 AFFILIATE_CODE_FIRST_TIME_ONLY when a returning subscriber submits an affiliate code (recurring-commission follow-up)', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({
      stripeCustomerId: 'cus_returning_1',
    } as never);

    await expect(
      controller.createCheckout(makeRequest(), { affiliateCode: 'GOOD10' })
    ).rejects.toMatchObject({
      response: { code: 'AFFILIATE_CODE_FIRST_TIME_ONLY' },
      status: 400,
    });
    expect(prismaMock.affiliateCode.findFirst).not.toHaveBeenCalled();
    expect(stripeServiceMock.createCheckoutSession).not.toHaveBeenCalled();
  });

  it('still applies a valid code for a genuinely first-time subscriber (no existing Subscription row)', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue(null);
    prismaMock.affiliateCode.findFirst.mockResolvedValue({
      discountPercent: 15,
      affiliateProfile: { status: 'ACTIVE' },
    } as never);
    stripeServiceMock.createCheckoutSession.mockResolvedValue({
      id: 'cs_789',
      url: 'https://checkout.stripe.com/pay/cs_789',
    });

    await controller.createCheckout(makeRequest(), {
      affiliateCode: 'good10',
    });

    expect(stripeServiceMock.createCheckoutSession).toHaveBeenCalledWith(
      'user-1',
      'user@example.com',
      expect.any(String),
      expect.any(String),
      'GOOD10',
      15,
      'idem-key-1',
      undefined,
      35, // the SystemConfig PRO price
      'monthly',
      true
    );
  });

  describe('single-use 7-day trial eligibility (TA-X1 / D12)', () => {
    /** The `eligibleForTrial` argument (11th) of the createCheckoutSession call. */
    const eligibleArg = (): unknown => {
      expect(stripeServiceMock.createCheckoutSession).toHaveBeenCalledTimes(1);
      const args = stripeServiceMock.createCheckoutSession.mock
        .calls[0] as unknown[];
      expect(args).toHaveLength(11);
      return args[10];
    };

    beforeEach(() => {
      stripeServiceMock.createCheckoutSession.mockResolvedValue({
        id: 'cs_trial',
        url: 'https://checkout.stripe.com/pay/cs_trial',
      });
    });

    it('first-time user (hasUsedFreeTrial false, no Subscription row) is eligible', async () => {
      await controller.createCheckout(makeRequest(), undefined);

      expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        select: {
          hasUsedFreeTrial: true,
          trialStatus: true,
          trialEndDate: true,
        },
      });
      expect(eligibleArg()).toBe(true);
    });

    it('returning user with hasUsedFreeTrial true gets no trial', async () => {
      prismaMock.user.findUnique.mockResolvedValue({
        hasUsedFreeTrial: true,
      } as never);

      await controller.createCheckout(makeRequest(), undefined);

      expect(eligibleArg()).toBe(false);
    });

    it('user with a prior Subscription row gets no trial even if hasUsedFreeTrial is false', async () => {
      prismaMock.subscription.findUnique.mockResolvedValue({
        stripeCustomerId: null,
      } as never);

      await controller.createCheckout(makeRequest(), undefined);

      expect(eligibleArg()).toBe(false);
    });

    it('fails closed when the user row cannot be found', async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);

      await controller.createCheckout(makeRequest(), undefined);

      expect(eligibleArg()).toBe(false);
    });
  });

  describe('subscribing before a running trial ends', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const inDays = (days: number): Date => new Date(Date.now() + days * DAY);
    const trialUser = (trialEndDate: Date | null, status = 'ACTIVE') =>
      ({
        // a no-card trial sets hasUsedFreeTrial at its start
        hasUsedFreeTrial: true,
        trialStatus: status,
        trialEndDate,
      }) as never;
    const callArgs = (): unknown[] => {
      expect(stripeServiceMock.createCheckoutSession).toHaveBeenCalledTimes(1);
      return stripeServiceMock.createCheckoutSession.mock.calls[0] as unknown[];
    };

    beforeEach(() => {
      stripeServiceMock.createCheckoutSession.mockResolvedValue({
        id: 'cs_carry',
        url: 'https://checkout.stripe.com/pay/cs_carry',
      });
    });

    it('lets a PRO account that is only in a running trial subscribe, and holds the first charge until the trial ends', async () => {
      const end = inDays(5);
      prismaMock.user.findUnique.mockResolvedValue(trialUser(end));

      await controller.createCheckout(makeRequest({ tier: 'PRO' }), undefined);

      const args = callArgs();
      expect(args).toHaveLength(13);
      expect(args[10]).toBe(false); // never a second trial on top
      expect(args[11]).toBeUndefined(); // no offer
      expect(args[12]).toEqual(end);
    });

    it('charges at once, with no carried trial, when the trial ends sooner than Stripe Checkout can hold a charge back', async () => {
      prismaMock.user.findUnique.mockResolvedValue(trialUser(inDays(1)));

      await controller.createCheckout(makeRequest({ tier: 'PRO' }), undefined);

      expect(callArgs()).toHaveLength(11);
    });

    it('never gives a running trial a second Stripe trial (an unset hasUsedFreeTrial, an old trial)', async () => {
      prismaMock.user.findUnique.mockResolvedValue({
        hasUsedFreeTrial: false,
        trialStatus: 'ACTIVE',
        trialEndDate: inDays(5),
      } as never);

      await controller.createCheckout(makeRequest(), undefined);

      expect(callArgs()[10]).toBe(false);
    });

    it.each([
      ['a trial that already converted', trialUser(inDays(5), 'CONVERTED')],
      ['a trial that ended', trialUser(inDays(-1))],
      ['a trial with no end date', trialUser(null)],
      ['no trial at all', { hasUsedFreeTrial: false } as never],
    ])('still refuses a PRO account with %s', async (_label, user) => {
      prismaMock.user.findUnique.mockResolvedValue(user);

      await expect(
        controller.createCheckout(makeRequest({ tier: 'PRO' }), undefined)
      ).rejects.toMatchObject({ response: { code: 'ALREADY_PRO' } });
      expect(stripeServiceMock.createCheckoutSession).not.toHaveBeenCalled();
    });

    it.each([
      [
        'a partner complimentary plan',
        { status: 'ACTIVE', billingProvider: 'RESELLER_COMP' },
      ],
      [
        'a running redeemed code plan',
        { status: 'ACTIVE', billingProvider: 'RESELLER_CODE' },
      ],
      [
        'a live card subscription',
        { status: 'ACTIVE', stripeSubscriptionId: 'sub_1' },
      ],
    ])(
      'still refuses a PRO account whose trial row says ACTIVE but who holds %s',
      async (_label, plan) => {
        prismaMock.user.findUnique.mockResolvedValue(trialUser(inDays(5)));
        prismaMock.subscription.findUnique.mockResolvedValue({
          stripeCustomerId: null,
          expiresAt: inDays(30),
          ...plan,
        } as never);

        await expect(
          controller.createCheckout(makeRequest({ tier: 'PRO' }), undefined)
        ).rejects.toMatchObject({ response: { code: 'ALREADY_PRO' } });
        expect(stripeServiceMock.createCheckoutSession).not.toHaveBeenCalled();
      }
    );
  });

  it('maps a STRIPE_PRO_PRICE_ID error to 500 STRIPE_CONFIG_ERROR', async () => {
    stripeServiceMock.createCheckoutSession.mockRejectedValue(
      new Error('STRIPE_PRO_PRICE_ID environment variable is not set')
    );

    await expect(
      controller.createCheckout(makeRequest(), undefined)
    ).rejects.toMatchObject({
      response: { code: 'STRIPE_CONFIG_ERROR' },
      status: 500,
    });
  });

  it('maps any other error to 500 CHECKOUT_ERROR', async () => {
    stripeServiceMock.createCheckoutSession.mockRejectedValue(
      new Error('network blip')
    );

    await expect(
      controller.createCheckout(makeRequest(), undefined)
    ).rejects.toMatchObject({
      response: { code: 'CHECKOUT_ERROR' },
      status: 500,
    });
  });
});

describe('StripeCheckoutController + IdempotencyInterceptor (duplicate header cache hit)', () => {
  it('returns the cached response on a duplicate Idempotency-Key without re-invoking the handler', async () => {
    const storeMock: Partial<jest.Mocked<IdempotencyStore>> = {
      get: jest.fn(),
      claim: jest.fn(),
      save: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
    };
    const interceptor = new IdempotencyInterceptor(
      storeMock as unknown as IdempotencyStore
    );

    const handlerBody = { sessionId: 'cs_first', url: 'https://x/cs_first' };
    const responseStub = { statusCode: 200, status: jest.fn() };
    const contextStub = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'POST',
          originalUrl: '/v1/stripe/checkout',
          headers: { 'idempotency-key': 'dup-key' },
        }),
        getResponse: () => responseStub,
      }),
    } as never;

    // Duplicate delivery: the key already resolved to a cached response
    // from the first request -- the handler must not run again.
    (storeMock.get as jest.Mock).mockResolvedValue({
      statusCode: 200,
      body: handlerBody,
    });
    const next = { handle: jest.fn() };

    const result$ = await interceptor.intercept(contextStub, next as never);
    const emitted: unknown[] = [];
    result$.subscribe((v: unknown) => emitted.push(v));

    expect(next.handle).not.toHaveBeenCalled();
    expect(emitted).toEqual([handlerBody]);
    expect(responseStub.status).toHaveBeenCalledWith(200);
  });
});
