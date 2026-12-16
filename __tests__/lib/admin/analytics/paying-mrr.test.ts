/**
 * @jest-environment node
 */

/**
 * MRR from the subscribers who pay, at what each pays: a trial pays nothing, a private-offer
 * subscriber pays the offer's price, a prepaid plan counts until it expires, staff do not count.
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';

import {
  computePayingMrr,
  PLAN_MONTHS,
  type PayingMrrDb,
  type PayingSubscriptionRow,
  type PayingTrialRow,
} from '@/lib/admin/analytics/paying-mrr';

const NOW = new Date('2026-12-20T00:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

function sub(
  userId: string,
  planType: string,
  amountUsd: number,
  extra: Partial<PayingSubscriptionRow> = {}
): PayingSubscriptionRow {
  return {
    userId,
    planType,
    amountUsd,
    status: 'ACTIVE',
    expiresAt: null,
    billingProvider: null,
    dLocalPaymentId: null,
    stripeSubscriptionId: 'sub_test',
    ...extra,
  };
}

function fakeDb(
  subscriptions: PayingSubscriptionRow[],
  options: { notPro?: string[]; grants?: PayingTrialRow[] } = {}
): { db: PayingMrrDb; calls: Record<string, unknown> } {
  const calls: Record<string, unknown> = {};
  const db: PayingMrrDb = {
    subscription: {
      findMany: async (args) => {
        calls['subscription'] = args;
        return subscriptions;
      },
    },
    user: {
      findMany: async (args) => {
        calls['user'] = args;
        return subscriptions
          .map((s) => ({ id: s.userId }))
          .filter((u) => !(options.notPro ?? []).includes(u.id));
      },
    },
    trialGrant: { findMany: async () => options.grants ?? [] },
  };
  return { db, calls };
}

const grant = (
  userId: string,
  overrides: Partial<PayingTrialRow> = {}
): PayingTrialRow => ({
  userId,
  path: 'card',
  endsAt: new Date(NOW.getTime() - 3 * DAY),
  excluded: null,
  ...overrides,
});

describe('PLAN_MONTHS', () => {
  it('has the months of each period', () => {
    expect(PLAN_MONTHS).toEqual({ MONTHLY: 1, FOUR_MONTH: 4, YEARLY: 12 });
  });
});

describe('computePayingMrr', () => {
  it('is zero without subscribers', async () => {
    await expect(computePayingMrr(fakeDb([]).db, NOW)).resolves.toEqual({
      mrr: 0,
      arr: 0,
      payingUsers: 0,
      monthlyUsers: 0,
      fourMonthUsers: 0,
      annualUsers: 0,
      trialingUsers: 0,
    });
  });

  it('weights each plan by its months: monthly, four-month price / 4, annual price / 12', async () => {
    const { db } = fakeDb([
      sub('m', 'MONTHLY', 29),
      sub('f', 'FOUR_MONTH', 80),
      sub('y', 'YEARLY', 120),
    ]);
    const result = await computePayingMrr(db, NOW);
    expect(result).toMatchObject({
      mrr: 59, // 29 + 20 + 10
      arr: 708,
      payingUsers: 3,
      monthlyUsers: 1,
      fourMonthUsers: 1,
      annualUsers: 1,
    });
  });

  it('prices each subscriber at what they pay, so a private-offer plan is $20 beside a public $29', async () => {
    const { db } = fakeDb([
      sub('offer', 'MONTHLY', 20),
      sub('public', 'MONTHLY', 29),
    ]);
    expect((await computePayingMrr(db, NOW)).mrr).toBe(49);
  });

  it('asks only for paying states and the three plans, and only PRO accounts of ordinary users', async () => {
    const { db, calls } = fakeDb([sub('a', 'MONTHLY', 20)]);
    await computePayingMrr(db, NOW);
    expect(calls['subscription']).toMatchObject({
      where: {
        status: { in: ['ACTIVE', 'PAST_DUE', 'TRIALING'] },
        planType: { in: ['MONTHLY', 'FOUR_MONTH', 'YEARLY'] },
      },
    });
    expect(calls['user']).toMatchObject({
      where: { tier: 'PRO', role: 'USER' },
    });
  });

  describe('a trial pays nothing', () => {
    it('a TRIALING subscription is a trial, counted apart', async () => {
      const result = await computePayingMrr(
        fakeDb([sub('t', 'FOUR_MONTH', 80, { status: 'TRIALING' })]).db,
        NOW
      );
      expect(result).toMatchObject({
        mrr: 0,
        payingUsers: 0,
        trialingUsers: 1,
      });
    });

    it('a subscription the checkout marked ACTIVE inside the trial window is a trial too', async () => {
      const { db } = fakeDb([sub('t', 'FOUR_MONTH', 80)], {
        grants: [grant('t', { endsAt: new Date(NOW.getTime() + 2 * DAY) })],
      });
      expect(await computePayingMrr(db, NOW)).toMatchObject({
        mrr: 0,
        trialingUsers: 1,
      });
    });

    it('once the trial has ended and the card was charged, the subscriber counts', async () => {
      const { db } = fakeDb([sub('t', 'FOUR_MONTH', 80)], {
        grants: [grant('t')],
      });
      expect(await computePayingMrr(db, NOW)).toMatchObject({
        mrr: 20,
        payingUsers: 1,
        trialingUsers: 0,
      });
    });

    it('a no-card trial has no subscription, so it is never in MRR (and a transfer payer inside the window still counts)', async () => {
      const { db } = fakeDb(
        [
          sub('paid-by-transfer', 'FOUR_MONTH', 80, {
            billingProvider: 'BANK_TRANSFER',
            expiresAt: new Date(NOW.getTime() + 60 * DAY),
          }),
        ],
        {
          grants: [
            grant('paid-by-transfer', {
              path: 'no_card',
              endsAt: new Date(NOW.getTime() + 1 * DAY),
            }),
          ],
        }
      );
      expect(await computePayingMrr(db, NOW)).toMatchObject({
        mrr: 20,
        payingUsers: 1,
      });
    });
  });

  describe('a subscription needs a payment system behind it', () => {
    it('leaves out a row with no Stripe subscription, no dLocal payment and no prepaid provider (a test or hand-made account)', async () => {
      const { db } = fakeDb([
        sub('hand-made', 'MONTHLY', 20, { stripeSubscriptionId: null }),
        sub('card', 'MONTHLY', 20),
      ]);
      expect(await computePayingMrr(db, NOW)).toMatchObject({
        mrr: 20,
        payingUsers: 1,
      });
    });

    it.each([
      ['a dLocal payment', { dLocalPaymentId: 'D-1' }],
      ['a bank-transfer plan', { billingProvider: 'BANK_TRANSFER' }],
    ])('still counts a plan paid through %s', async (_label, marker) => {
      const { db } = fakeDb([
        sub('a', 'MONTHLY', 20, {
          stripeSubscriptionId: null,
          expiresAt: new Date(NOW.getTime() + DAY),
          ...marker,
        }),
      ]);
      expect((await computePayingMrr(db, NOW)).mrr).toBe(20);
    });
  });

  describe('a prepaid plan counts until it expires', () => {
    it('counts a bank-transfer plan before its expiry', async () => {
      const { db } = fakeDb([
        sub('a', 'FOUR_MONTH', 80, {
          billingProvider: 'BANK_TRANSFER',
          expiresAt: new Date(NOW.getTime() + DAY),
        }),
      ]);
      expect((await computePayingMrr(db, NOW)).mrr).toBe(20);
    });

    it.each([
      ['an expired bank-transfer plan', { billingProvider: 'BANK_TRANSFER' }],
      ['an expired dLocal plan', { dLocalPaymentId: 'D-1' }],
    ])('leaves out %s', async (_label, marker) => {
      const { db } = fakeDb([
        sub('a', 'MONTHLY', 20, {
          ...marker,
          expiresAt: new Date(NOW.getTime() - DAY),
        }),
      ]);
      expect((await computePayingMrr(db, NOW)).mrr).toBe(0);
    });

    it('does not apply the expiry test to a card subscription whose next date is not updated yet', async () => {
      const { db } = fakeDb([
        sub('a', 'MONTHLY', 20, { expiresAt: new Date(NOW.getTime() - DAY) }),
      ]);
      expect((await computePayingMrr(db, NOW)).mrr).toBe(20);
    });
  });

  describe('reseller plans carry no price, so they never enter MRR (Reseller M2)', () => {
    it.each([
      ['a redeemed reseller code', 'RESELLER_CODE'],
      ["a partner's complimentary plan", 'RESELLER_COMP'],
    ])(
      'leaves out %s (amountUsd = 0) and does not disturb the card row',
      async (_label, billingProvider) => {
        const { db } = fakeDb([
          sub('reseller', 'MONTHLY', 0, {
            stripeSubscriptionId: null,
            billingProvider,
            expiresAt: new Date(NOW.getTime() + 30 * DAY),
          }),
          sub('card', 'MONTHLY', 20),
        ]);
        expect(await computePayingMrr(db, NOW)).toMatchObject({
          mrr: 20,
          payingUsers: 1,
        });
      }
    );

    it('leaves out a reseller row even when its price is accidentally non-zero only after the plan expired', async () => {
      const { db } = fakeDb([
        sub('reseller', 'MONTHLY', 0, {
          stripeSubscriptionId: null,
          billingProvider: 'RESELLER_CODE',
          expiresAt: new Date(NOW.getTime() - DAY),
        }),
      ]);
      expect(await computePayingMrr(db, NOW)).toMatchObject({
        mrr: 0,
        payingUsers: 0,
      });
    });
  });

  describe('a card subscription whose period ended long ago is stale', () => {
    it.each([
      [
        'six days past its period end (a late webhook or a retried payment)',
        6 * DAY,
        20,
      ],
      ['eight days past its period end', 8 * DAY, 0],
      ['months past its period end (a test-mode leftover)', 90 * DAY, 0],
    ])('%s', async (_label, pastMs, expected) => {
      const { db } = fakeDb([
        sub('a', 'MONTHLY', 20, {
          expiresAt: new Date(NOW.getTime() - pastMs),
        }),
      ]);
      expect((await computePayingMrr(db, NOW)).mrr).toBe(expected);
    });

    it('still counts a card subscription with no period end recorded, and one that renews in the future', async () => {
      const { db } = fakeDb([
        sub('none', 'MONTHLY', 20, { expiresAt: null }),
        sub('future', 'MONTHLY', 20, {
          expiresAt: new Date(NOW.getTime() + 20 * DAY),
        }),
      ]);
      expect((await computePayingMrr(db, NOW)).mrr).toBe(40);
    });
  });

  describe('who is left out', () => {
    it('an account no longer on the PRO tier, or not an ordinary user (the user query decides)', async () => {
      const { db } = fakeDb(
        [sub('gone', 'MONTHLY', 20), sub('kept', 'MONTHLY', 20)],
        {
          notPro: ['gone'],
        }
      );
      expect(await computePayingMrr(db, NOW)).toMatchObject({
        mrr: 20,
        payingUsers: 1,
      });
    });

    it.each(['staff', 'tester'])(
      'an account marked %s on its trial record',
      async (mark) => {
        const { db } = fakeDb([sub('a', 'MONTHLY', 20)], {
          grants: [grant('a', { excluded: mark })],
        });
        expect((await computePayingMrr(db, NOW)).mrr).toBe(0);
      }
    );

    it('a duplicate-card trial is not a mark: that subscriber pays at once and counts', async () => {
      const { db } = fakeDb([sub('a', 'MONTHLY', 20)], {
        grants: [
          grant('a', {
            excluded: 'duplicate',
            endsAt: new Date(NOW.getTime() - DAY),
          }),
        ],
      });
      expect((await computePayingMrr(db, NOW)).mrr).toBe(20);
    });

    it.each([
      ['a THREE_DAY plan (not asked for)', 'THREE_DAY', 5],
      ['a zero amount', 'MONTHLY', 0],
      ['no plan type', null as unknown as string, 20],
    ])('%s', async (_label, planType, amount) => {
      const { db } = fakeDb([sub('a', planType, amount)]);
      expect((await computePayingMrr(db, NOW)).mrr).toBe(0);
    });
  });
});

describe('the money-service copy', () => {
  const read = (path: string): string =>
    readFileSync(
      resolve(__dirname, '..', '..', '..', '..', path),
      'utf8'
    ).replace(/\r\n/g, '\n');

  it('money-service/src/admin/paying-mrr.ts is byte-identical to lib/admin/analytics/paying-mrr.ts', () => {
    expect(read('money-service/src/admin/paying-mrr.ts')).toBe(
      read('lib/admin/analytics/paying-mrr.ts')
    );
  });
});
