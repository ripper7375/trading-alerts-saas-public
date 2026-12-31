import { createHash } from 'crypto';

import {
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';

import {
  sendEmail,
  sendPayoutDetailsChangedEmail,
  sendSampleTrialEndingReminderEmail,
  sendSampleTrialStartedEmail,
  sendSubscriptionConfirmationEmail,
} from '../email/email.util';
import {
  sendAffiliateCommissionEmail,
  sendCancellationEmail,
  sendPaymentFailedEmail,
  sendPaymentReceiptEmail,
  sendPrepaidExpiringReminderEmail,
  sendPlanSwitchScheduledEmail,
  sendResellerCodeRedeemedEmail,
  sendResellerCustomerWaitingEmail,
  sendResellerClaimClosedEmail,
  sendResellerCodeReportedEmail,
  sendResellerAdminQueueEmail,
  sendResellerAppealDecidedEmail,
  sendResellerAppealFiledEmail,
  sendSubscriptionCanceledEmail,
  sendSubscriptionResumedEmail,
  sendSubscriptionUpgradedEmail,
  sendTrialEndingReminderEmail,
} from '../email/subscription-email.util';
import { OutboxEventDto } from './dto/outbox-event.dto';
import { OutboxConsumerService } from './outbox-consumer.service';

jest.mock('../email/email.util', () => ({
  sendEmail: jest.fn(),
  sendSubscriptionConfirmationEmail: jest.fn(),
  sendPayoutDetailsChangedEmail: jest.fn(),
  sendSampleTrialEndingReminderEmail: jest.fn(),
  sendSampleTrialStartedEmail: jest.fn(),
}));
jest.mock('../email/subscription-email.util', () => ({
  sendAffiliateCommissionEmail: jest.fn(),
  sendCancellationEmail: jest.fn(),
  sendPaymentFailedEmail: jest.fn(),
  sendPaymentReceiptEmail: jest.fn(),
  sendPlanSwitchScheduledEmail: jest.fn(),
  sendSubscriptionCanceledEmail: jest.fn(),
  sendResellerCodeRedeemedEmail: jest.fn(),
  sendResellerCustomerWaitingEmail: jest.fn(),
  sendResellerClaimClosedEmail: jest.fn(),
  sendResellerCodeReportedEmail: jest.fn(),
  sendResellerAdminQueueEmail: jest.fn(),
  sendResellerAppealDecidedEmail: jest.fn(),
  sendResellerAppealFiledEmail: jest.fn(),
  sendSubscriptionResumedEmail: jest.fn(),
  sendSubscriptionUpgradedEmail: jest.fn(),
  sendTrialEndingReminderEmail: jest.fn(),
  sendPrepaidExpiringReminderEmail: jest.fn(),
}));

const mockSendSubscriptionConfirmationEmail =
  sendSubscriptionConfirmationEmail as jest.MockedFunction<
    typeof sendSubscriptionConfirmationEmail
  >;
const mockSendPayoutDetailsChangedEmail =
  sendPayoutDetailsChangedEmail as jest.MockedFunction<
    typeof sendPayoutDetailsChangedEmail
  >;
const mockSendCancellationEmail = sendCancellationEmail as jest.MockedFunction<
  typeof sendCancellationEmail
>;
const mockSendPaymentFailedEmail =
  sendPaymentFailedEmail as jest.MockedFunction<typeof sendPaymentFailedEmail>;
const mockSendPaymentReceiptEmail =
  sendPaymentReceiptEmail as jest.MockedFunction<
    typeof sendPaymentReceiptEmail
  >;
const mockSendSubscriptionCanceledEmail =
  sendSubscriptionCanceledEmail as jest.MockedFunction<
    typeof sendSubscriptionCanceledEmail
  >;
const mockSendResellerCodeRedeemedEmail =
  sendResellerCodeRedeemedEmail as jest.MockedFunction<
    typeof sendResellerCodeRedeemedEmail
  >;
const mockSendSubscriptionResumedEmail =
  sendSubscriptionResumedEmail as jest.MockedFunction<
    typeof sendSubscriptionResumedEmail
  >;
const mockSendSubscriptionUpgradedEmail =
  sendSubscriptionUpgradedEmail as jest.MockedFunction<
    typeof sendSubscriptionUpgradedEmail
  >;
const mockSendPlanSwitchScheduledEmail =
  sendPlanSwitchScheduledEmail as jest.MockedFunction<
    typeof sendPlanSwitchScheduledEmail
  >;
const mockSendAffiliateCommissionEmail =
  sendAffiliateCommissionEmail as jest.MockedFunction<
    typeof sendAffiliateCommissionEmail
  >;

function makeEvent(
  eventType: string,
  payload: Record<string, unknown> = {},
  aggregateId = 'user_1'
): OutboxEventDto {
  const dto = new OutboxEventDto();
  dto.id = 'evt_1';
  dto.aggregateType = 'User';
  dto.aggregateId = aggregateId;
  dto.eventType = eventType;
  dto.payload = payload;
  return dto;
}

/** An in-memory stand-in for the ioredis calls the consumer makes: SET (EX, NX), GET, DEL. */
class FakeRedis {
  readonly store = new Map<
    string,
    { value: string; ttl: number | undefined }
  >();
  failing = false;
  readonly set = jest.fn(
    async (
      key: string,
      value: string,
      ...flags: Array<string | number>
    ): Promise<'OK' | null> => {
      if (this.failing) throw new Error('redis down');
      const nx = flags.includes('NX');
      const exIndex = flags.indexOf('EX');
      const ttl = exIndex >= 0 ? (flags[exIndex + 1] as number) : undefined;
      if (nx && this.store.has(key)) return null;
      this.store.set(key, { value, ttl });
      return 'OK';
    }
  );
  readonly get = jest.fn(async (key: string): Promise<string | null> => {
    if (this.failing) throw new Error('redis down');
    return this.store.get(key)?.value ?? null;
  });
  readonly del = jest.fn(async (key: string): Promise<number> => {
    if (this.failing) throw new Error('redis down');
    return this.store.delete(key) ? 1 : 0;
  });
  /** PUBLISH, for the PRO countdown signal; `publishError` makes it reject. */
  publishError: Error | null = null;
  readonly publish = jest.fn(
    async (_channel: string, _message: string): Promise<number> => {
      if (this.publishError) throw this.publishError;
      return 1;
    }
  );
}

describe('OutboxConsumerService', () => {
  let service: OutboxConsumerService;
  let findUnique: jest.Mock;
  let createAlert: jest.Mock;
  let createNotification: jest.Mock;
  let redis: FakeRedis;
  let recordSubscribe: jest.Mock;
  let sendSubscribeCapi: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    // no marketing database, as in every environment that has not set one
    recordSubscribe = jest.fn().mockResolvedValue(null);
    sendSubscribeCapi = jest.fn().mockResolvedValue('SENT');
    findUnique = jest.fn();
    createAlert = jest.fn().mockResolvedValue({ id: 'alert_1' });
    createNotification = jest.fn().mockResolvedValue({ id: 'note_1' });
    const prisma = {
      user: { findUnique },
      securityAlert: { create: createAlert },
      notification: { create: createNotification },
    } as unknown as ConstructorParameters<typeof OutboxConsumerService>[0];
    redis = new FakeRedis();
    service = new OutboxConsumerService(
      prisma,
      {
        getClient: () => redis,
      } as unknown as ConstructorParameters<typeof OutboxConsumerService>[1],
      { recordSubscribe } as unknown as ConstructorParameters<
        typeof OutboxConsumerService
      >[2],
      { sendSubscribeCapi } as unknown as ConstructorParameters<
        typeof OutboxConsumerService
      >[3]
    );

    mockSendSubscriptionConfirmationEmail.mockResolvedValue({
      success: true,
    });
    mockSendCancellationEmail.mockResolvedValue({ success: true });
    mockSendPayoutDetailsChangedEmail.mockResolvedValue({ success: true });
    mockSendPaymentFailedEmail.mockResolvedValue({ success: true });
    mockSendPaymentReceiptEmail.mockResolvedValue({ success: true });
    mockSendSubscriptionCanceledEmail.mockResolvedValue({ success: true });
    mockSendSubscriptionResumedEmail.mockResolvedValue({ success: true });
    mockSendResellerCodeRedeemedEmail.mockResolvedValue({ success: true });
    mockSendSubscriptionUpgradedEmail.mockResolvedValue({ success: true });
    mockSendPlanSwitchScheduledEmail.mockResolvedValue({ success: true });
    mockSendAffiliateCommissionEmail.mockResolvedValue({ success: true });
    findUnique.mockResolvedValue({
      email: 'ada@example.com',
      name: 'Ada',
    });
  });

  it('dispatches TIER_UPGRADED to the subscription confirmation email with billingPeriod and priceUsd from the payload', async () => {
    const result = await service.processEvent(
      makeEvent('TIER_UPGRADED', {
        tier: 'PRO',
        billingPeriod: 'yearly',
        priceUsd: 350,
      })
    );
    expect(mockSendSubscriptionConfirmationEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada',
      'PRO',
      'yearly',
      350
    );
    expect(result).toEqual({ status: 'processed' });
  });

  it('passes a three_day billingPeriod on TIER_UPGRADED through to the confirmation email', async () => {
    await service.processEvent(
      makeEvent('TIER_UPGRADED', {
        tier: 'PRO',
        provider: 'DLOCAL',
        billingPeriod: 'three_day',
        priceUsd: 1.99,
      })
    );
    expect(mockSendSubscriptionConfirmationEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada',
      'PRO',
      'three_day',
      1.99
    );
  });

  describe('TIER_UPGRADED from a bank transfer', () => {
    const transfer = (extra: Record<string, unknown> = {}) =>
      makeEvent('TIER_UPGRADED', {
        tier: 'PRO',
        provider: 'BANK_TRANSFER',
        billingPeriod: 'four_month',
        priceUsd: 95,
        ...extra,
      });

    it('tells the customer how many days were kept and when PRO now ends, and prints no free trial', async () => {
      await service.processEvent(
        transfer({ carriedDays: 47, endsAt: '2027-05-31T00:00:00.000Z' })
      );
      expect(mockSendSubscriptionConfirmationEmail).toHaveBeenCalledWith(
        'ada@example.com',
        'Ada',
        'PRO',
        'four_month',
        95,
        undefined,
        {
          carry: { days: 47, endsAt: new Date('2027-05-31T00:00:00.000Z') },
          showTrial: false,
        }
      );
    });

    it('prints no free trial, and no days paragraph, when nothing was carried', async () => {
      await service.processEvent(transfer());
      expect(mockSendSubscriptionConfirmationEmail).toHaveBeenCalledWith(
        'ada@example.com',
        'Ada',
        'PRO',
        'four_month',
        95,
        undefined,
        { showTrial: false }
      );
    });

    it.each([
      ['no days', { endsAt: '2027-05-31T00:00:00.000Z' }],
      ['zero days', { carriedDays: 0, endsAt: '2027-05-31T00:00:00.000Z' }],
      [
        'a fractional day count',
        { carriedDays: 1.5, endsAt: '2027-05-31T00:00:00.000Z' },
      ],
      [
        'days that are not a number',
        { carriedDays: '47', endsAt: '2027-05-31T00:00:00.000Z' },
      ],
      [
        'an absurd day count',
        { carriedDays: 99999, endsAt: '2027-05-31T00:00:00.000Z' },
      ],
      ['no end date', { carriedDays: 47 }],
      ['an unreadable end date', { carriedDays: 47, endsAt: 'soon' }],
    ])(
      'still sends the confirmation, without the days paragraph, for %s',
      async (_label, extra) => {
        const result = await service.processEvent(transfer(extra));
        expect(result).toEqual({ status: 'processed' });
        expect(mockSendSubscriptionConfirmationEmail).toHaveBeenCalledWith(
          'ada@example.com',
          'Ada',
          'PRO',
          'four_month',
          95,
          undefined,
          { showTrial: false }
        );
      }
    );
  });

  it('prints the days paragraph for any payment whose event carries the days, and keeps the free trial line for a card', async () => {
    await service.processEvent(
      makeEvent('TIER_UPGRADED', {
        tier: 'PRO',
        provider: 'STRIPE',
        billingPeriod: 'yearly',
        priceUsd: 350,
        carriedDays: 3,
        endsAt: '2027-05-31T00:00:00.000Z',
      })
    );
    expect(mockSendSubscriptionConfirmationEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada',
      'PRO',
      'yearly',
      350,
      undefined,
      {
        carry: { days: 3, endsAt: new Date('2027-05-31T00:00:00.000Z') },
      }
    );
  });

  it('passes a four_month billingPeriod on TIER_UPGRADED through to the confirmation email (WP-A1)', async () => {
    await service.processEvent(
      makeEvent('TIER_UPGRADED', {
        tier: 'PRO',
        provider: 'STRIPE',
        billingPeriod: 'four_month',
        priceUsd: 95,
      })
    );
    expect(mockSendSubscriptionConfirmationEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada',
      'PRO',
      'four_month',
      95
    );
  });

  it('defaults TIER_UPGRADED to monthly billing when the payload has no billingPeriod, keeping its priceUsd', async () => {
    await service.processEvent(
      makeEvent('TIER_UPGRADED', {
        tier: 'PRO',
        provider: 'DLOCAL',
        priceUsd: 35,
      })
    );
    expect(mockSendSubscriptionConfirmationEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada',
      'PRO',
      'monthly',
      35
    );
  });

  it.each([
    ['is absent', {}],
    ['is a string', { priceUsd: '35' }],
    ['is zero', { priceUsd: 0 }],
    ['is negative', { priceUsd: -35 }],
    ['is not finite', { priceUsd: Infinity }],
  ])(
    'skips TIER_UPGRADED without sending when priceUsd %s',
    async (_label, extra) => {
      const result = await service.processEvent(
        makeEvent('TIER_UPGRADED', { tier: 'PRO', ...extra })
      );
      expect(result).toEqual({ status: 'skipped', reason: 'missing-price' });
      expect(mockSendSubscriptionConfirmationEmail).not.toHaveBeenCalled();
      expect(findUnique).not.toHaveBeenCalled();
      expect(redis.set).not.toHaveBeenCalled();
    }
  );

  it('dispatches SUBSCRIPTION_CANCELLED with cancelAt to the 4-arg canceled-email template', async () => {
    await service.processEvent(
      makeEvent('SUBSCRIPTION_CANCELLED', {
        tier: 'FREE',
        provider: 'STRIPE',
        cancelAt: '2026-08-15T00:00:00.000Z',
      })
    );
    expect(mockSendSubscriptionCanceledEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada',
      'PRO',
      new Date('2026-08-15T00:00:00.000Z')
    );
    expect(mockSendCancellationEmail).not.toHaveBeenCalled();
  });

  // Manage Subscription S2 (W3): a cancellation at the period end keeps PRO,
  // so money-service sends the date PRO ends and the same e-mail is used.
  it('dispatches a scheduled SUBSCRIPTION_CANCELLED (tier still PRO, cancelAt = the period end) to the canceled-email template', async () => {
    const result = await service.processEvent(
      makeEvent('SUBSCRIPTION_CANCELLED', {
        tier: 'PRO',
        subscriptionId: 'row_1',
        provider: 'STRIPE',
        cancelAt: '2026-11-21T00:00:00.000Z',
        scheduled: true,
      })
    );
    expect(result).toEqual({ status: 'processed' });
    expect(mockSendSubscriptionCanceledEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada',
      'PRO',
      new Date('2026-11-21T00:00:00.000Z')
    );
    expect(mockSendCancellationEmail).not.toHaveBeenCalled();
  });

  describe('SUBSCRIPTION_RESUMED (S2, W4)', () => {
    it('dispatches to the resumed e-mail with the renewal date', async () => {
      const result = await service.processEvent(
        makeEvent('SUBSCRIPTION_RESUMED', {
          tier: 'PRO',
          subscriptionId: 'row_1',
          provider: 'STRIPE',
          renewsAt: '2026-11-21T00:00:00.000Z',
        })
      );
      expect(result).toEqual({ status: 'processed' });
      expect(mockSendSubscriptionResumedEmail).toHaveBeenCalledWith(
        'ada@example.com',
        'Ada',
        'PRO',
        new Date('2026-11-21T00:00:00.000Z')
      );
    });

    it('is a known event type: it is not skipped as unrecognised', async () => {
      const result = await service.processEvent(
        makeEvent('SUBSCRIPTION_RESUMED', {
          renewsAt: '2026-11-21T00:00:00.000Z',
        })
      );
      expect(result).not.toEqual({
        status: 'skipped',
        reason: 'unrecognized-event-type',
      });
    });

    it.each([
      ['is absent', {}],
      ['is a number', { renewsAt: 1795305600 }],
      ['is not a date', { renewsAt: 'soon' }],
      ['is empty', { renewsAt: '' }],
    ])(
      'skips the event, without sending or claiming it, when renewsAt %s',
      async (_label, payload) => {
        const result = await service.processEvent(
          makeEvent('SUBSCRIPTION_RESUMED', payload)
        );
        expect(result).toEqual({
          status: 'skipped',
          reason: 'missing-renews-at',
        });
        expect(mockSendSubscriptionResumedEmail).not.toHaveBeenCalled();
        expect(findUnique).not.toHaveBeenCalled();
        expect(redis.set).not.toHaveBeenCalled();
      }
    );

    it('sends once when the publisher delivers the same event again (at-least-once)', async () => {
      const event = makeEvent('SUBSCRIPTION_RESUMED', {
        renewsAt: '2026-11-21T00:00:00.000Z',
      });

      const first = await service.processEvent(event);
      const second = await service.processEvent(event);

      expect(first).toEqual({ status: 'processed' });
      expect(second).toEqual({ status: 'skipped', reason: 'duplicate' });
      expect(mockSendSubscriptionResumedEmail).toHaveBeenCalledTimes(1);
    });

    it('lets the publisher retry when the send fails', async () => {
      mockSendSubscriptionResumedEmail.mockResolvedValue({
        success: false,
        error: 'resend down',
      });

      await expect(
        service.processEvent(
          makeEvent('SUBSCRIPTION_RESUMED', {
            renewsAt: '2026-11-21T00:00:00.000Z',
          })
        )
      ).rejects.toBeInstanceOf(InternalServerErrorException);
    });

    it('skips when the user cannot be found', async () => {
      findUnique.mockResolvedValue(null);

      const result = await service.processEvent(
        makeEvent('SUBSCRIPTION_RESUMED', {
          renewsAt: '2026-11-21T00:00:00.000Z',
        })
      );

      expect(result).toEqual({ status: 'skipped', reason: 'user-not-found' });
      expect(mockSendSubscriptionResumedEmail).not.toHaveBeenCalled();
    });
  });

  describe('claim on redeem notices', () => {
    const cases = [
      [
        'RESELLER_CUSTOMER_WAITING',
        { sequenceLabel: 'TON-001' },
        sendResellerCustomerWaitingEmail,
        ['TON-001'],
      ],
      [
        'RESELLER_CLAIM_CLOSED',
        { codeLast4: 'GHJK', partnerHandle: 'TON' },
        sendResellerClaimClosedEmail,
        ['GHJK', 'TON'],
      ],
      [
        'RESELLER_CODE_REPORTED',
        { kind: 'NOT_FOUND', handle: null },
        sendResellerCodeReportedEmail,
        ['NOT_FOUND', null],
      ],
      [
        'RESELLER_ADMIN_QUEUE',
        { pendingPayments: 3, waitingBuyers: 0 },
        sendResellerAdminQueueEmail,
        [3, 0],
      ],
      [
        'RESELLER_APPEAL_FILED',
        { partnerHandle: 'TON' },
        sendResellerAppealFiledEmail,
        ['TON'],
      ],
      [
        'RESELLER_APPEAL_FILED',
        { partnerHandle: null },
        sendResellerAppealFiledEmail,
        [null],
      ],
      [
        'RESELLER_APPEAL_DECIDED',
        { decision: 'GRANT', days: 30 },
        sendResellerAppealDecidedEmail,
        [true, 30],
      ],
      [
        'RESELLER_APPEAL_DECIDED',
        { decision: 'REJECT' },
        sendResellerAppealDecidedEmail,
        [false, null],
      ],
    ] as const;

    it.each(cases)(
      '%s is sent to the aggregate user',
      async (eventType, body, send, args) => {
        (send as jest.Mock).mockResolvedValue({ success: true });
        expect(
          await service.processEvent(makeEvent(eventType, { ...body }))
        ).toEqual({ status: 'processed' });
        expect(findUnique).toHaveBeenCalledWith(
          expect.objectContaining({ where: { id: 'user_1' } })
        );
        expect(send).toHaveBeenCalledWith('ada@example.com', 'Ada', ...args);
      }
    );

    it.each([
      ['RESELLER_CUSTOMER_WAITING', {}],
      ['RESELLER_CUSTOMER_WAITING', { sequenceLabel: 7 }],
      ['RESELLER_CLAIM_CLOSED', { codeLast4: 'GHJK' }],
      [
        'RESELLER_CLAIM_CLOSED',
        { codeLast4: 'DAVIN-TON-ABCDEFGHJK', partnerHandle: 'TON' },
      ],
      ['RESELLER_CODE_REPORTED', { kind: 'OTHER', handle: 'TON' }],
      ['RESELLER_ADMIN_QUEUE', { pendingPayments: '3', waitingBuyers: 0 }],
      ['RESELLER_ADMIN_QUEUE', { pendingPayments: -1, waitingBuyers: 0 }],
      ['RESELLER_APPEAL_DECIDED', { decision: 'MAYBE' }],
      ['RESELLER_APPEAL_DECIDED', { decision: 'GRANT' }],
    ])(
      'skips %s with payload %j as invalid, without claiming',
      async (eventType, body) => {
        expect(await service.processEvent(makeEvent(eventType, body))).toEqual({
          status: 'skipped',
          reason: 'invalid-payload',
        });
        expect(findUnique).not.toHaveBeenCalled();
        expect(redis.set).not.toHaveBeenCalled();
      }
    );
  });

  describe('RESELLER_CODE_REDEEMED (Reseller M2b)', () => {
    const payload = (over: Record<string, unknown> = {}) => ({
      expiresAt: '2027-01-15T12:00:00.000Z',
      durationDays: 30,
      codeLast4: 'GHJK',
      ...over,
    });

    it('dispatches to the localized pass e-mail with the days and the end date, and nothing else', async () => {
      const result = await service.processEvent(
        makeEvent('RESELLER_CODE_REDEEMED', payload())
      );
      expect(result).toEqual({ status: 'processed' });
      expect(mockSendResellerCodeRedeemedEmail).toHaveBeenCalledWith(
        'ada@example.com',
        'Ada',
        30,
        new Date('2027-01-15T12:00:00.000Z')
      );
    });

    it('is a known event type and NOT a priced one: it sends with no priceUsd', async () => {
      const result = await service.processEvent(
        makeEvent('RESELLER_CODE_REDEEMED', payload())
      );
      expect(result).not.toEqual({
        status: 'skipped',
        reason: 'unrecognized-event-type',
      });
      expect(result).not.toEqual({
        status: 'skipped',
        reason: 'missing-price',
      });
    });

    it.each([
      ['no payload', {}],
      ['expiresAt is a number', payload({ expiresAt: 1800000000 })],
      ['expiresAt is not a date', payload({ expiresAt: 'soon' })],
      ['durationDays is missing', payload({ durationDays: undefined })],
      ['durationDays is a string', payload({ durationDays: '30' })],
      ['durationDays is 0', payload({ durationDays: 0 })],
      ['durationDays is fractional', payload({ durationDays: 1.5 })],
      ['durationDays is above 365', payload({ durationDays: 366 })],
    ])(
      'skips cleanly, without sending or claiming, when %s',
      async (_label, body) => {
        const result = await service.processEvent(
          makeEvent('RESELLER_CODE_REDEEMED', body)
        );
        expect(result).toEqual({
          status: 'skipped',
          reason: 'invalid-payload',
        });
        expect(mockSendResellerCodeRedeemedEmail).not.toHaveBeenCalled();
        expect(findUnique).not.toHaveBeenCalled();
        expect(redis.set).not.toHaveBeenCalled();
      }
    );

    it('sends once when the publisher delivers the same event again', async () => {
      const event = makeEvent('RESELLER_CODE_REDEEMED', payload());
      expect(await service.processEvent(event)).toEqual({
        status: 'processed',
      });
      expect(await service.processEvent(event)).toEqual({
        status: 'skipped',
        reason: 'duplicate',
      });
      expect(mockSendResellerCodeRedeemedEmail).toHaveBeenCalledTimes(1);
    });

    it('lets the publisher retry when the send fails', async () => {
      mockSendResellerCodeRedeemedEmail.mockResolvedValue({
        success: false,
        error: 'resend down',
      });
      await expect(
        service.processEvent(makeEvent('RESELLER_CODE_REDEEMED', payload()))
      ).rejects.toBeInstanceOf(InternalServerErrorException);
    });

    it('skips when the user cannot be found', async () => {
      findUnique.mockResolvedValue(null);
      const result = await service.processEvent(
        makeEvent('RESELLER_CODE_REDEEMED', payload())
      );
      expect(result).toEqual({ status: 'skipped', reason: 'user-not-found' });
      expect(mockSendResellerCodeRedeemedEmail).not.toHaveBeenCalled();
    });
  });

  describe('PRO time signal (PRO countdown, Phase 3)', () => {
    const redeemedPayload = {
      expiresAt: '2027-01-15T12:00:00.000Z',
      durationDays: 30,
      codeLast4: 'GHJK',
    };
    const SIGNAL = ['pro-time:changed', '{"userId":"user_1"}'];

    it("signals the user's open meter when a code is redeemed", async () => {
      const result = await service.processEvent(
        makeEvent('RESELLER_CODE_REDEEMED', redeemedPayload)
      );
      expect(result).toEqual({ status: 'processed' });
      expect(redis.publish).toHaveBeenCalledTimes(1);
      expect(redis.publish).toHaveBeenCalledWith(...SIGNAL);
    });

    it('signals when a plan is withdrawn', async () => {
      const result = await service.processEvent(makeEvent('TIER_DOWNGRADED'));
      expect(result).toEqual({ status: 'processed' });
      expect(redis.publish).toHaveBeenCalledTimes(1);
      expect(redis.publish).toHaveBeenCalledWith(...SIGNAL);
    });

    it('signals even when the e-mail payload is unusable', async () => {
      const result = await service.processEvent(
        makeEvent('RESELLER_CODE_REDEEMED', {})
      );
      expect(result).toEqual({ status: 'skipped', reason: 'invalid-payload' });
      expect(redis.publish).toHaveBeenCalledTimes(1);
      expect(redis.publish).toHaveBeenCalledWith(...SIGNAL);
    });

    it('does not signal any other event type, or an event with no user', async () => {
      await service.processEvent(
        makeEvent('TIER_UPGRADED', { billingPeriod: 'monthly', priceUsd: 9 })
      );
      await service.processEvent(makeEvent('PAYMENT_SUCCEEDED'));
      await service.processEvent(makeEvent('SUBSCRIPTION_CANCELLED'));
      await service.processEvent(makeEvent('TIER_DOWNGRADED', {}, ''));
      expect(redis.publish).not.toHaveBeenCalled();
    });

    it('signals before the e-mail is sent', async () => {
      await service.processEvent(
        makeEvent('RESELLER_CODE_REDEEMED', redeemedPayload)
      );
      const publishedAt = redis.publish.mock.invocationCallOrder[0] ?? 0;
      const sentAt =
        mockSendResellerCodeRedeemedEmail.mock.invocationCallOrder[0] ?? 0;
      expect(publishedAt).toBeGreaterThan(0);
      expect(publishedAt).toBeLessThan(sentAt);
    });

    it('a rejecting publish changes nothing: the e-mail is sent, the event is done, one warning without the payload', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      redis.publishError = new Error('redis down');

      const result = await service.processEvent(
        makeEvent('RESELLER_CODE_REDEEMED', redeemedPayload)
      );

      expect(result).toEqual({ status: 'processed' });
      expect(mockSendResellerCodeRedeemedEmail).toHaveBeenCalledTimes(1);
      expect(redis.store.get('outbox-consumer:event:evt_1')?.value).toBe(
        'done'
      );
      const signalWarnings = warn.mock.calls.filter((call) =>
        String(call[0]).includes('signal')
      );
      expect(signalWarnings).toHaveLength(1);
      expect(JSON.stringify(signalWarnings[0])).toContain('evt_1');
      expect(JSON.stringify(signalWarnings[0])).not.toContain('GHJK');
      warn.mockRestore();
    });

    it('a throwing getClient changes nothing', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      let calls = 0;
      const brittle = new OutboxConsumerService(
        {
          user: { findUnique },
          securityAlert: { create: createAlert },
          notification: { create: createNotification },
        } as unknown as ConstructorParameters<typeof OutboxConsumerService>[0],
        {
          getClient: () => {
            calls += 1;
            if (calls === 1) throw new Error('no client');
            return redis;
          },
        } as unknown as ConstructorParameters<typeof OutboxConsumerService>[1],
        { recordSubscribe } as unknown as ConstructorParameters<
          typeof OutboxConsumerService
        >[2],
        { sendSubscribeCapi } as unknown as ConstructorParameters<
          typeof OutboxConsumerService
        >[3]
      );

      const result = await brittle.processEvent(
        makeEvent('RESELLER_CODE_REDEEMED', redeemedPayload)
      );

      expect(result).toEqual({ status: 'processed' });
      expect(mockSendResellerCodeRedeemedEmail).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });

    it('signals again for a redelivered event (harmless; the client coalesces)', async () => {
      const event = makeEvent('RESELLER_CODE_REDEEMED', redeemedPayload);
      expect(await service.processEvent(event)).toEqual({
        status: 'processed',
      });
      expect(await service.processEvent(event)).toEqual({
        status: 'skipped',
        reason: 'duplicate',
      });
      expect(redis.publish).toHaveBeenCalledTimes(2);
      expect(mockSendResellerCodeRedeemedEmail).toHaveBeenCalledTimes(1);
    });
  });

  describe('SUBSCRIPTION_UPGRADED (S3, W5a)', () => {
    const payload = (over: Record<string, unknown> = {}) => ({
      tier: 'PRO',
      subscriptionId: 'row_1',
      provider: 'STRIPE',
      amountChargedUsd: 270.35,
      yearlyPriceUsd: 290,
      nextBillingDate: '2027-10-31T03:15:00.000Z',
      inTrial: false,
      ...over,
    });

    it('dispatches to the upgraded e-mail with the amount charged, the yearly price and the next billing date', async () => {
      const result = await service.processEvent(
        makeEvent('SUBSCRIPTION_UPGRADED', payload())
      );
      expect(result).toEqual({ status: 'processed' });
      expect(mockSendSubscriptionUpgradedEmail).toHaveBeenCalledWith(
        'ada@example.com',
        'Ada',
        'PRO',
        270.35,
        290,
        new Date('2027-10-31T03:15:00.000Z'),
        false
      );
    });

    it('a free-trial switch charged nothing: 0 is a valid amount and the trial flag reaches the e-mail', async () => {
      await service.processEvent(
        makeEvent(
          'SUBSCRIPTION_UPGRADED',
          payload({ amountChargedUsd: 0, inTrial: true })
        )
      );
      expect(mockSendSubscriptionUpgradedEmail).toHaveBeenCalledWith(
        'ada@example.com',
        'Ada',
        'PRO',
        0,
        290,
        new Date('2027-10-31T03:15:00.000Z'),
        true
      );
    });

    it('reads anything but true as not in a trial', async () => {
      await service.processEvent(
        makeEvent('SUBSCRIPTION_UPGRADED', payload({ inTrial: 'yes' }))
      );
      expect(mockSendSubscriptionUpgradedEmail.mock.calls[0]![6]).toBe(false);
    });

    it('is a known event type: it is not skipped as unrecognised', async () => {
      const result = await service.processEvent(
        makeEvent('SUBSCRIPTION_UPGRADED', payload())
      );
      expect(result).not.toEqual({
        status: 'skipped',
        reason: 'unrecognized-event-type',
      });
    });

    it.each([
      ['no amount charged', { amountChargedUsd: undefined }],
      ['a negative amount charged', { amountChargedUsd: -1 }],
      ['an amount charged that is not a number', { amountChargedUsd: '270' }],
      ['no yearly price', { yearlyPriceUsd: undefined }],
      ['a yearly price of 0', { yearlyPriceUsd: 0 }],
      ['no billing date', { nextBillingDate: undefined }],
      ['a billing date that is not a date', { nextBillingDate: 'soon' }],
    ])(
      'skips the event, without sending or claiming it, with %s',
      async (_label, over) => {
        const result = await service.processEvent(
          makeEvent('SUBSCRIPTION_UPGRADED', payload(over))
        );
        expect(result).toEqual({
          status: 'skipped',
          reason: 'missing-upgrade-details',
        });
        expect(mockSendSubscriptionUpgradedEmail).not.toHaveBeenCalled();
        expect(findUnique).not.toHaveBeenCalled();
        expect(redis.set).not.toHaveBeenCalled();
      }
    );

    it('sends once when the publisher delivers the same event again (at-least-once)', async () => {
      const event = makeEvent('SUBSCRIPTION_UPGRADED', payload());
      const first = await service.processEvent(event);
      const second = await service.processEvent(event);
      expect(first).toEqual({ status: 'processed' });
      expect(second).toEqual({ status: 'skipped', reason: 'duplicate' });
      expect(mockSendSubscriptionUpgradedEmail).toHaveBeenCalledTimes(1);
    });

    it('lets the publisher retry when the send fails', async () => {
      mockSendSubscriptionUpgradedEmail.mockResolvedValue({
        success: false,
        error: 'resend down',
      });
      await expect(
        service.processEvent(makeEvent('SUBSCRIPTION_UPGRADED', payload()))
      ).rejects.toBeInstanceOf(InternalServerErrorException);
    });

    it('skips when the user cannot be found', async () => {
      findUnique.mockResolvedValue(null);
      const result = await service.processEvent(
        makeEvent('SUBSCRIPTION_UPGRADED', payload())
      );
      expect(result).toEqual({ status: 'skipped', reason: 'user-not-found' });
      expect(mockSendSubscriptionUpgradedEmail).not.toHaveBeenCalled();
    });
  });

  describe('SUBSCRIPTION_DOWNGRADE_SCHEDULED (S3, W5b)', () => {
    const payload = (over: Record<string, unknown> = {}) => ({
      tier: 'PRO',
      subscriptionId: 'row_1',
      provider: 'STRIPE',
      effectiveAt: '2027-10-31T00:00:00.000Z',
      monthlyPriceUsd: 29,
      ...over,
    });

    it('dispatches to the switch-scheduled e-mail with the switch date and the monthly price', async () => {
      const result = await service.processEvent(
        makeEvent('SUBSCRIPTION_DOWNGRADE_SCHEDULED', payload())
      );
      expect(result).toEqual({ status: 'processed' });
      expect(mockSendPlanSwitchScheduledEmail).toHaveBeenCalledWith(
        'ada@example.com',
        'Ada',
        'PRO',
        new Date('2027-10-31T00:00:00.000Z'),
        29
      );
    });

    it('is a known event type: it is not skipped as unrecognised', async () => {
      const result = await service.processEvent(
        makeEvent('SUBSCRIPTION_DOWNGRADE_SCHEDULED', payload())
      );
      expect(result).not.toEqual({
        status: 'skipped',
        reason: 'unrecognized-event-type',
      });
    });

    it.each([
      ['no switch date', { effectiveAt: undefined }],
      ['a switch date that is not a date', { effectiveAt: 'soon' }],
      ['a switch date that is a number', { effectiveAt: 1795305600 }],
      ['no monthly price', { monthlyPriceUsd: undefined }],
      ['a monthly price of 0', { monthlyPriceUsd: 0 }],
      ['a monthly price that is not a number', { monthlyPriceUsd: '29' }],
    ])(
      'skips the event, without sending or claiming it, with %s',
      async (_label, over) => {
        const result = await service.processEvent(
          makeEvent('SUBSCRIPTION_DOWNGRADE_SCHEDULED', payload(over))
        );
        expect(result).toEqual({
          status: 'skipped',
          reason: 'missing-switch-details',
        });
        expect(mockSendPlanSwitchScheduledEmail).not.toHaveBeenCalled();
        expect(findUnique).not.toHaveBeenCalled();
        expect(redis.set).not.toHaveBeenCalled();
      }
    );

    it('sends once when the publisher delivers the same event again (at-least-once)', async () => {
      const event = makeEvent('SUBSCRIPTION_DOWNGRADE_SCHEDULED', payload());
      await service.processEvent(event);
      const second = await service.processEvent(event);
      expect(second).toEqual({ status: 'skipped', reason: 'duplicate' });
      expect(mockSendPlanSwitchScheduledEmail).toHaveBeenCalledTimes(1);
    });

    it('lets the publisher retry when the send fails', async () => {
      mockSendPlanSwitchScheduledEmail.mockResolvedValue({
        success: false,
        error: 'resend down',
      });
      await expect(
        service.processEvent(
          makeEvent('SUBSCRIPTION_DOWNGRADE_SCHEDULED', payload())
        )
      ).rejects.toBeInstanceOf(InternalServerErrorException);
    });

    it('does not send the cancellation or the upgrade mail', async () => {
      await service.processEvent(
        makeEvent('SUBSCRIPTION_DOWNGRADE_SCHEDULED', payload())
      );
      expect(mockSendCancellationEmail).not.toHaveBeenCalled();
      expect(mockSendSubscriptionUpgradedEmail).not.toHaveBeenCalled();
    });
  });

  it('dispatches SUBSCRIPTION_CANCELLED without cancelAt to the 2-arg cancellation email', async () => {
    await service.processEvent(
      makeEvent('SUBSCRIPTION_CANCELLED', { tier: 'FREE' })
    );
    expect(mockSendCancellationEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada'
    );
    expect(mockSendSubscriptionCanceledEmail).not.toHaveBeenCalled();
  });

  it('dispatches TIER_DOWNGRADED to the cancellation email', async () => {
    await service.processEvent(
      makeEvent('TIER_DOWNGRADED', { tier: 'FREE', reason: 'EXPIRED' })
    );
    expect(mockSendCancellationEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada'
    );
  });

  it('dispatches PAYMENT_FAILED with the failure reason, the subscriber price and the billing period', async () => {
    await service.processEvent(
      makeEvent('PAYMENT_FAILED', {
        provider: 'STRIPE',
        failureReason: 'Card declined',
        billingPeriod: 'yearly',
        priceUsd: 350,
      })
    );
    expect(mockSendPaymentFailedEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada',
      'Card declined',
      350,
      'yearly',
      undefined,
      false
    );
  });

  it('passes a three_day billingPeriod on PAYMENT_FAILED through to the payment failed email', async () => {
    await service.processEvent(
      makeEvent('PAYMENT_FAILED', {
        provider: 'DLOCAL',
        failureReason: 'Card declined',
        billingPeriod: 'three_day',
        priceUsd: 1.99,
      })
    );
    expect(mockSendPaymentFailedEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada',
      'Card declined',
      1.99,
      'three_day',
      undefined,
      false
    );
  });

  it('passes a four_month billingPeriod on PAYMENT_FAILED through to the payment failed email (WP-A1)', async () => {
    await service.processEvent(
      makeEvent('PAYMENT_FAILED', {
        provider: 'STRIPE',
        failureReason: 'Card declined',
        billingPeriod: 'four_month',
        priceUsd: 95,
      })
    );
    expect(mockSendPaymentFailedEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada',
      'Card declined',
      95,
      'four_month',
      undefined,
      false
    );
  });

  it('shows a PAYMENT_FAILED without a billingPeriod as monthly', async () => {
    await service.processEvent(
      makeEvent('PAYMENT_FAILED', {
        provider: 'STRIPE',
        failureReason: 'Card declined',
        priceUsd: 35,
      })
    );
    expect(mockSendPaymentFailedEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada',
      'Card declined',
      35,
      'monthly',
      undefined,
      false
    );
  });

  it('asks for the monthly-plan warning when money-service marks the event', async () => {
    await service.processEvent(
      makeEvent('PAYMENT_FAILED', {
        provider: 'STRIPE',
        failureReason: 'Card declined',
        billingPeriod: 'monthly',
        priceUsd: 35,
        monthlyAtRisk: true,
      })
    );
    expect(mockSendPaymentFailedEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada',
      'Card declined',
      35,
      'monthly',
      undefined,
      true
    );
  });

  it('skips PAYMENT_FAILED without sending when the payload has no usable priceUsd', async () => {
    const result = await service.processEvent(
      makeEvent('PAYMENT_FAILED', {
        provider: 'STRIPE',
        failureReason: 'Card declined',
      })
    );
    expect(result).toEqual({ status: 'skipped', reason: 'missing-price' });
    expect(mockSendPaymentFailedEmail).not.toHaveBeenCalled();
  });

  it('dispatches PAYMENT_SUCCEEDED with the amount and next billing date', async () => {
    await service.processEvent(
      makeEvent('PAYMENT_SUCCEEDED', {
        provider: 'STRIPE',
        amountPaidUsd: 29,
        nextBillingDate: '2026-09-01T00:00:00.000Z',
      })
    );
    expect(mockSendPaymentReceiptEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada',
      29,
      new Date('2026-09-01T00:00:00.000Z')
    );
  });

  describe('Subscribe for a paid invoice (TA-T5)', () => {
    const sha = (value: string): string =>
      createHash('sha256').update(value).digest('hex');
    const EVENT_ID = `Subscribe:${sha('in_1')}`;
    const PAID = {
      provider: 'STRIPE',
      amountPaidUsd: 29,
      nextBillingDate: '2026-09-01T00:00:00.000Z',
      invoiceId: 'in_1',
      currency: 'USD',
    };
    const RECORDED = {
      eventCreated: true,
      capiDue: true,
      sourceDomain: 'davintrade.app',
      countryCode: 'TH',
      fbp: 'fb.1.1.1',
      fbc: null,
    };
    const paid = (payload: Record<string, unknown> = PAID): OutboxEventDto =>
      makeEvent('PAYMENT_SUCCEEDED', payload);

    let warn: jest.SpyInstance;

    beforeEach(() => {
      recordSubscribe.mockResolvedValue(RECORDED);
      warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => warn.mockRestore());

    it('records the first paid invoice under hashes and sends it', async () => {
      await expect(service.processEvent(paid())).resolves.toEqual({
        status: 'processed',
      });

      expect(recordSubscribe).toHaveBeenCalledWith({
        externalIdHash: sha('user_1'),
        eventId: EVENT_ID,
        valueUsd: 29,
        currency: 'USD',
      });
      expect(sendSubscribeCapi).toHaveBeenCalledWith({
        eventId: EVENT_ID,
        externalIdHash: sha('user_1'),
        email: 'ada@example.com',
        amountPaid: 29,
        currency: 'USD',
        sourceDomain: 'davintrade.app',
        countryCode: 'TH',
        fbp: 'fb.1.1.1',
        fbc: null,
      });
    });

    it('starts only after the receipt is sent and the event is marked done', async () => {
      const seen: unknown[] = [];
      recordSubscribe.mockImplementation(async () => {
        seen.push(
          mockSendPaymentReceiptEmail.mock.calls.length,
          redis.store.get('outbox-consumer:event:evt_1')?.value
        );
        return RECORDED;
      });

      await service.processEvent(paid());

      expect(seen).toEqual([1, 'done']);
    });

    it.each([
      [
        'no consented session, or not the first invoice',
        { eventCreated: false, capiDue: false },
      ],
      ['no marketing database', null],
    ])('sends nothing to Meta: %s', async (_label, result) => {
      recordSubscribe.mockResolvedValue(result);

      await expect(service.processEvent(paid())).resolves.toEqual({
        status: 'processed',
      });

      expect(sendSubscribeCapi).not.toHaveBeenCalled();
    });

    it.each([
      ['a dLocal payment', { ...PAID, provider: 'DLOCAL' }],
      [
        'an event from before money-service sent the invoice id',
        { ...PAID, invoiceId: undefined },
      ],
      ['an empty invoice id', { ...PAID, invoiceId: '' }],
      ['a zero amount', { ...PAID, amountPaidUsd: 0 }],
      ['an amount sent as text', { ...PAID, amountPaidUsd: '29' }],
      ['no currency', { ...PAID, currency: undefined }],
    ])(
      'reports nothing for %s, and still sends the receipt',
      async (_label, payload) => {
        await service.processEvent(paid(payload));

        expect(mockSendPaymentReceiptEmail).toHaveBeenCalledTimes(1);
        expect(recordSubscribe).not.toHaveBeenCalled();
      }
    );

    it('reports nothing for another event type with the same fields', async () => {
      await service.processEvent(makeEvent('TIER_DOWNGRADED', PAID));

      expect(recordSubscribe).not.toHaveBeenCalled();
    });

    it('reports nothing when the receipt could not be sent', async () => {
      mockSendPaymentReceiptEmail.mockResolvedValue({ success: false });

      await expect(service.processEvent(paid())).rejects.toThrow(
        InternalServerErrorException
      );

      expect(recordSubscribe).not.toHaveBeenCalled();
    });

    it('reports nothing again on a redelivery of a finished event', async () => {
      await service.processEvent(paid());
      await service.processEvent(paid());

      expect(mockSendPaymentReceiptEmail).toHaveBeenCalledTimes(1);
      expect(recordSubscribe).toHaveBeenCalledTimes(1);
    });

    it('still reports when Redis is down: the database dedupes', async () => {
      redis.failing = true;

      await service.processEvent(paid());

      expect(recordSubscribe).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['the marketing database', () => recordSubscribe],
      ['the Meta send', () => sendSubscribeCapi],
    ])(
      'answers processed when %s fails, logging a code only',
      async (_label, mock) => {
        mock().mockRejectedValue(
          Object.assign(new Error('connect to db.example.test refused'), {
            code: 'ECONNREFUSED',
          })
        );

        await expect(service.processEvent(paid())).resolves.toEqual({
          status: 'processed',
        });

        expect(mockSendPaymentReceiptEmail).toHaveBeenCalledTimes(1);
        const logged = JSON.stringify(warn.mock.calls);
        expect(logged).toContain('ECONNREFUSED');
        expect(logged).not.toContain('db.example.test');
        expect(logged).not.toContain('ada@example.com');
      }
    );

    it('answers before the publisher gives up when tracking hangs', async () => {
      jest.useFakeTimers();
      try {
        recordSubscribe.mockReturnValue(new Promise(() => undefined));
        let result: unknown;
        const done = service.processEvent(paid()).then((r) => {
          result = r;
        });

        // money-service's publisher aborts a delivery after 15 s
        await jest.advanceTimersByTimeAsync(10_000);

        expect(result).toEqual({ status: 'processed' });
        await done;
      } finally {
        jest.useRealTimers();
      }
    });
  });

  it('dispatches COMMISSION_CREDITED to the affiliate commission email, resolving the recipient from aggregateId (F50)', async () => {
    findUnique.mockResolvedValue({
      email: 'affiliate@example.com',
      name: 'Affiliate Ada',
    });

    const result = await service.processEvent(
      makeEvent(
        'COMMISSION_CREDITED',
        {
          commissionId: 'comm_1',
          commissionAmount: 5.8,
          totalEarnings: 123.45,
          code: 'AFF10',
          provider: 'STRIPE',
        },
        'affiliate_user_1'
      )
    );

    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 'affiliate_user_1' },
      select: { email: true, name: true },
    });
    expect(mockSendAffiliateCommissionEmail).toHaveBeenCalledWith(
      'affiliate@example.com',
      'Affiliate Ada',
      'AFF10',
      5.8,
      123.45
    );
    expect(result).toEqual({ status: 'processed' });
  });

  describe('PAYOUT_DETAILS_CHANGED (WS-9, CODE-06A)', () => {
    const payload = {
      affiliateProfileId: 'aff_profile_1',
      changeKind: 'REPLACED',
      changedAt: '2026-10-23T09:30:00.000Z',
      holdUntil: '2026-10-26T09:30:00.000Z',
      holdHours: 72,
    };

    it('sends the notice to the User named by aggregateId, with the moments and the length of the hold', async () => {
      findUnique.mockResolvedValue({
        email: 'affiliate@example.com',
        name: 'Affiliate Ada',
      });

      const result = await service.processEvent(
        makeEvent('PAYOUT_DETAILS_CHANGED', payload, 'affiliate_user_1')
      );

      expect(findUnique).toHaveBeenCalledWith({
        where: { id: 'affiliate_user_1' },
        select: { email: true, name: true },
      });
      expect(mockSendPayoutDetailsChangedEmail).toHaveBeenCalledWith(
        'affiliate@example.com',
        'Affiliate Ada',
        {
          changedAt: new Date('2026-10-23T09:30:00.000Z'),
          holdUntil: new Date('2026-10-26T09:30:00.000Z'),
          holdHours: 72,
          accountKind: 'AFFILIATE',
        }
      );
      expect(result).toEqual({ status: 'processed' });
    });

    it.each([
      ['omitted (an older money-service build)', {}, 'AFFILIATE', 'affiliate'],
      ["'AFFILIATE'", { accountKind: 'AFFILIATE' }, 'AFFILIATE', 'affiliate'],
      [
        "'RESELLER'",
        { accountKind: 'RESELLER' },
        'RESELLER',
        'DavinTrade reseller',
      ],
    ])(
      'words the e-mail and the alert for accountKind %s',
      async (_label, extra, accountKind, account) => {
        const result = await service.processEvent(
          makeEvent('PAYOUT_DETAILS_CHANGED', { ...payload, ...extra })
        );

        expect(result).toEqual({ status: 'processed' });
        expect(mockSendPayoutDetailsChangedEmail).toHaveBeenCalledWith(
          expect.any(String),
          expect.any(String),
          expect.objectContaining({ accountKind })
        );
        const data = (
          createAlert.mock.calls[0][0] as { data: Record<string, unknown> }
        ).data;
        expect(data['message']).toBe(
          `Payout details were added or changed on your ${account} account. Payouts to them are on hold for 72 hours. If this was not you, secure your account now.`
        );
      }
    );

    it('then writes the in-app alert for the same User, with no bank detail in it', async () => {
      await service.processEvent(
        makeEvent('PAYOUT_DETAILS_CHANGED', payload, 'affiliate_user_1')
      );

      expect(createAlert).toHaveBeenCalledTimes(1);
      const data = (
        createAlert.mock.calls[0][0] as { data: Record<string, unknown> }
      ).data;
      expect(data).toMatchObject({
        userId: 'affiliate_user_1',
        type: 'PAYOUT_DETAILS_CHANGED',
        title: 'Payout Details Changed',
        emailSent: true,
      });
      expect(data['emailSentAt']).toBeInstanceOf(Date);
      expect(String(data['message'])).toContain('72 hours');
      expect(JSON.stringify(data)).not.toContain('aff_profile_1');
      // the e-mail went out first
      expect(
        mockSendPayoutDetailsChangedEmail.mock.invocationCallOrder[0]
      ).toBeLessThan(createAlert.mock.invocationCallOrder[0] as number);
    });

    it('writes no alert, and lets the publisher retry, when the e-mail fails', async () => {
      mockSendPayoutDetailsChangedEmail.mockResolvedValue({
        success: false,
        error: 'Resend API error',
      });

      await expect(
        service.processEvent(makeEvent('PAYOUT_DETAILS_CHANGED', payload))
      ).rejects.toThrow(InternalServerErrorException);
      expect(createAlert).not.toHaveBeenCalled();
    });

    it('does not fail, and does not send twice, when only the alert write fails', async () => {
      createAlert.mockRejectedValue(new Error('database down'));

      const result = await service.processEvent(
        makeEvent('PAYOUT_DETAILS_CHANGED', payload)
      );
      const again = await service.processEvent(
        makeEvent('PAYOUT_DETAILS_CHANGED', payload)
      );

      expect(result).toEqual({ status: 'processed' });
      expect(again).toEqual({ status: 'skipped', reason: 'duplicate' });
      expect(mockSendPayoutDetailsChangedEmail).toHaveBeenCalledTimes(1);
    });

    it('sends and writes once when the publisher delivers the event twice', async () => {
      await service.processEvent(makeEvent('PAYOUT_DETAILS_CHANGED', payload));
      const again = await service.processEvent(
        makeEvent('PAYOUT_DETAILS_CHANGED', payload)
      );

      expect(again).toEqual({ status: 'skipped', reason: 'duplicate' });
      expect(mockSendPayoutDetailsChangedEmail).toHaveBeenCalledTimes(1);
      expect(createAlert).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['no dates', {}],
      ['an unreadable changedAt', { ...payload, changedAt: 'yesterday' }],
      ['no holdUntil', { ...payload, holdUntil: undefined }],
      ['a non-numeric holdHours', { ...payload, holdHours: '72' }],
      ['a non-positive holdHours', { ...payload, holdHours: 0 }],
      ['an unknown accountKind', { ...payload, accountKind: 'ADMIN' }],
      ['a lower-case accountKind', { ...payload, accountKind: 'reseller' }],
      ['a null accountKind', { ...payload, accountKind: null }],
    ])(
      'skips an event with %s instead of sending a wrong notice',
      async (_label, bad) => {
        const result = await service.processEvent(
          makeEvent('PAYOUT_DETAILS_CHANGED', bad as Record<string, unknown>)
        );

        expect(result).toEqual({
          status: 'skipped',
          reason: 'invalid-payload',
        });
        expect(mockSendPayoutDetailsChangedEmail).not.toHaveBeenCalled();
        expect(createAlert).not.toHaveBeenCalled();
      }
    );

    it('skips when the User is gone, without a claim, an e-mail or an alert', async () => {
      findUnique.mockResolvedValue(null);

      const result = await service.processEvent(
        makeEvent('PAYOUT_DETAILS_CHANGED', payload)
      );

      expect(result).toEqual({ status: 'skipped', reason: 'user-not-found' });
      expect(mockSendPayoutDetailsChangedEmail).not.toHaveBeenCalled();
      expect(createAlert).not.toHaveBeenCalled();
    });
  });

  it('skips an unrecognized eventType without throwing', async () => {
    const result = await service.processEvent(
      makeEvent('SOME_FUTURE_EVENT', {})
    );
    expect(result).toEqual({
      status: 'skipped',
      reason: 'unrecognized-event-type',
    });
    expect(findUnique).not.toHaveBeenCalled();
  });

  describe('skip warnings never use event data as the format string', () => {
    let warn: jest.SpyInstance;

    beforeEach(() => {
      warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => warn.mockRestore());

    it.each([
      ['an unrecognized eventType', '%s%d%o-SOME_FUTURE_EVENT'],
      ['a priced event without priceUsd', 'PAYMENT_FAILED'],
      ['a payout event without dates', 'PAYOUT_DETAILS_CHANGED'],
      ['a resume event without renewsAt', 'SUBSCRIPTION_RESUMED'],
      ['an upgrade event without details', 'SUBSCRIPTION_UPGRADED'],
      ['a downgrade event without details', 'SUBSCRIPTION_DOWNGRADE_SCHEDULED'],
    ])(
      'passes a constant message and the eventType as data for %s',
      async (_label, eventType) => {
        const result = await service.processEvent(makeEvent(eventType, {}));

        expect(result.status).toBe('skipped');
        expect(warn).toHaveBeenCalledTimes(1);
        const [message, details] = warn.mock.calls[0] as [
          string,
          Record<string, unknown>,
        ];
        expect(message).toMatch(/^\[Outbox\] [A-Za-z ,-]+$/);
        expect(message).not.toContain(eventType);
        expect(details).toEqual(
          expect.objectContaining({ outboxEventId: 'evt_1', eventType })
        );
      }
    );
  });

  it('skips when the user is not found', async () => {
    findUnique.mockResolvedValue(null);
    const result = await service.processEvent(
      makeEvent('TIER_DOWNGRADED', {}, 'missing_user')
    );
    expect(result).toEqual({ status: 'skipped', reason: 'user-not-found' });
    expect(mockSendCancellationEmail).not.toHaveBeenCalled();
  });

  it('skips when the user has no email', async () => {
    findUnique.mockResolvedValue({ email: null, name: 'Ada' });
    const result = await service.processEvent(makeEvent('TIER_DOWNGRADED'));
    expect(result).toEqual({ status: 'skipped', reason: 'user-not-found' });
  });

  it('throws so the caller 5xxs when the email send fails', async () => {
    mockSendCancellationEmail.mockResolvedValue({
      success: false,
      error: 'Resend API error',
    });
    await expect(
      service.processEvent(makeEvent('TIER_DOWNGRADED'))
    ).rejects.toThrow(InternalServerErrorException);
  });

  describe('payment reminders (WP-B4)', () => {
    const later = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const earlier = new Date(Date.now() - 60 * 1000);
    const cases = [
      {
        eventType: 'TRIAL_ENDING_REMINDER',
        key: 'endsAt',
        send: sendTrialEndingReminderEmail as jest.Mock,
        title: 'Your free trial is ending',
      },
      {
        eventType: 'PREPAID_EXPIRING_REMINDER',
        key: 'expiresAt',
        send: sendPrepaidExpiringReminderEmail as jest.Mock,
        title: 'Time to renew your PRO access',
      },
    ];

    beforeEach(() => {
      for (const { send } of cases) send.mockResolvedValue({ success: true });
    });

    it.each(cases)(
      '$eventType e-mails the date and leaves an in-app notice',
      async ({ eventType, key, send, title }) => {
        const result = await service.processEvent(
          makeEvent(eventType, { [key]: later.toISOString() })
        );

        expect(result).toEqual({ status: 'processed' });
        expect(send).toHaveBeenCalledWith('ada@example.com', 'Ada', later);
        expect(createNotification).toHaveBeenCalledWith({
          data: {
            userId: 'user_1',
            type: 'SUBSCRIPTION',
            priority: 'HIGH',
            title,
            body: expect.stringContaining(String(later.getUTCFullYear())),
            link: '/checkout/transfer',
          },
        });
      }
    );

    it.each(cases)(
      '$eventType is not sent once its date has passed',
      async ({ eventType, key, send }) => {
        const result = await service.processEvent(
          makeEvent(eventType, { [key]: earlier.toISOString() })
        );

        expect(result).toEqual({ status: 'skipped', reason: 'stale-reminder' });
        expect(send).not.toHaveBeenCalled();
        expect(createNotification).not.toHaveBeenCalled();
      }
    );

    it.each(cases)(
      '$eventType without a readable date is skipped, not retried',
      async ({ eventType, send }) => {
        const result = await service.processEvent(makeEvent(eventType, {}));

        expect(result).toEqual({
          status: 'skipped',
          reason: 'invalid-payload',
        });
        expect(send).not.toHaveBeenCalled();
      }
    );

    it('is retried, with no notice yet, when the e-mail cannot be sent', async () => {
      (sendTrialEndingReminderEmail as jest.Mock).mockResolvedValue({
        success: false,
        error: 'Resend is down',
      });

      await expect(
        service.processEvent(
          makeEvent('TRIAL_ENDING_REMINDER', { endsAt: later.toISOString() })
        )
      ).rejects.toThrow('Resend is down');
      expect(createNotification).not.toHaveBeenCalled();
    });

    it('does not fail the event when the notice cannot be written', async () => {
      createNotification.mockRejectedValue(new Error('database is away'));

      await expect(
        service.processEvent(
          makeEvent('TRIAL_ENDING_REMINDER', { endsAt: later.toISOString() })
        )
      ).resolves.toEqual({ status: 'processed' });
    });
  });

  describe('TRANSFER_REVIEW_OVERDUE (a paid slip nobody has decided)', () => {
    const mockSend = sendEmail as jest.Mock;
    const payload = {
      reference: 'DT23456789AB',
      submittedAt: '2026-12-15T01:00:00.000Z',
    };
    const saved = process.env['ADMIN_NOTIFY_EMAIL'];

    beforeEach(() => {
      process.env['ADMIN_NOTIFY_EMAIL'] = 'ops@example.com';
      mockSend.mockResolvedValue({ success: true });
    });
    afterAll(() => {
      process.env['ADMIN_NOTIFY_EMAIL'] = saved;
    });

    it('mails the operator the reference and the review page, once', async () => {
      const event = makeEvent('TRANSFER_REVIEW_OVERDUE', payload, 'ord_1');

      await expect(service.processEvent(event)).resolves.toEqual({
        status: 'processed',
      });
      await expect(service.processEvent(event)).resolves.toEqual({
        status: 'skipped',
        reason: 'duplicate',
      });

      expect(mockSend).toHaveBeenCalledTimes(1);
      const [to, subject, html] = mockSend.mock.calls[0];
      expect(to).toBe('ops@example.com');
      expect(subject).toContain('DT23456789AB');
      expect(html).toContain('/admin/payments/transfers');
      // the order id is not a user: nobody is looked up
      expect(findUnique).not.toHaveBeenCalled();
    });

    it('says so and does not retry when no operator address is set', async () => {
      delete process.env['ADMIN_NOTIFY_EMAIL'];
      await expect(
        service.processEvent(
          makeEvent('TRANSFER_REVIEW_OVERDUE', payload, 'ord_1')
        )
      ).resolves.toEqual({ status: 'skipped', reason: 'no-admin-address' });
      expect(mockSend).not.toHaveBeenCalled();
    });

    it('skips a reference that is not one', async () => {
      await expect(
        service.processEvent(
          makeEvent('TRANSFER_REVIEW_OVERDUE', { reference: '<b>x</b>' }, 'o')
        )
      ).resolves.toEqual({ status: 'skipped', reason: 'invalid-payload' });
      expect(mockSend).not.toHaveBeenCalled();
    });

    it('is retried when the mail is refused', async () => {
      mockSend.mockResolvedValueOnce({ success: false, error: 'Resend down' });
      const event = makeEvent('TRANSFER_REVIEW_OVERDUE', payload, 'ord_1');

      await expect(service.processEvent(event)).rejects.toThrow('Resend down');
      await expect(service.processEvent(event)).resolves.toEqual({
        status: 'processed',
      });
    });
  });

  describe('at-least-once delivery (Remediation Tier 2 §6.7)', () => {
    const key = 'outbox-consumer:event:evt_1';

    it('claims the event before sending and records it as done for a week afterwards', async () => {
      await service.processEvent(makeEvent('TIER_DOWNGRADED'));

      expect(redis.set.mock.calls[0]).toEqual([
        key,
        'in-flight',
        'EX',
        300,
        'NX',
      ]);
      expect(redis.store.get(key)).toEqual({
        value: 'done',
        ttl: 7 * 24 * 60 * 60,
      });
      expect(mockSendCancellationEmail).toHaveBeenCalledTimes(1);
    });

    it('sends the email once when the publisher delivers the same event twice', async () => {
      const first = await service.processEvent(makeEvent('TIER_DOWNGRADED'));
      const second = await service.processEvent(makeEvent('TIER_DOWNGRADED'));

      expect(first).toEqual({ status: 'processed' });
      expect(second).toEqual({ status: 'skipped', reason: 'duplicate' });
      expect(mockSendCancellationEmail).toHaveBeenCalledTimes(1);
    });

    it('treats different event ids as different events', async () => {
      const other = makeEvent('TIER_DOWNGRADED');
      other.id = 'evt_2';

      await service.processEvent(makeEvent('TIER_DOWNGRADED'));
      await service.processEvent(other);

      expect(mockSendCancellationEmail).toHaveBeenCalledTimes(2);
    });

    it('answers 503 (the publisher retries) while another delivery of the event is still sending, and sends nothing itself', async () => {
      redis.store.set(key, { value: 'in-flight', ttl: 300 });

      await expect(
        service.processEvent(makeEvent('TIER_DOWNGRADED'))
      ).rejects.toThrow(ServiceUnavailableException);

      expect(mockSendCancellationEmail).not.toHaveBeenCalled();
    });

    it('lets exactly one of two concurrent deliveries send, and the other gets a 503', async () => {
      const results = await Promise.allSettled([
        service.processEvent(makeEvent('TIER_DOWNGRADED')),
        service.processEvent(makeEvent('TIER_DOWNGRADED')),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      expect(mockSendCancellationEmail).toHaveBeenCalledTimes(1);
    });

    it('releases the claim when the send fails, so the retry from the publisher sends it', async () => {
      mockSendCancellationEmail.mockResolvedValueOnce({
        success: false,
        error: 'Resend API error',
      });

      await expect(
        service.processEvent(makeEvent('TIER_DOWNGRADED'))
      ).rejects.toThrow(InternalServerErrorException);
      expect(redis.store.has(key)).toBe(false);

      const retry = await service.processEvent(makeEvent('TIER_DOWNGRADED'));
      expect(retry).toEqual({ status: 'processed' });
      expect(mockSendCancellationEmail).toHaveBeenCalledTimes(2);
    });

    it('releases the claim when the sender throws', async () => {
      mockSendCancellationEmail.mockRejectedValueOnce(new Error('network'));

      await expect(
        service.processEvent(makeEvent('TIER_DOWNGRADED'))
      ).rejects.toThrow('network');
      expect(redis.store.has(key)).toBe(false);
    });

    it('keeps sending (fails open) when Redis is down: a receipt is not held back by the dedupe store', async () => {
      redis.failing = true;
      const warn = jest
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      const result = await service.processEvent(makeEvent('TIER_DOWNGRADED'));

      expect(result).toEqual({ status: 'processed' });
      expect(mockSendCancellationEmail).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });

    it('does not claim an event it will skip (unknown type, unknown user)', async () => {
      await service.processEvent(makeEvent('SOME_FUTURE_EVENT', {}));
      findUnique.mockResolvedValueOnce(null);
      await service.processEvent(makeEvent('TIER_DOWNGRADED', {}, 'missing'));

      expect(redis.set).not.toHaveBeenCalled();
    });

    it('fails the delivery with no claim and no e-mail when the user read cannot get a pool connection, and the retry then sends once', async () => {
      findUnique.mockRejectedValueOnce(
        new Error('timeout exceeded when trying to connect')
      );

      await expect(
        service.processEvent(makeEvent('TIER_DOWNGRADED'))
      ).rejects.toThrow('timeout exceeded when trying to connect');
      expect(redis.set).not.toHaveBeenCalled();
      expect(redis.store.size).toBe(0);
      expect(mockSendCancellationEmail).not.toHaveBeenCalled();

      const retry = await service.processEvent(makeEvent('TIER_DOWNGRADED'));
      expect(retry).toEqual({ status: 'processed' });
      expect(mockSendCancellationEmail).toHaveBeenCalledTimes(1);
    });
  });

  describe('free sample trial (M3)', () => {
    const mockStarted = sendSampleTrialStartedEmail as jest.MockedFunction<
      typeof sendSampleTrialStartedEmail
    >;
    const mockEnding =
      sendSampleTrialEndingReminderEmail as jest.MockedFunction<
        typeof sendSampleTrialEndingReminderEmail
      >;
    const later = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const started = () => ({
      expiresAt: later.toISOString(),
      durationDays: 7,
      codeLast4: 'WXYZ',
    });

    beforeEach(() => {
      mockStarted.mockResolvedValue({ success: true });
      mockEnding.mockResolvedValue({ success: true });
    });

    describe('SAMPLE_TRIAL_STARTED', () => {
      it('sends the welcome e-mail with the days and the end date, and nothing of the code', async () => {
        const result = await service.processEvent(
          makeEvent('SAMPLE_TRIAL_STARTED', started())
        );

        expect(result).toEqual({ status: 'processed' });
        expect(mockStarted).toHaveBeenCalledWith('ada@example.com', 'Ada', {
          days: 7,
          expiresAt: later,
        });
        expect(JSON.stringify(mockStarted.mock.calls)).not.toContain('WXYZ');
        expect(createNotification).not.toHaveBeenCalled();
        expect(redis.publish).not.toHaveBeenCalled();
      });

      it.each([
        ['an empty payload', {}],
        ['no end date', { durationDays: 7 }],
        ['an unreadable end date', { expiresAt: 'soon', durationDays: 7 }],
        ['no day count', { expiresAt: '2027-01-01T00:00:00.000Z' }],
        [
          'a day count that is not a number',
          { expiresAt: '2027-01-01T00:00:00.000Z', durationDays: '7' },
        ],
        [
          'zero days',
          { expiresAt: '2027-01-01T00:00:00.000Z', durationDays: 0 },
        ],
        [
          'a fractional day count',
          { expiresAt: '2027-01-01T00:00:00.000Z', durationDays: 7.5 },
        ],
      ])(
        'is skipped, not retried, with %s',
        async (_label, payload: Record<string, unknown>) => {
          const warn = jest.spyOn(console, 'warn').mockImplementation();

          const result = await service.processEvent(
            makeEvent('SAMPLE_TRIAL_STARTED', {
              ...payload,
              codeLast4: 'WXYZ',
            })
          );

          expect(result).toEqual({
            status: 'skipped',
            reason: 'invalid-payload',
          });
          expect(mockStarted).not.toHaveBeenCalled();
          expect(redis.set).not.toHaveBeenCalled();
          expect(JSON.stringify(warn.mock.calls)).not.toMatch(
            /WXYZ|ada@example\.com/
          );
          warn.mockRestore();
        }
      );

      it.each([
        ['a minute ago', 60 * 1000],
        ['ten days ago', 10 * 24 * 60 * 60 * 1000],
      ])(
        'is not sent when the sample ended %s, and is not retried',
        async (_label, ago) => {
          const result = await service.processEvent(
            makeEvent('SAMPLE_TRIAL_STARTED', {
              ...started(),
              expiresAt: new Date(Date.now() - ago).toISOString(),
            })
          );

          expect(result).toEqual({ status: 'skipped', reason: 'stale-sample' });
          expect(mockStarted).not.toHaveBeenCalled();
          expect(redis.set).not.toHaveBeenCalled();
        }
      );

      it('is retried when the e-mail cannot be sent, and then sends once', async () => {
        mockStarted.mockResolvedValueOnce({
          success: false,
          error: 'Resend is down',
        });
        const event = makeEvent('SAMPLE_TRIAL_STARTED', started());

        await expect(service.processEvent(event)).rejects.toThrow(
          'Resend is down'
        );
        await expect(service.processEvent(event)).resolves.toEqual({
          status: 'processed',
        });
        await expect(service.processEvent(event)).resolves.toEqual({
          status: 'skipped',
          reason: 'duplicate',
        });
        expect(mockStarted).toHaveBeenCalledTimes(2);
      });
    });

    describe('SAMPLE_TRIAL_ENDING_REMINDER', () => {
      const event = (payload: Record<string, unknown>) =>
        makeEvent('SAMPLE_TRIAL_ENDING_REMINDER', payload);

      it('sends the sample reminder, not the trial one, and leaves a notice that opens /redeem', async () => {
        const result = await service.processEvent(
          event({ endsAt: later.toISOString() })
        );

        expect(result).toEqual({ status: 'processed' });
        expect(mockEnding).toHaveBeenCalledWith(
          'ada@example.com',
          'Ada',
          later
        );
        expect(sendTrialEndingReminderEmail).not.toHaveBeenCalled();
        expect(sendPrepaidExpiringReminderEmail).not.toHaveBeenCalled();
        expect(createNotification).toHaveBeenCalledWith({
          data: {
            userId: 'user_1',
            type: 'SUBSCRIPTION',
            priority: 'HIGH',
            title: 'Your free PRO sample is ending soon',
            body: expect.stringContaining('Redeem a PRO pass'),
            link: '/redeem',
          },
        });
      });

      it('is not sent once its date has passed', async () => {
        const result = await service.processEvent(
          event({ endsAt: new Date(Date.now() - 60 * 1000).toISOString() })
        );

        expect(result).toEqual({ status: 'skipped', reason: 'stale-reminder' });
        expect(mockEnding).not.toHaveBeenCalled();
        expect(createNotification).not.toHaveBeenCalled();
      });

      it.each([
        ['no date', {}],
        ['an unreadable date', { endsAt: 'soon' }],
        ['a number for a date', { endsAt: 1_800_000_000_000 }],
      ])(
        'is skipped, not retried, with %s',
        async (_label, payload: Record<string, unknown>) => {
          const result = await service.processEvent(event(payload));

          expect(result).toEqual({
            status: 'skipped',
            reason: 'invalid-payload',
          });
          expect(mockEnding).not.toHaveBeenCalled();
        }
      );

      it('is retried, with no notice yet, when the e-mail cannot be sent', async () => {
        mockEnding.mockResolvedValue({
          success: false,
          error: 'Resend is down',
        });

        await expect(
          service.processEvent(event({ endsAt: later.toISOString() }))
        ).rejects.toThrow('Resend is down');
        expect(createNotification).not.toHaveBeenCalled();
      });
    });

    describe('TIER_UPGRADED newTrial (D-5)', () => {
      const card = (extra: Record<string, unknown> = {}) =>
        makeEvent('TIER_UPGRADED', {
          tier: 'PRO',
          provider: 'STRIPE',
          billingPeriod: 'monthly',
          priceUsd: 35,
          ...extra,
        });
      const plain = ['ada@example.com', 'Ada', 'PRO', 'monthly', 35] as const;

      it('prints no free trial line when the checkout attached none', async () => {
        await service.processEvent(card({ newTrial: false }));
        expect(mockSendSubscriptionConfirmationEmail.mock.calls[0]).toEqual([
          ...plain,
          undefined,
          { showTrial: false },
        ]);
      });

      it.each([
        ['true', { newTrial: true }],
        ['absent (an older money-service)', {}],
        ['not a boolean', { newTrial: 'false' }],
      ])(
        'keeps the free trial line when newTrial is %s',
        async (_label, extra: Record<string, unknown>) => {
          await service.processEvent(card(extra));
          expect(mockSendSubscriptionConfirmationEmail.mock.calls[0]).toEqual([
            ...plain,
          ]);
        }
      );

      it('never turns the line on for a bank transfer', async () => {
        await service.processEvent(
          card({ provider: 'BANK_TRANSFER', newTrial: true })
        );
        expect(mockSendSubscriptionConfirmationEmail.mock.calls[0]).toEqual([
          ...plain,
          undefined,
          { showTrial: false },
        ]);
      });
    });
  });
});
