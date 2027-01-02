/**
 * @jest-environment node
 */

/**
 * Which plan a subscription row holds, and which payments may land on it.
 * `lib/billing/held-plan.ts` is a byte copy of
 * `money-service/src/stripe/held-plan.ts`; the last test fails on any
 * difference.
 *
 * @module __tests__/lib/billing/held-plan.test
 */

import fs from 'fs';
import path from 'path';

import {
  blocksPrepaidPayment,
  cardCheckoutConflictOf,
  CHECKOUT_MIN_TRIAL_LEAD_MS,
  heldPlanKindOf,
  runningTrialEndOf,
  trialEndForCheckout,
} from '@/lib/billing/held-plan';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-21T12:00:00.000Z');
const FUTURE = new Date(NOW + 10 * DAY);
const PAST = new Date(NOW - 2 * DAY);

describe('heldPlanKindOf', () => {
  it.each([null, undefined])('holds nothing for %s', (row) => {
    expect(heldPlanKindOf(row, NOW)).toBeNull();
  });

  it.each(['ACTIVE', 'TRIALING', 'PAST_DUE', 'UNPAID'])(
    'a live card subscription (%s) is CARD even with no end date',
    (status) => {
      expect(
        heldPlanKindOf({ status, stripeSubscriptionId: 'sub_1' }, NOW)
      ).toBe('CARD');
    }
  );

  it('a cancel-at-period-end card plan stays ACTIVE until Stripe ends it, so it is CARD', () => {
    expect(
      heldPlanKindOf(
        { status: 'ACTIVE', stripeSubscriptionId: 'sub_1', expiresAt: FUTURE },
        NOW
      )
    ).toBe('CARD');
  });

  it.each([
    ['CANCELED', PAST],
    ['CANCELED', null],
    ['CANCELED', FUTURE],
    ['INACTIVE', PAST],
  ])('a dead card subscription (%s, date %s) holds nothing', (status, end) => {
    expect(
      heldPlanKindOf(
        { status, stripeSubscriptionId: 'sub_1', expiresAt: end },
        NOW
      )
    ).toBeNull();
  });

  it('a partner comp plan that is running is PARTNER_COMP', () => {
    expect(
      heldPlanKindOf(
        {
          status: 'ACTIVE',
          billingProvider: 'RESELLER_COMP',
          expiresAt: FUTURE,
        },
        NOW
      )
    ).toBe('PARTNER_COMP');
  });

  it.each(['BANK_TRANSFER', 'SKRILL', 'RESELLER_CODE', 'REMITTANCE_AGENT'])(
    'a running %s plan is PREPAID',
    (billingProvider) => {
      expect(
        heldPlanKindOf(
          { status: 'ACTIVE', billingProvider, expiresAt: FUTURE },
          NOW
        )
      ).toBe('PREPAID');
    }
  );

  it('a running dLocal plan is PREPAID', () => {
    expect(
      heldPlanKindOf(
        { status: 'ACTIVE', dLocalPaymentId: 'dl_1', expiresAt: FUTURE },
        NOW
      )
    ).toBe('PREPAID');
  });

  it('a prepaid plan with no end date counts as running', () => {
    expect(
      heldPlanKindOf(
        { status: 'ACTIVE', billingProvider: 'BANK_TRANSFER', expiresAt: null },
        NOW
      )
    ).toBe('PREPAID');
  });

  it.each(['BANK_TRANSFER', 'RESELLER_CODE', 'RESELLER_COMP'])(
    'an ended %s plan (downgrade job not run yet) holds nothing',
    (billingProvider) => {
      expect(
        heldPlanKindOf(
          { status: 'ACTIVE', billingProvider, expiresAt: PAST },
          NOW
        )
      ).toBeNull();
    }
  );

  it('an ACTIVE row with no card, no dLocal id and no known provider holds nothing', () => {
    expect(
      heldPlanKindOf({ status: 'ACTIVE', expiresAt: FUTURE }, NOW)
    ).toBeNull();
  });

  it('an unreadable end date is treated as no end date', () => {
    expect(
      heldPlanKindOf(
        {
          status: 'ACTIVE',
          billingProvider: 'BANK_TRANSFER',
          expiresAt: 'not a date',
        },
        NOW
      )
    ).toBe('PREPAID');
  });

  it('a card row wins over a stale prepaid marker on the same row', () => {
    expect(
      heldPlanKindOf(
        {
          status: 'ACTIVE',
          stripeSubscriptionId: 'sub_1',
          dLocalPaymentId: 'dl_1',
          expiresAt: FUTURE,
        },
        NOW
      )
    ).toBe('CARD');
  });
});

describe('blocksPrepaidPayment', () => {
  it('blocks the plans that cannot be stacked', () => {
    expect(blocksPrepaidPayment('CARD')).toBe(true);
    expect(blocksPrepaidPayment('PARTNER_COMP')).toBe(true);
  });

  it('lets a prepaid renewal through (the days stack) and an account with no plan', () => {
    expect(blocksPrepaidPayment('PREPAID')).toBe(false);
    expect(blocksPrepaidPayment(null)).toBe(false);
  });
});

describe('cardCheckoutConflictOf', () => {
  it('has no conflict with no row', () => {
    expect(cardCheckoutConflictOf(null, 'sub_new', NOW)).toBeNull();
  });

  it('has no conflict with a dead plan (a customer who cancelled and returns)', () => {
    expect(
      cardCheckoutConflictOf(
        {
          status: 'CANCELED',
          stripeSubscriptionId: 'sub_old',
          expiresAt: PAST,
        },
        'sub_new',
        NOW
      )
    ).toBeNull();
  });

  it('has no conflict when the same subscription is delivered again (replay)', () => {
    expect(
      cardCheckoutConflictOf(
        {
          status: 'ACTIVE',
          stripeSubscriptionId: 'sub_new',
          expiresAt: FUTURE,
        },
        'sub_new',
        NOW
      )
    ).toBeNull();
  });

  it('conflicts with a different live card subscription (double billing)', () => {
    expect(
      cardCheckoutConflictOf(
        {
          status: 'ACTIVE',
          stripeSubscriptionId: 'sub_other',
          expiresAt: FUTURE,
        },
        'sub_new',
        NOW
      )
    ).toBe('CARD');
  });

  it('conflicts with a running prepaid plan (the card write would erase its days)', () => {
    expect(
      cardCheckoutConflictOf(
        {
          status: 'ACTIVE',
          billingProvider: 'RESELLER_CODE',
          expiresAt: FUTURE,
        },
        'sub_new',
        NOW
      )
    ).toBe('PREPAID');
  });

  it('conflicts with a partner comp plan', () => {
    expect(
      cardCheckoutConflictOf(
        {
          status: 'ACTIVE',
          billingProvider: 'RESELLER_COMP',
          expiresAt: FUTURE,
        },
        'sub_new',
        NOW
      )
    ).toBe('PARTNER_COMP');
  });
});

describe('runningTrialEndOf (a user may subscribe before the trial ends)', () => {
  it('is the end date while the trial is ACTIVE and ahead', () => {
    expect(
      runningTrialEndOf({ trialStatus: 'ACTIVE', trialEndDate: FUTURE }, NOW)
    ).toEqual(FUTURE);
  });

  it.each(['NOT_STARTED', 'EXPIRED', 'CONVERTED', 'CANCELLED'])(
    'is null for a %s trial',
    (trialStatus) => {
      expect(
        runningTrialEndOf({ trialStatus, trialEndDate: FUTURE }, NOW)
      ).toBeNull();
    }
  );

  it.each([
    ['ended', { trialStatus: 'ACTIVE', trialEndDate: PAST }],
    ['with no end date', { trialStatus: 'ACTIVE', trialEndDate: null }],
    [
      'with an unreadable end date',
      { trialStatus: 'ACTIVE', trialEndDate: 'x' },
    ],
  ])('is null for an ACTIVE trial %s', (_label, row) => {
    expect(runningTrialEndOf(row, NOW)).toBeNull();
  });

  it.each([null, undefined])('is null for %s', (row) => {
    expect(runningTrialEndOf(row, NOW)).toBeNull();
  });
});

describe('trialEndForCheckout (the first charge falls on the day the trial ends)', () => {
  it('keeps the trial end when Stripe Checkout can hold the charge back that long', () => {
    const end = new Date(NOW + CHECKOUT_MIN_TRIAL_LEAD_MS);
    expect(trialEndForCheckout(end, NOW)).toEqual(end);
  });

  it('is null when the trial ends in less than two days (Stripe would refuse it)', () => {
    expect(
      trialEndForCheckout(new Date(NOW + CHECKOUT_MIN_TRIAL_LEAD_MS - 1), NOW)
    ).toBeNull();
    expect(trialEndForCheckout(new Date(NOW + DAY), NOW)).toBeNull();
  });

  it('asks for more than the two days Stripe requires, to cover the request time', () => {
    expect(CHECKOUT_MIN_TRIAL_LEAD_MS).toBeGreaterThan(2 * DAY);
  });

  it.each([null, undefined])('is null with no trial (%s)', (value) => {
    expect(trialEndForCheckout(value, NOW)).toBeNull();
  });
});

describe('the two copies', () => {
  const read = (file: string): string =>
    fs.readFileSync(path.join(process.cwd(), file), 'utf8');

  it('lib/billing and money-service hold the same bytes', () => {
    expect(read('money-service/src/stripe/held-plan.ts')).toBe(
      read('lib/billing/held-plan.ts')
    );
  });
});
