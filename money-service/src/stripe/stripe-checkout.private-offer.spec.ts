/**
 * Stripe Checkout Controller: the private monthly offer (mirrors
 * __tests__/api/checkout-private-offer.test.ts in the web app).
 */
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';

import { AffiliateConfigService } from '../affiliate/affiliate-config.service';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { IdempotencyInterceptor } from '../common/idempotency/idempotency.interceptor';
import { IdempotencyStore } from '../common/idempotency/idempotency.store';
import { PrismaService } from '../prisma/prisma.service';
import { createPrismaMock } from '../test-utils/prisma-mock';

import { StripeCheckoutController } from './stripe-checkout.controller';
import { StripeService } from './stripe.service';

describe('StripeCheckoutController: private monthly offer', () => {
  let controller: StripeCheckoutController;
  let prismaMock: ReturnType<typeof createPrismaMock>;
  let stripeServiceMock: {
    createCheckoutSession: jest.Mock;
    buildCheckoutIdempotencyKey: jest.Mock;
  };
  let env: Record<string, string | undefined>;

  const request = {
    user: {
      id: 'user-1',
      email: 'user@example.com',
      tier: 'FREE',
      role: 'USER',
      isAffiliate: false,
    },
  } as AuthenticatedRequest;

  beforeEach(async () => {
    env = {
      NEXTAUTH_URL: 'https://app.example.test',
      PRIVATE_OFFER_ENABLED: 'true',
      // the public plans are four-month and yearly only: monthly exists only as an offer
      PRICING_V2_ENABLED: 'true',
    };
    prismaMock = createPrismaMock();
    stripeServiceMock = {
      createCheckoutSession: jest
        .fn()
        .mockResolvedValue({ id: 'cs_1', url: 'https://checkout.test/cs_1' }),
      buildCheckoutIdempotencyKey: jest.fn().mockReturnValue('idem-1'),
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
            getAnnualPriceUsd: jest.fn().mockResolvedValue(350),
            getFourMonthPriceUsd: jest.fn().mockResolvedValue(95),
            getDiscountPercent: jest.fn().mockResolvedValue(0),
          },
        },
        {
          provide: ConfigService,
          useValue: { get: jest.fn((key: string) => env[key]) },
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

    prismaMock.user.findUnique.mockResolvedValue({
      hasUsedFreeTrial: true,
      role: 'USER',
      tier: 'FREE',
      isActive: true,
      deletedAt: null,
    } as never);
    prismaMock.subscription.findUnique.mockResolvedValue({
      stripeCustomerId: 'cus_1',
    } as never);
    prismaMock.privateOffer.findFirst.mockResolvedValue({
      id: 'offer-1',
      priceUsd: '20.00',
      expiresAt: new Date(Date.now() + 86_400_000),
    } as never);
    prismaMock.privateOffer.count.mockResolvedValue(0);
    prismaMock.invoice.count.mockResolvedValue(0);
    prismaMock.payment.count.mockResolvedValue(0);
  });

  it('sells monthly at the offer price, with no trial and the offer id for the webhook', async () => {
    const result = await controller.createCheckout(request, {
      offerId: 'offer-1',
    });

    expect(result).toEqual({
      sessionId: 'cs_1',
      url: 'https://checkout.test/cs_1',
    });
    const call = stripeServiceMock.createCheckoutSession.mock.calls[0] ?? [];
    expect(call[8]).toBe(20); // unitAmountUsd
    expect(call[9]).toBe('monthly');
    expect(call[10]).toBe(false); // eligibleForTrial
    expect(call[11]).toBe('offer-1');
    expect(call[4]).toBeUndefined(); // no affiliate code
    expect(stripeServiceMock.buildCheckoutIdempotencyKey).toHaveBeenCalledWith(
      'user-1',
      undefined,
      'monthly',
      'offer-1'
    );
  });

  it('looks the offer up for this user, ACTIVE and unexpired', async () => {
    await controller.createCheckout(request, { offerId: 'offer-1' });
    expect(prismaMock.privateOffer.findFirst.mock.calls[0]?.[0]).toMatchObject({
      where: { id: 'offer-1', userId: 'user-1', status: 'ACTIVE' },
    });
  });

  it('refuses when the feature is switched off', async () => {
    delete env['PRIVATE_OFFER_ENABLED'];
    await expect(
      controller.createCheckout(request, { offerId: 'offer-1' })
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'OFFER_NOT_AVAILABLE' }),
    });
    expect(stripeServiceMock.createCheckoutSession).not.toHaveBeenCalled();
  });

  it('refuses an offer that is not this user’s, expired, used or revoked (no matching row)', async () => {
    prismaMock.privateOffer.findFirst.mockResolvedValue(null);
    await expect(
      controller.createCheckout(request, { offerId: 'offer-9' })
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(stripeServiceMock.createCheckoutSession).not.toHaveBeenCalled();
  });

  it('refuses a user who has paid since the offer was sent', async () => {
    prismaMock.invoice.count.mockResolvedValue(1);
    await expect(
      controller.createCheckout(request, { offerId: 'offer-1' })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses an offer combined with an affiliate code, and an offerId that is not text', async () => {
    await expect(
      controller.createCheckout(request, {
        offerId: 'offer-1',
        affiliateCode: 'ABC123',
      })
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.createCheckout(request, { offerId: { $ne: 1 } })
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(stripeServiceMock.createCheckoutSession).not.toHaveBeenCalled();
  });

  it('leaves the public checkout alone: monthly without an offer is still refused', async () => {
    await expect(
      controller.createCheckout(request, { billingPeriod: 'monthly' })
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'PLAN_NOT_AVAILABLE' }),
    });
  });
});
