/**
 * dLocal Webhook Controller Tests (Session 4A-4, File 4/4)
 *
 * NEW backfill coverage — the source's own
 * __tests__/api/webhooks/dlocal/route.test.ts explicitly states "Full API
 * route integration tests require a database connection. These tests
 * cover the core webhook logic that doesn't need a database" and only
 * ever exercised `verifyWebhookSignature`/`mapDLocalStatus`/
 * `extractUserIdFromOrderId` directly (all already ported 1:1 in
 * ./dlocal-payment.service.spec.ts). The full controller orchestration
 * (payment lookup, subscription create/update, 3-day-plan marking,
 * affiliate conversion, notifications) had zero coverage anywhere — same
 * gap class as Session 4A-2's own backfills.
 *
 * `verifyWebhookSignature` reads module-level
 * `const DLOCAL_SECRET_KEY = process.env[...] || ''` /
 * `const DLOCAL_WEBHOOK_SECRET = process.env[...] || ''` in the real module
 * (same pattern as the source it was ported from), captured once at first
 * import — a per-test `process.env` assignment in `beforeEach` runs too
 * late to affect it. Its real HMAC behavior is already fully covered by
 * dlocal-payment.service.spec.ts, so it's mocked here (MUST be declared
 * before any import — jest.mock calls only intercept requires that happen
 * after registration) to isolate the controller's own orchestration logic
 * (payment lookup, subscription create/update, notifications, etc.) from
 * that timing issue. `mapDLocalStatus` stays real via `requireActual`.
 */
jest.mock('./dlocal-payment.service', () => ({
  ...jest.requireActual('./dlocal-payment.service'),
  verifyWebhookSignature: jest.fn(),
}));

import type { RawBodyRequest } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Request, Response } from 'express';

import { ConversionProcessorService } from '../affiliate/conversion-processor.service';
import { OutboxService } from '../outbox/outbox.service';
import { AffiliateConfigService } from '../affiliate/affiliate-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { createPrismaMock } from '../test-utils/prisma-mock';

import { verifyWebhookSignature } from './dlocal-payment.service';
import { DlocalWebhookController } from './dlocal-webhook.controller';
import { ThreeDayValidatorService } from './three-day-validator.service';

const mockedVerifyWebhookSignature = verifyWebhookSignature as jest.Mock;

function createMockResponse(): Response {
  const response = {} as Response;
  response.status = jest.fn().mockReturnValue(response);
  response.json = jest.fn().mockReturnValue(response);
  return response;
}

function createMockRequest(
  body: string,
  headers: Record<string, string> = {}
): RawBodyRequest<Request> {
  return {
    rawBody: Buffer.from(body, 'utf-8'),
    headers,
  } as unknown as RawBodyRequest<Request>;
}

describe('DlocalWebhookController', () => {
  let controller: DlocalWebhookController;
  let prismaMock: ReturnType<typeof createPrismaMock>;
  let threeDayValidatorMock: { markThreeDayPlanUsed: jest.Mock };
  let conversionProcessorMock: { processAffiliateConversion: jest.Mock };
  let outboxServiceMock: { recordInTransaction: jest.Mock };

  beforeEach(async () => {
    prismaMock = createPrismaMock();
    threeDayValidatorMock = {
      markThreeDayPlanUsed: jest.fn().mockResolvedValue(undefined),
    };
    conversionProcessorMock = {
      processAffiliateConversion: jest.fn(),
    };
    outboxServiceMock = {
      recordInTransaction: jest.fn().mockResolvedValue(undefined),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [DlocalWebhookController],
      providers: [
        { provide: PrismaService, useValue: prismaMock },
        {
          provide: AffiliateConfigService,
          useValue: {
            getBasePriceUsd: jest.fn().mockResolvedValue(35),
            getThreeDayPriceUsd: jest.fn().mockResolvedValue(2.49),
            getCodesPerMonth: jest.fn().mockResolvedValue(12),
            getAnnualPriceUsd: jest.fn().mockResolvedValue(350),
          },
        },
        {
          provide: ThreeDayValidatorService,
          useValue: threeDayValidatorMock,
        },
        {
          provide: ConversionProcessorService,
          useValue: conversionProcessorMock,
        },
        { provide: OutboxService, useValue: outboxServiceMock },
      ],
    }).compile();

    controller = moduleRef.get(DlocalWebhookController);

    mockedVerifyWebhookSignature.mockReset().mockReturnValue(true);
    prismaMock.$transaction.mockImplementation(async (cb: unknown) =>
      (cb as (tx: unknown) => unknown)(prismaMock)
    );
    prismaMock.notification.create.mockResolvedValue({} as never);
    // Remediation Tier 2 §6.3: completing a payment is a conditional update
    // (status not already COMPLETED). Count 1 = this delivery won the claim;
    // the replay / race tests below override it with 0.
    prismaMock.payment.updateMany.mockResolvedValue({ count: 1 });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should reject an invalid signature with 400', async () => {
    mockedVerifyWebhookSignature.mockReturnValue(false);
    const payload = JSON.stringify({ id: 'p-1', status: 'PAID' });
    const request = createMockRequest(payload, {
      authorization: 'V2-HMAC-SHA256, Signature: not-the-right-signature',
      'x-date': '2026-07-24T09:23:38.899Z',
      'x-login': 'test-merchant-login',
    });
    const response = createMockResponse();

    await controller.handleWebhook(request, response);

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({
      error: 'Invalid signature',
    });
    expect(prismaMock.payment.findFirst).not.toHaveBeenCalled();
  });

  it('should reject invalid JSON with 400', async () => {
    const payload = 'not valid json';
    const request = createMockRequest(payload, {
      authorization: 'V2-HMAC-SHA256, Signature: valid-signature',
      'x-date': '2026-07-24T09:23:38.899Z',
      'x-login': 'test-merchant-login',
    });
    const response = createMockResponse();

    await controller.handleWebhook(request, response);

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({
      error: 'Invalid JSON payload',
    });
  });

  it('should return 200 with a warning when the payment record is not found', async () => {
    const payload = JSON.stringify({
      id: 'unknown-payment',
      status: 'PAID',
      order_id: 'order-x',
    });
    prismaMock.payment.findFirst.mockResolvedValue(null);

    const request = createMockRequest(payload, {
      authorization: 'V2-HMAC-SHA256, Signature: valid-signature',
      'x-date': '2026-07-24T09:23:38.899Z',
      'x-login': 'test-merchant-login',
    });
    const response = createMockResponse();

    await controller.handleWebhook(request, response);

    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({
      received: true,
      warning: 'Payment not found',
    });
  });

  it('should complete a MONTHLY payment: update payment, upgrade tier, create subscription, notify', async () => {
    const payload = JSON.stringify({
      id: 'payment-1',
      status: 'PAID',
      order_id: 'order-user-1-123',
    });

    prismaMock.payment.findFirst.mockResolvedValue({
      id: 'payment-1',
      userId: 'user-1',
      planType: 'MONTHLY',
      amountUSD: 29,
      currency: 'USD',
      country: null,
      paymentMethod: null,
      providerPaymentId: 'payment-1',
      discountCode: null,
    } as never);
    prismaMock.payment.update.mockResolvedValue({} as never);
    prismaMock.user.update.mockResolvedValue({} as never);
    prismaMock.subscription.findUnique
      .mockResolvedValueOnce(null) // existingSubscription check
      .mockResolvedValueOnce({ id: 'sub-1' } as never); // link-back lookup
    prismaMock.subscription.create.mockResolvedValue({} as never);

    const request = createMockRequest(payload, {
      authorization: 'V2-HMAC-SHA256, Signature: valid-signature',
      'x-date': '2026-07-24T09:23:38.899Z',
      'x-login': 'test-merchant-login',
    });
    const response = createMockResponse();

    await controller.handleWebhook(request, response);

    expect(prismaMock.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'payment-1', status: { not: 'COMPLETED' } },
      data: expect.objectContaining({
        status: 'COMPLETED',
        // WP-P1: the moment the money arrived
        paidAt: expect.any(Date),
      }),
    });
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { tier: 'PRO' },
    });
    expect(prismaMock.subscription.create).toHaveBeenCalled();
    expect(prismaMock.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          type: 'SUBSCRIPTION',
        }),
      })
    );
    expect(threeDayValidatorMock.markThreeDayPlanUsed).not.toHaveBeenCalled();
    expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
      prismaMock,
      expect.objectContaining({
        aggregateType: 'User',
        aggregateId: 'user-1',
        eventType: 'TIER_UPGRADED',
        payload: {
          tier: 'PRO',
          paymentId: 'payment-1',
          provider: 'DLOCAL',
          billingPeriod: 'monthly',
          priceUsd: 29,
        },
      })
    );
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({ received: true });
  });

  it('should give a completed YEARLY payment 365 days of PRO', async () => {
    const payload = JSON.stringify({
      id: 'payment-y',
      status: 'PAID',
      order_id: 'order-user-1-123',
    });

    prismaMock.payment.findFirst.mockResolvedValue({
      id: 'payment-y',
      userId: 'user-1',
      planType: 'YEARLY',
      amountUSD: 350,
      currency: 'USD',
      country: null,
      paymentMethod: null,
      providerPaymentId: 'payment-y',
      discountCode: null,
    } as never);
    prismaMock.payment.update.mockResolvedValue({} as never);
    prismaMock.user.update.mockResolvedValue({} as never);
    prismaMock.subscription.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'sub-1' } as never);
    prismaMock.subscription.create.mockResolvedValue({} as never);

    const before = Date.now();
    await controller.handleWebhook(
      createMockRequest(payload, {
        authorization: 'V2-HMAC-SHA256, Signature: valid-signature',
        'x-date': '2026-07-24T09:23:38.899Z',
        'x-login': 'test-merchant-login',
      }),
      createMockResponse()
    );

    const data = (
      prismaMock.subscription.create.mock.calls[0]?.[0] as {
        data: { expiresAt: Date; planType: string };
      }
    ).data;
    expect(data.planType).toBe('YEARLY');
    const days = (data.expiresAt.getTime() - before) / 86_400_000;
    expect(days).toBeGreaterThan(364.9);
    expect(days).toBeLessThan(365.1);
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

  it('should mark the 3-day plan used for a completed THREE_DAY payment', async () => {
    const payload = JSON.stringify({
      id: 'payment-2',
      status: 'PAID',
      order_id: 'order-user-2-123',
    });

    prismaMock.payment.findFirst.mockResolvedValue({
      id: 'payment-2',
      userId: 'user-2',
      planType: 'THREE_DAY',
      amountUSD: 1.99,
      currency: 'USD',
      country: null,
      paymentMethod: null,
      providerPaymentId: 'payment-2',
      discountCode: null,
    } as never);
    prismaMock.payment.update.mockResolvedValue({} as never);
    prismaMock.user.update.mockResolvedValue({} as never);
    prismaMock.subscription.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'sub-2' } as never);
    prismaMock.subscription.create.mockResolvedValue({} as never);

    const request = createMockRequest(payload, {
      authorization: 'V2-HMAC-SHA256, Signature: valid-signature',
      'x-date': '2026-07-24T09:23:38.899Z',
      'x-login': 'test-merchant-login',
    });
    const response = createMockResponse();

    await controller.handleWebhook(request, response);

    expect(threeDayValidatorMock.markThreeDayPlanUsed).toHaveBeenCalledWith(
      'user-2'
    );
    expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
      prismaMock,
      expect.objectContaining({
        eventType: 'TIER_UPGRADED',
        payload: expect.objectContaining({
          billingPeriod: 'three_day',
          priceUsd: 1.99,
        }),
      })
    );
  });

  it('should process an affiliate conversion for a MONTHLY payment carrying a discount code', async () => {
    const payload = JSON.stringify({
      id: 'payment-3',
      status: 'PAID',
      order_id: 'order-user-3-123',
    });

    prismaMock.payment.findFirst.mockResolvedValue({
      id: 'payment-3',
      userId: 'user-3',
      planType: 'MONTHLY',
      amountUSD: 29,
      currency: 'USD',
      country: null,
      paymentMethod: null,
      providerPaymentId: 'payment-3',
      discountCode: 'SAVE20',
    } as never);
    prismaMock.payment.update.mockResolvedValue({} as never);
    prismaMock.user.update.mockResolvedValue({} as never);
    prismaMock.subscription.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'sub-3' } as never)
      .mockResolvedValueOnce({ id: 'sub-3' } as never); // affiliate conversion's own lookup
    prismaMock.subscription.create.mockResolvedValue({} as never);
    conversionProcessorMock.processAffiliateConversion.mockResolvedValue({
      processed: true,
      commissionId: 'commission-1',
      commissionAmount: 4.64,
    });

    const request = createMockRequest(payload, {
      authorization: 'V2-HMAC-SHA256, Signature: valid-signature',
      'x-date': '2026-07-24T09:23:38.899Z',
      'x-login': 'test-merchant-login',
    });
    const response = createMockResponse();

    await controller.handleWebhook(request, response);

    expect(
      conversionProcessorMock.processAffiliateConversion
    ).toHaveBeenCalledWith({
      code: 'SAVE20',
      userId: 'user-3',
      subscriptionId: 'sub-3',
      grossRevenueUsd: 29,
      provider: 'DLOCAL',
    });
  });

  it('should never fail the webhook when affiliate conversion throws', async () => {
    const payload = JSON.stringify({
      id: 'payment-4',
      status: 'PAID',
      order_id: 'order-user-4-123',
    });

    prismaMock.payment.findFirst.mockResolvedValue({
      id: 'payment-4',
      userId: 'user-4',
      planType: 'MONTHLY',
      amountUSD: 29,
      currency: 'USD',
      country: null,
      paymentMethod: null,
      providerPaymentId: 'payment-4',
      discountCode: 'BROKEN',
    } as never);
    prismaMock.payment.update.mockResolvedValue({} as never);
    prismaMock.user.update.mockResolvedValue({} as never);
    prismaMock.subscription.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'sub-4' } as never)
      .mockResolvedValueOnce({ id: 'sub-4' } as never);
    prismaMock.subscription.create.mockResolvedValue({} as never);
    conversionProcessorMock.processAffiliateConversion.mockRejectedValue(
      new Error('boom')
    );

    const request = createMockRequest(payload, {
      authorization: 'V2-HMAC-SHA256, Signature: valid-signature',
      'x-date': '2026-07-24T09:23:38.899Z',
      'x-login': 'test-merchant-login',
    });
    const response = createMockResponse();

    await controller.handleWebhook(request, response);

    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({ received: true });
  });

  it('should mark a REJECTED payment FAILED and notify the user', async () => {
    const payload = JSON.stringify({
      id: 'payment-5',
      status: 'REJECTED',
      order_id: 'order-user-5-123',
      failure_reason: 'Insufficient funds',
    });

    prismaMock.payment.findFirst.mockResolvedValue({
      id: 'payment-5',
      userId: 'user-5',
    } as never);
    prismaMock.payment.update.mockResolvedValue({} as never);

    const request = createMockRequest(payload, {
      authorization: 'V2-HMAC-SHA256, Signature: valid-signature',
      'x-date': '2026-07-24T09:23:38.899Z',
      'x-login': 'test-merchant-login',
    });
    const response = createMockResponse();

    await controller.handleWebhook(request, response);

    expect(prismaMock.payment.update).toHaveBeenCalledWith({
      where: { id: 'payment-5' },
      data: expect.objectContaining({
        status: 'FAILED',
        failureReason: 'Insufficient funds',
      }),
    });
    expect(prismaMock.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: 'user-5', type: 'PAYMENT' }),
      })
    );
    expect(response.status).toHaveBeenCalledWith(200);
  });

  it('should mark a CANCELLED payment CANCELLED and notify the user', async () => {
    const payload = JSON.stringify({
      id: 'payment-6',
      status: 'CANCELLED',
      order_id: 'order-user-6-123',
    });

    prismaMock.payment.findFirst.mockResolvedValue({
      id: 'payment-6',
      userId: 'user-6',
    } as never);
    prismaMock.payment.update.mockResolvedValue({} as never);

    const request = createMockRequest(payload, {
      authorization: 'V2-HMAC-SHA256, Signature: valid-signature',
      'x-date': '2026-07-24T09:23:38.899Z',
      'x-login': 'test-merchant-login',
    });
    const response = createMockResponse();

    await controller.handleWebhook(request, response);

    expect(prismaMock.payment.update).toHaveBeenCalledWith({
      where: { id: 'payment-6' },
      data: expect.objectContaining({ status: 'CANCELLED' }),
    });
    expect(response.status).toHaveBeenCalledWith(200);
  });

  describe('replay and concurrent delivery of a COMPLETED webhook (Remediation Tier 2 §6.3)', () => {
    const basePayment = {
      id: 'payment-replay',
      userId: 'user-replay',
      planType: 'MONTHLY',
      amountUSD: 29,
      currency: 'USD',
      country: null,
      paymentMethod: null,
      providerPaymentId: 'payment-replay',
      discountCode: null,
      // Both deliveries read the payment BEFORE either wrote, so the read says
      // PENDING for both: it is not what decides who completes it.
      status: 'PENDING',
    };
    const makeRequest = () =>
      createMockRequest(
        JSON.stringify({
          id: 'payment-replay',
          status: 'PAID',
          order_id: 'order-user-replay-123',
        }),
        {
          authorization: 'V2-HMAC-SHA256, Signature: valid-signature',
          'x-date': '2026-07-24T09:23:38.899Z',
          'x-login': 'test-merchant-login',
        }
      );

    beforeEach(() => {
      prismaMock.payment.findFirst.mockResolvedValue(basePayment as never);
      prismaMock.payment.update.mockResolvedValue({} as never);
      prismaMock.user.update.mockResolvedValue({} as never);
      prismaMock.subscription.create.mockResolvedValue({} as never);
      prismaMock.subscription.update.mockResolvedValue({} as never);
      prismaMock.subscription.findUnique
        .mockResolvedValueOnce(null) // winner: existingSubscription check
        .mockResolvedValueOnce({ id: 'sub-replay' } as never); // winner: link-back
    });

    it('applies everything once on the first delivery and NOTHING on the replay (not even a longer expiry)', async () => {
      prismaMock.payment.updateMany
        .mockResolvedValueOnce({ count: 1 }) // first delivery wins the claim
        .mockResolvedValueOnce({ count: 0 }); // the replay finds it COMPLETED

      const first = createMockResponse();
      const replay = createMockResponse();
      await controller.handleWebhook(makeRequest(), first);
      await controller.handleWebhook(makeRequest(), replay);

      expect(first.status).toHaveBeenCalledWith(200);
      expect(replay.status).toHaveBeenCalledWith(200);
      expect(prismaMock.payment.updateMany).toHaveBeenCalledTimes(2);
      expect(prismaMock.user.update).toHaveBeenCalledTimes(1);
      expect(prismaMock.subscription.create).toHaveBeenCalledTimes(1);
      // the replay must not push the subscription's expiry out again
      expect(prismaMock.subscription.update).not.toHaveBeenCalled();
      // link-back of the subscription id, by the first delivery only
      expect(prismaMock.payment.update).toHaveBeenCalledTimes(1);
      expect(prismaMock.notification.create).toHaveBeenCalledTimes(1);
      expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledTimes(1);
    });

    it('skips the 3-day-plan mark, the affiliate conversion, the notification and the outbox event for a delivery that lost the claim', async () => {
      prismaMock.payment.findFirst.mockResolvedValue({
        ...basePayment,
        planType: 'THREE_DAY',
        discountCode: 'AFF10',
      } as never);
      prismaMock.payment.updateMany.mockResolvedValue({ count: 0 });

      await controller.handleWebhook(makeRequest(), createMockResponse());

      expect(prismaMock.user.update).not.toHaveBeenCalled();
      expect(prismaMock.subscription.create).not.toHaveBeenCalled();
      expect(prismaMock.subscription.update).not.toHaveBeenCalled();
      expect(threeDayValidatorMock.markThreeDayPlanUsed).not.toHaveBeenCalled();
      expect(
        conversionProcessorMock.processAffiliateConversion
      ).not.toHaveBeenCalled();
      expect(prismaMock.notification.create).not.toHaveBeenCalled();
      expect(outboxServiceMock.recordInTransaction).not.toHaveBeenCalled();
    });

    it('runs the one-time effects exactly once when two deliveries race', async () => {
      prismaMock.payment.findFirst.mockResolvedValue({
        ...basePayment,
        discountCode: 'AFF10',
      } as never);
      conversionProcessorMock.processAffiliateConversion.mockResolvedValue({
        processed: true,
        commissionId: 'c-1',
        commissionAmount: 5.8,
      });
      prismaMock.subscription.findUnique.mockReset();
      prismaMock.subscription.findUnique.mockResolvedValue({
        id: 'sub-replay',
      } as never);
      prismaMock.payment.updateMany
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 });

      await Promise.all([
        controller.handleWebhook(makeRequest(), createMockResponse()),
        controller.handleWebhook(makeRequest(), createMockResponse()),
      ]);

      expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledTimes(1);
      expect(
        conversionProcessorMock.processAffiliateConversion
      ).toHaveBeenCalledTimes(1);
      expect(prismaMock.notification.create).toHaveBeenCalledTimes(1);
      expect(prismaMock.user.update).toHaveBeenCalledTimes(1);
    });

    it('claims the payment BEFORE it touches the user or the subscription', async () => {
      prismaMock.payment.updateMany.mockResolvedValue({ count: 1 });

      await controller.handleWebhook(makeRequest(), createMockResponse());

      const claim = prismaMock.payment.updateMany.mock.invocationCallOrder[0];
      const userWrite = prismaMock.user.update.mock
        .invocationCallOrder[0] as number;
      const subscriptionWrite = prismaMock.subscription.create.mock
        .invocationCallOrder[0] as number;
      expect(claim).toBeLessThan(userWrite);
      expect(claim).toBeLessThan(subscriptionWrite);
    });
  });

  describe('stacked expiry on an early renewal (Manage Subscription S4, D6, B10)', () => {
    const DAY = 86_400_000;
    const NOW = Date.parse('2026-10-21T12:00:00.000Z');

    beforeEach(() => {
      jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
      jest.setSystemTime(NOW);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    async function pay(
      planType: 'MONTHLY' | 'YEARLY' | 'THREE_DAY',
      existing: Record<string, unknown> | null
    ): Promise<{ data: Record<string, unknown>; call: 'update' | 'create' }> {
      prismaMock.payment.findFirst.mockResolvedValue({
        id: 'payment-r',
        userId: 'user-r',
        planType,
        amountUSD: 29,
        currency: 'USD',
        country: 'IN',
        paymentMethod: 'UPI',
        providerPaymentId: 'dl-payment-r',
        discountCode: null,
      } as never);
      prismaMock.payment.update.mockResolvedValue({} as never);
      prismaMock.user.update.mockResolvedValue({} as never);
      prismaMock.subscription.findUnique
        .mockResolvedValueOnce(existing as never)
        .mockResolvedValueOnce({ id: 'sub-r' } as never);
      prismaMock.subscription.update.mockResolvedValue({} as never);
      prismaMock.subscription.create.mockResolvedValue({} as never);

      await controller.handleWebhook(
        createMockRequest(
          JSON.stringify({ id: 'dl-payment-r', status: 'PAID' }),
          {
            authorization: 'V2-HMAC-SHA256, Signature: valid-signature',
            'x-date': '2026-10-21T12:00:00.000Z',
            'x-login': 'test-merchant-login',
          }
        ),
        createMockResponse()
      );

      const updated = prismaMock.subscription.update.mock.calls[0]?.[0] as
        | { data: Record<string, unknown> }
        | undefined;
      if (updated) return { data: updated.data, call: 'update' };
      const created = prismaMock.subscription.create.mock.calls[0]?.[0] as {
        data: Record<string, unknown>;
      };
      return { data: created.data, call: 'create' };
    }

    const livePlan = (daysLeft: number): Record<string, unknown> => ({
      id: 'sub-r',
      status: 'ACTIVE',
      dLocalPaymentId: 'dl-payment-old',
      expiresAt: new Date(NOW + daysLeft * DAY),
      renewalReminderSent: true,
    });

    it('stacks a monthly renewal onto the 10 days left: 40 days, not 30', async () => {
      const { data, call } = await pay('MONTHLY', livePlan(10));
      expect(call).toBe('update');
      expect((data['expiresAt'] as Date).getTime()).toBe(NOW + 40 * DAY);
    });

    it('stacks a yearly renewal onto the 2 days left: 367 days', async () => {
      const { data } = await pay('YEARLY', livePlan(2));
      expect((data['expiresAt'] as Date).getTime()).toBe(NOW + 367 * DAY);
    });

    it('stacks a 3-day payment onto the days left', async () => {
      const { data } = await pay('THREE_DAY', livePlan(1));
      expect((data['expiresAt'] as Date).getTime()).toBe(NOW + 4 * DAY);
    });

    it('a renewal after the plan ended starts now: 30 days', async () => {
      const { data } = await pay('MONTHLY', livePlan(-2));
      expect((data['expiresAt'] as Date).getTime()).toBe(NOW + 30 * DAY);
    });

    it('a first purchase (no subscription row) starts now: 30 days', async () => {
      const { data, call } = await pay('MONTHLY', null);
      expect(call).toBe('create');
      expect((data['expiresAt'] as Date).getTime()).toBe(NOW + 30 * DAY);
    });

    it('a lapsed dLocal row (CANCELED) is not stacked onto', async () => {
      const { data } = await pay('MONTHLY', {
        ...livePlan(20),
        status: 'CANCELED',
      });
      expect((data['expiresAt'] as Date).getTime()).toBe(NOW + 30 * DAY);
    });

    it('a Stripe row with a date months ahead is not stacked onto', async () => {
      const { data } = await pay('MONTHLY', {
        id: 'sub-r',
        status: 'ACTIVE',
        dLocalPaymentId: null,
        stripeSubscriptionId: 'sub_stripe_1',
        expiresAt: new Date(NOW + 300 * DAY),
      });
      expect((data['expiresAt'] as Date).getTime()).toBe(NOW + 30 * DAY);
    });

    it('resets renewalReminderSent so the next reminder can be sent', async () => {
      const { data } = await pay('MONTHLY', livePlan(2));
      expect(data['renewalReminderSent']).toBe(false);
    });

    it('records the new payment on the row (dLocalPaymentId, status ACTIVE)', async () => {
      const { data } = await pay('MONTHLY', livePlan(2));
      expect(data).toEqual(
        expect.objectContaining({
          status: 'ACTIVE',
          planType: 'MONTHLY',
          dLocalPaymentId: 'dl-payment-r',
        })
      );
    });

    it('a replay of the same PAID webhook adds nothing (the claim matches no row)', async () => {
      prismaMock.payment.updateMany.mockResolvedValue({ count: 0 });
      prismaMock.payment.findFirst.mockResolvedValue({
        id: 'payment-r',
        userId: 'user-r',
        planType: 'MONTHLY',
        amountUSD: 29,
        currency: 'USD',
        country: 'IN',
        paymentMethod: 'UPI',
        providerPaymentId: 'dl-payment-r',
        discountCode: null,
      } as never);

      await controller.handleWebhook(
        createMockRequest(
          JSON.stringify({ id: 'dl-payment-r', status: 'PAID' }),
          {
            authorization: 'V2-HMAC-SHA256, Signature: valid-signature',
            'x-date': '2026-10-21T12:00:00.000Z',
            'x-login': 'test-merchant-login',
          }
        ),
        createMockResponse()
      );

      expect(prismaMock.subscription.update).not.toHaveBeenCalled();
      expect(prismaMock.subscription.create).not.toHaveBeenCalled();
    });
  });

  it('should return 500 when an unexpected error is thrown', async () => {
    const payload = JSON.stringify({
      id: 'payment-7',
      status: 'PAID',
      order_id: 'order-user-7-123',
    });
    prismaMock.payment.findFirst.mockRejectedValue(new Error('db down'));

    const request = createMockRequest(payload, {
      authorization: 'V2-HMAC-SHA256, Signature: valid-signature',
      'x-date': '2026-07-24T09:23:38.899Z',
      'x-login': 'test-merchant-login',
    });
    const response = createMockResponse();

    await controller.handleWebhook(request, response);

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      error: 'Webhook processing failed',
    });
  });
});
