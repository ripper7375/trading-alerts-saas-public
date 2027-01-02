/**
 * Subscription Cron Service Tests
 *
 * Ported from __tests__/lib/cron/check-expiring-subscriptions.test.ts and
 * __tests__/lib/cron/downgrade-expired-subscriptions.test.ts (Session
 * 4A-2, File 6/6). Assertions unchanged (parity oracle) — only the call
 * site changed from the free function to `SubscriptionCronService`'s
 * method, and `prismaMock` is wired via NestJS's testing module
 * (`.overrideProvider`-style DI) instead of `jest.mock()` module hoisting.
 */
import { Test } from '@nestjs/testing';

import { OutboxService } from '../outbox/outbox.service';
import { PrismaService } from '../prisma/prisma.service';
import { createPrismaMock, testFactories } from '../test-utils/prisma-mock';

import { SubscriptionCronService } from './subscription.service';

describe('SubscriptionCronService', () => {
  let service: SubscriptionCronService;
  let prismaMock: ReturnType<typeof createPrismaMock>;
  let outboxServiceMock: { recordInTransaction: jest.Mock };

  beforeEach(async () => {
    prismaMock = createPrismaMock();
    outboxServiceMock = {
      recordInTransaction: jest.fn().mockResolvedValue(undefined),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        SubscriptionCronService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: OutboxService, useValue: outboxServiceMock },
      ],
    }).compile();
    service = moduleRef.get(SubscriptionCronService);

    prismaMock.subscription.update.mockResolvedValue({} as never);
    prismaMock.user.update.mockResolvedValue({} as never);
    prismaMock.notification.create.mockResolvedValue({} as never);
    // downgradeExpiredSubscriptions now wraps its writes in a transaction
    // (4A-8, F14) -- mirror the tx callback receiving the same mock (same
    // convention as dlocal-webhook.controller.spec.ts).
    prismaMock.$transaction.mockImplementation(async (cb: unknown) =>
      (cb as (tx: unknown) => unknown)(prismaMock)
    );
  });

  describe('checkExpiringSubscriptions', () => {
    it('should find subscriptions expiring in 3 days', async () => {
      const mockUser = testFactories.createUser({
        id: 'user-expiring',
        email: 'expiring@test.com',
        name: 'Expiring User',
      });

      const threeDaysFromNow = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);

      const mockSubscriptions = [
        {
          id: 'sub-1',
          userId: 'user-expiring',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-payment-123',
          planType: 'MONTHLY',
          expiresAt: threeDaysFromNow,
          renewalReminderSent: false,
        },
      ];

      prismaMock.subscription.findMany.mockResolvedValue(
        mockSubscriptions as never
      );
      prismaMock.user.findMany.mockResolvedValue([mockUser] as never);

      const result = await service.checkExpiringSubscriptions();

      expect(result.reminders).toHaveLength(1);
      expect(result.reminders[0].userId).toBe('user-expiring');
      expect(result.reminders[0].email).toBe('expiring@test.com');
      expect(result.processed).toBe(1);
    });

    it('should mark reminder as sent', async () => {
      const mockUser = testFactories.createUser({
        id: 'user-reminder',
        email: 'reminder@test.com',
      });

      const mockSubscriptions = [
        {
          id: 'sub-mark',
          userId: 'user-reminder',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-123',
          planType: 'MONTHLY',
          expiresAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
          renewalReminderSent: false,
        },
      ];

      prismaMock.subscription.findMany.mockResolvedValue(
        mockSubscriptions as never
      );
      prismaMock.user.findMany.mockResolvedValue([mockUser] as never);

      await service.checkExpiringSubscriptions();

      expect(prismaMock.subscription.update).toHaveBeenCalledWith({
        where: { id: 'sub-mark' },
        data: { renewalReminderSent: true },
      });
    });

    it('should not send reminder if already sent', async () => {
      prismaMock.subscription.findMany.mockResolvedValue([]);
      prismaMock.user.findMany.mockResolvedValue([]);

      const result = await service.checkExpiringSubscriptions();

      expect(result.reminders).toHaveLength(0);
    });

    it('should not include Stripe subscriptions', async () => {
      prismaMock.subscription.findMany.mockResolvedValue([]);
      prismaMock.user.findMany.mockResolvedValue([]);

      const result = await service.checkExpiringSubscriptions();

      expect(prismaMock.subscription.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: [
              { dLocalPaymentId: { not: null } },
              {
                billingProvider: {
                  in: [
                    'BANK_TRANSFER',
                    'SKRILL',
                    'RESELLER_CODE',
                    'REMITTANCE_AGENT',
                  ],
                },
                stripeSubscriptionId: null,
              },
            ],
          }),
        })
      );
      expect(result.reminders).toHaveLength(0);
    });

    it('should handle multiple expiring subscriptions', async () => {
      const mockUser1 = testFactories.createUser({
        id: 'user-1',
        email: 'user1@test.com',
        name: 'User One',
      });
      const mockUser2 = testFactories.createUser({
        id: 'user-2',
        email: 'user2@test.com',
        name: 'User Two',
      });

      const threeDaysFromNow = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);

      const mockSubscriptions = [
        {
          id: 'sub-1',
          userId: 'user-1',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-1',
          planType: 'MONTHLY',
          expiresAt: threeDaysFromNow,
          renewalReminderSent: false,
        },
        {
          id: 'sub-2',
          userId: 'user-2',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-2',
          planType: 'THREE_DAY',
          expiresAt: threeDaysFromNow,
          renewalReminderSent: false,
        },
      ];

      prismaMock.subscription.findMany.mockResolvedValue(
        mockSubscriptions as never
      );
      prismaMock.user.findMany.mockResolvedValue([
        mockUser1,
        mockUser2,
      ] as never);

      const result = await service.checkExpiringSubscriptions();

      expect(result.reminders).toHaveLength(2);
      expect(result.processed).toBe(2);
      expect(prismaMock.subscription.update).toHaveBeenCalledTimes(2);
    });

    it('should skip subscriptions without email', async () => {
      const mockUserNoEmail = {
        id: 'user-no-email',
        email: null,
        name: 'No Email User',
      };

      const mockSubscriptions = [
        {
          id: 'sub-no-email',
          userId: 'user-no-email',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-123',
          planType: 'MONTHLY',
          expiresAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
          renewalReminderSent: false,
        },
      ];

      prismaMock.subscription.findMany.mockResolvedValue(
        mockSubscriptions as never
      );
      prismaMock.user.findMany.mockResolvedValue([mockUserNoEmail] as never);

      const result = await service.checkExpiringSubscriptions();

      expect(result.reminders).toHaveLength(0);
      expect(result.processed).toBe(1);
    });

    it('should handle no expiring subscriptions gracefully', async () => {
      prismaMock.subscription.findMany.mockResolvedValue([]);
      prismaMock.user.findMany.mockResolvedValue([]);

      const result = await service.checkExpiringSubscriptions();

      expect(result.reminders).toHaveLength(0);
      expect(result.processed).toBe(0);
      expect(result.errors).toHaveLength(0);
    });

    it('should support dry run mode', async () => {
      const mockUser = testFactories.createUser({
        id: 'user-dryrun',
        email: 'dryrun@test.com',
      });

      const mockSubscriptions = [
        {
          id: 'sub-dryrun',
          userId: 'user-dryrun',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-dry',
          planType: 'MONTHLY',
          expiresAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
          renewalReminderSent: false,
        },
      ];

      prismaMock.subscription.findMany.mockResolvedValue(
        mockSubscriptions as never
      );
      prismaMock.user.findMany.mockResolvedValue([mockUser] as never);

      const result = await service.checkExpiringSubscriptions({
        dryRun: true,
      });

      expect(result.reminders).toHaveLength(1);
      expect(prismaMock.subscription.update).not.toHaveBeenCalled();
    });

    it('should handle individual subscription errors', async () => {
      const mockUser = testFactories.createUser({
        id: 'user-error',
        email: 'error@test.com',
      });

      const mockSubscriptions = [
        {
          id: 'sub-error',
          userId: 'user-error',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-err',
          planType: 'MONTHLY',
          expiresAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
          renewalReminderSent: false,
        },
      ];

      prismaMock.subscription.findMany.mockResolvedValue(
        mockSubscriptions as never
      );
      prismaMock.user.findMany.mockResolvedValue([mockUser] as never);
      prismaMock.subscription.update.mockRejectedValue(
        new Error('Update failed')
      );

      const result = await service.checkExpiringSubscriptions();

      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain('sub-error');
      expect(result.errors[0]).toContain('Update failed');
    });

    it('should throw on database query failure', async () => {
      prismaMock.subscription.findMany.mockRejectedValue(
        new Error('Database connection failed')
      );

      await expect(service.checkExpiringSubscriptions()).rejects.toThrow(
        'Database connection failed'
      );
    });

    it('should support custom days before expiry', async () => {
      prismaMock.subscription.findMany.mockResolvedValue([]);
      prismaMock.user.findMany.mockResolvedValue([]);

      await service.checkExpiringSubscriptions({ daysBeforeExpiry: 5 });

      expect(prismaMock.subscription.findMany).toHaveBeenCalled();
    });
  });

  describe('downgradeExpiredSubscriptions', () => {
    it('should downgrade users with expired subscriptions', async () => {
      const mockUser = testFactories.createUser({
        id: 'user-expired',
        email: 'expired@test.com',
        name: 'Expired User',
        tier: 'PRO',
      });

      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);

      const mockSubscriptions = [
        {
          id: 'sub-expired',
          userId: 'user-expired',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-expired',
          planType: 'MONTHLY',
          expiresAt: yesterday,
        },
      ];

      prismaMock.subscription.findMany.mockResolvedValue(
        mockSubscriptions as never
      );
      prismaMock.user.findMany.mockResolvedValue([mockUser] as never);

      const result = await service.downgradeExpiredSubscriptions();

      expect(result.downgrades).toHaveLength(1);
      expect(result.downgrades[0].userId).toBe('user-expired');
      expect(result.processed).toBe(1);
    });

    it('should update user tier to FREE', async () => {
      const mockUser = testFactories.createUser({
        id: 'user-downgrade',
        email: 'downgrade@test.com',
        tier: 'PRO',
      });

      const mockSubscriptions = [
        {
          id: 'sub-downgrade',
          userId: 'user-downgrade',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-down',
          planType: 'MONTHLY',
          expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        },
      ];

      prismaMock.subscription.findMany.mockResolvedValue(
        mockSubscriptions as never
      );
      prismaMock.user.findMany.mockResolvedValue([mockUser] as never);

      await service.downgradeExpiredSubscriptions();

      expect(prismaMock.user.update).toHaveBeenCalledWith({
        where: { id: 'user-downgrade' },
        data: { tier: 'FREE' },
      });
    });

    it('should set subscription status to CANCELED', async () => {
      const mockUser = testFactories.createUser({
        id: 'user-cancel',
        email: 'cancel@test.com',
      });

      const mockSubscriptions = [
        {
          id: 'sub-cancel',
          userId: 'user-cancel',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-cancel',
          planType: 'MONTHLY',
          expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        },
      ];

      prismaMock.subscription.findMany.mockResolvedValue(
        mockSubscriptions as never
      );
      prismaMock.user.findMany.mockResolvedValue([mockUser] as never);

      await service.downgradeExpiredSubscriptions();

      expect(prismaMock.subscription.update).toHaveBeenCalledWith({
        where: { id: 'sub-cancel' },
        data: { status: 'CANCELED' },
      });
    });

    it('should create notification for user', async () => {
      const mockUser = testFactories.createUser({
        id: 'user-notify',
        email: 'notify@test.com',
      });

      const mockSubscriptions = [
        {
          id: 'sub-notify',
          userId: 'user-notify',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-notify',
          planType: 'MONTHLY',
          expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        },
      ];

      prismaMock.subscription.findMany.mockResolvedValue(
        mockSubscriptions as never
      );
      prismaMock.user.findMany.mockResolvedValue([mockUser] as never);

      await service.downgradeExpiredSubscriptions();

      expect(prismaMock.notification.create).toHaveBeenCalledWith({
        data: {
          userId: 'user-notify',
          type: 'SUBSCRIPTION',
          title: 'Subscription Expired',
          body: expect.stringContaining('expired'),
          priority: 'HIGH',
        },
      });
    });

    it('should record a TIER_DOWNGRADED outbox event in the same transaction (4A-8, F14)', async () => {
      const mockUser = testFactories.createUser({
        id: 'user-outbox',
        email: 'outbox@test.com',
      });

      const mockSubscriptions = [
        {
          id: 'sub-outbox',
          userId: 'user-outbox',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-outbox',
          planType: 'MONTHLY',
          expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        },
      ];

      prismaMock.subscription.findMany.mockResolvedValue(
        mockSubscriptions as never
      );
      prismaMock.user.findMany.mockResolvedValue([mockUser] as never);

      await service.downgradeExpiredSubscriptions();

      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
      expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
        prismaMock,
        expect.objectContaining({
          aggregateType: 'User',
          aggregateId: 'user-outbox',
          eventType: 'TIER_DOWNGRADED',
        })
      );
    });

    it('should not touch the transaction or the outbox on a dry run', async () => {
      const mockUser = testFactories.createUser({
        id: 'user-dry',
        email: 'dry@test.com',
      });

      prismaMock.subscription.findMany.mockResolvedValue([
        {
          id: 'sub-dry',
          userId: 'user-dry',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-dry',
          planType: 'MONTHLY',
          expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        },
      ] as never);
      prismaMock.user.findMany.mockResolvedValue([mockUser] as never);

      await service.downgradeExpiredSubscriptions({ dryRun: true });

      expect(prismaMock.$transaction).not.toHaveBeenCalled();
      expect(outboxServiceMock.recordInTransaction).not.toHaveBeenCalled();
    });

    it('should not process active subscriptions', async () => {
      prismaMock.subscription.findMany.mockResolvedValue([]);
      prismaMock.user.findMany.mockResolvedValue([]);

      const result = await service.downgradeExpiredSubscriptions();

      expect(result.downgrades).toHaveLength(0);
      expect(result.processed).toBe(0);
    });

    it('should not process Stripe subscriptions', async () => {
      prismaMock.subscription.findMany.mockResolvedValue([]);
      prismaMock.user.findMany.mockResolvedValue([]);

      const result = await service.downgradeExpiredSubscriptions();

      expect(prismaMock.subscription.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: [
              { dLocalPaymentId: { not: null } },
              {
                billingProvider: {
                  in: [
                    'BANK_TRANSFER',
                    'SKRILL',
                    'RESELLER_CODE',
                    'RESELLER_COMP',
                    'REMITTANCE_AGENT',
                  ],
                },
                stripeSubscriptionId: null,
              },
            ],
          }),
        })
      );
      expect(result.downgrades).toHaveLength(0);
    });

    it('should handle multiple expired subscriptions', async () => {
      const mockUser1 = testFactories.createUser({
        id: 'user-1',
        email: 'user1@test.com',
      });
      const mockUser2 = testFactories.createUser({
        id: 'user-2',
        email: 'user2@test.com',
      });

      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);

      const mockSubscriptions = [
        {
          id: 'sub-1',
          userId: 'user-1',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-1',
          planType: 'MONTHLY',
          expiresAt: yesterday,
        },
        {
          id: 'sub-2',
          userId: 'user-2',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-2',
          planType: 'THREE_DAY',
          expiresAt: yesterday,
        },
      ];

      prismaMock.subscription.findMany.mockResolvedValue(
        mockSubscriptions as never
      );
      prismaMock.user.findMany.mockResolvedValue([
        mockUser1,
        mockUser2,
      ] as never);

      const result = await service.downgradeExpiredSubscriptions();

      expect(result.downgrades).toHaveLength(2);
      expect(result.processed).toBe(2);
      expect(prismaMock.user.update).toHaveBeenCalledTimes(2);
      expect(prismaMock.subscription.update).toHaveBeenCalledTimes(2);
      expect(prismaMock.notification.create).toHaveBeenCalledTimes(2);
    });

    it('should handle no expired subscriptions gracefully', async () => {
      prismaMock.subscription.findMany.mockResolvedValue([]);
      prismaMock.user.findMany.mockResolvedValue([]);

      const result = await service.downgradeExpiredSubscriptions();

      expect(result.downgrades).toHaveLength(0);
      expect(result.processed).toBe(0);
      expect(result.errors).toHaveLength(0);
    });

    it('should support dry run mode', async () => {
      const mockUser = testFactories.createUser({
        id: 'user-dryrun',
        email: 'dryrun@test.com',
      });

      const mockSubscriptions = [
        {
          id: 'sub-dryrun',
          userId: 'user-dryrun',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-dry',
          planType: 'MONTHLY',
          expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        },
      ];

      prismaMock.subscription.findMany.mockResolvedValue(
        mockSubscriptions as never
      );
      prismaMock.user.findMany.mockResolvedValue([mockUser] as never);

      const result = await service.downgradeExpiredSubscriptions({
        dryRun: true,
      });

      expect(result.downgrades).toHaveLength(1);
      expect(prismaMock.user.update).not.toHaveBeenCalled();
      expect(prismaMock.subscription.update).not.toHaveBeenCalled();
      expect(prismaMock.notification.create).not.toHaveBeenCalled();
    });

    it('should handle individual user errors and continue', async () => {
      const mockUser1 = testFactories.createUser({
        id: 'user-error',
        email: 'error@test.com',
      });
      const mockUser2 = testFactories.createUser({
        id: 'user-ok',
        email: 'ok@test.com',
      });

      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);

      const mockSubscriptions = [
        {
          id: 'sub-error',
          userId: 'user-error',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-err',
          planType: 'MONTHLY',
          expiresAt: yesterday,
        },
        {
          id: 'sub-ok',
          userId: 'user-ok',
          status: 'ACTIVE',
          dLocalPaymentId: 'dlocal-ok',
          planType: 'MONTHLY',
          expiresAt: yesterday,
        },
      ];

      prismaMock.subscription.findMany.mockResolvedValue(
        mockSubscriptions as never
      );
      prismaMock.user.findMany.mockResolvedValue([
        mockUser1,
        mockUser2,
      ] as never);

      prismaMock.user.update
        .mockRejectedValueOnce(new Error('Update failed'))
        .mockResolvedValueOnce({} as never);

      const result = await service.downgradeExpiredSubscriptions();

      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain('user-error');
      expect(result.downgrades).toHaveLength(1);
      expect(result.downgrades[0].userId).toBe('user-ok');
    });

    it('should throw on database query failure', async () => {
      prismaMock.subscription.findMany.mockRejectedValue(
        new Error('Database connection failed')
      );

      await expect(service.downgradeExpiredSubscriptions()).rejects.toThrow(
        'Database connection failed'
      );
    });

    describe('resellerCodeOnly (OD-1, OD-8 option Y)', () => {
      const yesterday = (): Date => new Date(Date.now() - 24 * 60 * 60 * 1000);
      const codePlanRow = () => ({
        id: 'sub-code',
        userId: 'user-code',
        status: 'ACTIVE',
        billingProvider: 'RESELLER_CODE',
        planType: 'MONTHLY',
        expiresAt: yesterday(),
      });
      const whereOfFirstQuery = (): Record<string, unknown> =>
        (
          prismaMock.subscription.findMany.mock.calls[0] as unknown as [
            { where: Record<string, unknown> },
          ]
        )[0].where;

      it('limits the query to Reseller-code plans when resellerCodeOnly is true', async () => {
        prismaMock.subscription.findMany.mockResolvedValue([] as never);
        prismaMock.user.findMany.mockResolvedValue([] as never);

        await service.downgradeExpiredSubscriptions({ resellerCodeOnly: true });

        expect(whereOfFirstQuery()).toMatchObject({
          status: 'ACTIVE',
          billingProvider: 'RESELLER_CODE',
          dLocalPaymentId: null,
          stripeSubscriptionId: null,
          expiresAt: { lt: expect.any(Date) },
        });
        // the prepaid-rows condition still applies
        expect(whereOfFirstQuery()['OR']).toBeDefined();
      });

      it('adds no provider filter by default, so the 01:00 and 04:00 runs still cover every prepaid plan', async () => {
        prismaMock.subscription.findMany.mockResolvedValue([] as never);
        prismaMock.user.findMany.mockResolvedValue([] as never);

        await service.downgradeExpiredSubscriptions();

        for (const key of [
          'billingProvider',
          'dLocalPaymentId',
          'stripeSubscriptionId',
        ]) {
          expect(whereOfFirstQuery()).not.toHaveProperty(key);
        }
      });

      it('withdraws a Reseller-code plan found by the filtered query', async () => {
        prismaMock.subscription.findMany.mockResolvedValue([
          codePlanRow(),
        ] as never);
        prismaMock.user.findMany.mockResolvedValue([
          testFactories.createUser({
            id: 'user-code',
            email: 'code@test.com',
            tier: 'PRO',
          }),
        ] as never);

        const result = await service.downgradeExpiredSubscriptions({
          resellerCodeOnly: true,
        });

        expect(prismaMock.user.update).toHaveBeenCalledWith({
          where: { id: 'user-code' },
          data: { tier: 'FREE' },
        });
        expect(prismaMock.subscription.update).toHaveBeenCalledWith({
          where: { id: 'sub-code' },
          data: { status: 'CANCELED' },
        });
        expect(result.downgrades).toHaveLength(1);
      });

      it('writes nothing in a dry run with resellerCodeOnly', async () => {
        prismaMock.subscription.findMany.mockResolvedValue([
          codePlanRow(),
        ] as never);
        prismaMock.user.findMany.mockResolvedValue([
          testFactories.createUser({
            id: 'user-code',
            email: 'code@test.com',
            tier: 'PRO',
          }),
        ] as never);

        const result = await service.downgradeExpiredSubscriptions({
          resellerCodeOnly: true,
          dryRun: true,
        });

        expect(prismaMock.user.update).not.toHaveBeenCalled();
        expect(prismaMock.subscription.update).not.toHaveBeenCalled();
        expect(result.processed).toBe(1);
      });
    });
  });

  describe('expireNoCardTrials (WP-B1)', () => {
    const NOW = new Date('2026-12-20T10:00:00.000Z');
    const trialUser = (id: string) => ({
      id,
      email: `${id}@test.com`,
      name: id,
    });

    beforeEach(() => {
      jest.useFakeTimers().setSystemTime(NOW);
      prismaMock.subscription.findUnique.mockResolvedValue(null);
      prismaMock.user.updateMany.mockResolvedValue({ count: 1 } as never);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('selects PRO users whose no-card trial ended and who never paid', async () => {
      prismaMock.user.findMany.mockResolvedValue([] as never);

      await service.expireNoCardTrials();

      expect(prismaMock.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            tier: 'PRO',
            trialStatus: 'ACTIVE',
            trialEndDate: { lt: NOW },
          },
        })
      );
    });

    it('returns an expired, unpaid trial to FREE, with a notification and an outbox event', async () => {
      prismaMock.user.findMany.mockResolvedValue([trialUser('u1')] as never);

      const result = await service.expireNoCardTrials();

      expect(result).toMatchObject({ processed: 1, errors: [] });
      expect(result.expired.map((e) => e.userId)).toEqual(['u1']);
      expect(prismaMock.user.updateMany).toHaveBeenCalledWith({
        where: { id: 'u1', tier: 'PRO', trialStatus: 'ACTIVE' },
        data: { tier: 'FREE', trialStatus: 'EXPIRED' },
      });
      expect(prismaMock.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'u1',
          type: 'SUBSCRIPTION',
        }),
      });
      expect(outboxServiceMock.recordInTransaction).toHaveBeenCalledWith(
        prismaMock,
        expect.objectContaining({
          aggregateId: 'u1',
          eventType: 'TIER_DOWNGRADED',
          payload: expect.objectContaining({
            tier: 'FREE',
            reason: 'TRIAL_EXPIRED',
          }),
        })
      );
    });

    it('leaves a user who has a Subscription row alone (a paid or card trial)', async () => {
      prismaMock.user.findMany.mockResolvedValue([trialUser('u1')] as never);
      prismaMock.subscription.findUnique.mockResolvedValue({
        id: 'sub-1',
      } as never);

      const result = await service.expireNoCardTrials();

      expect(result.expired).toEqual([]);
      expect(prismaMock.user.updateMany).not.toHaveBeenCalled();
      expect(prismaMock.notification.create).not.toHaveBeenCalled();
    });

    it('is idempotent: a user another run already returned to FREE is skipped quietly', async () => {
      prismaMock.user.findMany.mockResolvedValue([trialUser('u1')] as never);
      prismaMock.user.updateMany.mockResolvedValue({ count: 0 } as never);

      const result = await service.expireNoCardTrials();

      expect(result.expired).toEqual([]);
      expect(result.errors).toEqual([]);
      expect(prismaMock.notification.create).not.toHaveBeenCalled();
      expect(outboxServiceMock.recordInTransaction).not.toHaveBeenCalled();
    });

    it('a dry run writes nothing', async () => {
      prismaMock.user.findMany.mockResolvedValue([trialUser('u1')] as never);

      const result = await service.expireNoCardTrials({ dryRun: true });

      expect(result.expired.map((e) => e.userId)).toEqual(['u1']);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
      expect(prismaMock.user.updateMany).not.toHaveBeenCalled();
    });

    it('one failing user does not stop the others', async () => {
      prismaMock.user.findMany.mockResolvedValue([
        trialUser('bad'),
        trialUser('good'),
      ] as never);
      prismaMock.user.updateMany
        .mockRejectedValueOnce(new Error('write failed'))
        .mockResolvedValueOnce({ count: 1 } as never);

      const result = await service.expireNoCardTrials();

      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain('bad');
      expect(result.expired.map((e) => e.userId)).toEqual(['good']);
    });

    it('throws when the query itself fails', async () => {
      prismaMock.user.findMany.mockRejectedValue(new Error('db down'));
      await expect(service.expireNoCardTrials()).rejects.toThrow('db down');
    });
  });

  describe('expireTransferOrders (WP-B3)', () => {
    const NOW = new Date('2026-12-20T10:00:00.000Z');
    beforeEach(() => {
      jest.useFakeTimers().setSystemTime(NOW);
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it('marks unpaid orders past their 48 hours as EXPIRED, and only those', async () => {
      prismaMock.transferOrder.updateMany.mockResolvedValue({
        count: 3,
      } as never);

      const result = await service.expireTransferOrders();

      expect(result).toEqual({ expired: 3 });
      expect(prismaMock.transferOrder.updateMany).toHaveBeenCalledWith({
        where: { status: 'AWAITING_SLIP', expiresAt: { lt: NOW } },
        data: { status: 'EXPIRED' },
      });
    });

    it('lets a database failure through', async () => {
      prismaMock.transferOrder.updateMany.mockRejectedValue(
        new Error('db down')
      );
      await expect(service.expireTransferOrders()).rejects.toThrow('db down');
    });
  });

  describe('expireNoCardTrials: a slip in review keeps PRO (D11)', () => {
    const NOW = new Date('2026-12-20T10:00:00.000Z');
    const user = { id: 'u1', email: 'u1@test.com', name: 'u1' };

    beforeEach(() => {
      jest.useFakeTimers().setSystemTime(NOW);
      prismaMock.user.findMany.mockResolvedValue([user] as never);
      prismaMock.subscription.findUnique.mockResolvedValue(null);
      prismaMock.user.updateMany.mockResolvedValue({ count: 1 } as never);
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it('skips a user whose slip was submitted less than 24 hours ago', async () => {
      prismaMock.transferOrder.findFirst.mockResolvedValue({
        id: 'o1',
      } as never);

      const result = await service.expireNoCardTrials();

      expect(result.expired).toEqual([]);
      expect(prismaMock.user.updateMany).not.toHaveBeenCalled();
      expect(prismaMock.transferOrder.findFirst).toHaveBeenCalledWith({
        where: {
          userId: 'u1',
          status: 'PENDING_REVIEW',
          submittedAt: { gt: new Date('2026-12-19T10:00:00.000Z') },
        },
        select: { id: true },
      });
    });

    it('ends the trial when there is no fresh slip in review', async () => {
      prismaMock.transferOrder.findFirst.mockResolvedValue(null);
      const result = await service.expireNoCardTrials();
      expect(result.expired.map((e) => e.userId)).toEqual(['u1']);
    });
  });
});
