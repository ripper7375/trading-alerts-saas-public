/**
 * Admin Analytics Controller Tests (Session 4A-6, File 2/3)
 *
 * New code (no direct SOURCE test file — confirmed zero coverage at
 * CONFIRM). Covers the route's own bespoke 403 shape distinct from the
 * other 7 admin routes' AdminGuard shape (see this controller's header
 * comment).
 */
import { ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { AffiliateConfigService } from '../affiliate/affiliate-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { createPrismaMock } from '../test-utils/prisma-mock';

import { AdminAnalyticsController } from './admin-analytics.controller';

// `mfa` (WS-20): the proof of a completed second factor; an admin has it unless a test says not.
function requestWithRole(
  role: string,
  proof: { mfa: unknown } = { mfa: true }
): AuthenticatedRequest {
  return {
    user: {
      id: 'u1',
      email: 'a@example.com',
      tier: 'PRO',
      role,
      isAffiliate: false,
      mfa: proof.mfa,
    },
  } as unknown as AuthenticatedRequest;
}

describe('AdminAnalyticsController', () => {
  let controller: AdminAnalyticsController;
  let prismaMock: ReturnType<typeof createPrismaMock>;

  beforeEach(async () => {
    prismaMock = createPrismaMock();

    const moduleRef = await Test.createTestingModule({
      controllers: [AdminAnalyticsController],
      providers: [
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
      ],
    }).compile();

    controller = moduleRef.get(AdminAnalyticsController);
  });

  it('rejects a non-admin with the route-specific 403 body', async () => {
    try {
      await controller.getAnalytics(requestWithRole('USER'));
      fail('expected ForbiddenException');
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toEqual({
        error: 'Forbidden: Admin access required',
      });
    }
  });

  it.each([[undefined], [false], ['true'], [1], [null]])(
    'rejects an admin whose session has no proof of a second factor (mfa: %s) with the same 403 body (WS-20)',
    async (mfa) => {
      try {
        await controller.getAnalytics(requestWithRole('ADMIN', { mfa }));
        fail('expected ForbiddenException');
      } catch (error) {
        expect(error).toBeInstanceOf(ForbiddenException);
        expect((error as ForbiddenException).getResponse()).toEqual({
          error: 'Forbidden: Admin access required',
        });
      }
      expect(prismaMock.user.count).not.toHaveBeenCalled();
    }
  );

  const paying = (
    userId: string,
    planType: string,
    amountUsd: number,
    status = 'ACTIVE'
  ) => ({
    userId,
    planType,
    amountUsd,
    status,
    expiresAt: null,
    billingProvider: null,
    dLocalPaymentId: null,
    stripeSubscriptionId: 'sub_test',
  });

  /** The subscribers the MRR reads: all of them PRO accounts of ordinary users. */
  function givenSubscribers(rows: ReturnType<typeof paying>[]): void {
    prismaMock.subscription.findMany.mockResolvedValue(rows as never);
    prismaMock.user.findMany.mockResolvedValue(
      rows.map((row) => ({ id: row.userId })) as never
    );
    prismaMock.trialGrant.findMany.mockResolvedValue([]);
  }

  it('computes MRR/ARR and percentages for an admin caller', async () => {
    givenSubscribers(
      Array.from({ length: 10 }, (_, i) => paying(`u${i}`, 'MONTHLY', 35))
    );
    prismaMock.user.count
      .mockResolvedValueOnce(100) // totalUsers
      .mockResolvedValueOnce(80) // freeUsers
      .mockResolvedValueOnce(20) // proUsers
      .mockResolvedValueOnce(5); // newUsersThisMonth

    const result = await controller.getAnalytics(requestWithRole('ADMIN'));

    expect(result.overview).toEqual({
      totalUsers: 100,
      freeUsers: 80,
      proUsers: 20,
      freePercentage: 80,
      proPercentage: 20,
    });
    // 10 paying subscribers x $35 each; the other 10 PRO accounts pay nothing yet
    expect(result.revenue.mrr).toBe(350);
    expect(result.revenue.arr).toBe(4200); // 350 * 12
    expect(result.growth.newUsersThisMonth).toBe(5);
    expect(result.growth.churnedThisMonth).toBe(0);
    expect(result.revenue.pricePerUser).toBe(35);
  });

  it('weights each plan by its months and prices each subscriber at what they pay', async () => {
    givenSubscribers([
      ...Array.from({ length: 5 }, (_, i) => paying(`m${i}`, 'MONTHLY', 35)),
      paying('offer', 'MONTHLY', 20), // a private-offer subscriber
      ...Array.from({ length: 2 }, (_, i) => paying(`f${i}`, 'FOUR_MONTH', 95)),
      ...Array.from({ length: 3 }, (_, i) => paying(`y${i}`, 'YEARLY', 350)),
    ]);
    prismaMock.user.count.mockResolvedValue(0);

    const result = await controller.getAnalytics(requestWithRole('ADMIN'));

    // 5 x 35 + 20 + 2 x 95 / 4 + 3 x 350 / 12 = 175 + 20 + 47.5 + 87.5
    expect(result.revenue.mrr).toBe(330);
    expect(result.revenue.arr).toBe(3960);
  });

  it('a free trial pays nothing: it is not in MRR', async () => {
    givenSubscribers([
      paying('paid', 'FOUR_MONTH', 95),
      paying('trial', 'FOUR_MONTH', 95, 'TRIALING'),
    ]);
    prismaMock.user.count.mockResolvedValue(0);

    const result = await controller.getAnalytics(requestWithRole('ADMIN'));

    expect(result.revenue.mrr).toBe(23.75); // one four-month plan: 95 / 4
  });
});
