import type { AffiliateConfigService } from '../affiliate/affiliate-config.service';
import type { PrismaService } from '../prisma/prisma.service';

import { getProMrr } from './admin-mrr';

describe('getProMrr (MRR from the paying subscribers)', () => {
  const config = {
    getBasePriceUsd: jest.fn().mockResolvedValue(29),
  } as unknown as AffiliateConfigService;

  function prismaWith(subscriptions: Record<string, unknown>[]): PrismaService {
    return {
      subscription: { findMany: jest.fn().mockResolvedValue(subscriptions) },
      user: {
        findMany: jest
          .fn()
          .mockResolvedValue(
            subscriptions.map((row) => ({ id: row['userId'] }))
          ),
      },
      trialGrant: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;
  }

  const row = (
    userId: string,
    planType: string,
    amountUsd: number,
    status = 'ACTIVE'
  ): Record<string, unknown> => ({
    userId,
    planType,
    amountUsd,
    status,
    expiresAt: null,
    billingProvider: null,
    dLocalPaymentId: null,
    stripeSubscriptionId: 'sub_test',
  });

  it('is what the paying subscribers pay: monthly, four-month / 4 and annual / 12', async () => {
    const result = await getProMrr(
      prismaWith([
        row('m', 'MONTHLY', 29),
        row('f', 'FOUR_MONTH', 80),
        row('y', 'YEARLY', 120),
      ]),
      config
    );
    expect(result).toMatchObject({
      mrr: 59,
      arr: 708,
      payingUsers: 3,
      monthlyProUsers: 1,
      fourMonthProUsers: 1,
      annualProUsers: 1,
      trialingProUsers: 0,
      monthlyPriceUsd: 29,
    });
  });

  it('counts a free trial apart and gives it no revenue', async () => {
    const result = await getProMrr(
      prismaWith([row('t', 'FOUR_MONTH', 80, 'TRIALING')]),
      config
    );
    expect(result).toMatchObject({
      mrr: 0,
      payingUsers: 0,
      trialingProUsers: 1,
    });
  });
});
