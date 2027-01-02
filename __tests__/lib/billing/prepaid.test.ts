/**
 * @jest-environment node
 */

/**
 * WP-P1: provider-neutral prepaid helpers. A prepaid plan (dLocal today, bank
 * transfer and Skrill later) buys a period that ends at `expiresAt`; nothing
 * renews it. `lib/billing/prepaid.ts` is a byte copy of
 * `money-service/src/stripe/prepaid.ts`; the last test fails on any difference.
 *
 * @module __tests__/lib/billing/prepaid.test
 */

import fs from 'fs';
import path from 'path';

import {
  CUSTOMER_PREPAID_PROVIDERS,
  PREPAID_PROVIDERS,
  clearedPrepaidFields,
  customerPrepaidRowsWhere,
  isNonStripePrepaidRow,
  isPrepaidProvider,
  prepaidProviderOf,
  prepaidRowsWhere,
  stackedExpiryByMonths,
} from '@/lib/billing/prepaid';

describe('isPrepaidProvider', () => {
  it.each([
    'DLOCAL',
    'BANK_TRANSFER',
    'SKRILL',
    'RESELLER_CODE',
    'RESELLER_COMP',
    'REMITTANCE_AGENT',
  ])('%s is prepaid', (value) => {
    expect(isPrepaidProvider(value)).toBe(true);
  });

  it.each(['STRIPE', 'dlocal', '', null, undefined, 7])(
    '%p is not prepaid',
    (value) => {
      expect(isPrepaidProvider(value)).toBe(false);
    }
  );

  it('lists exactly the six providers', () => {
    expect([...PREPAID_PROVIDERS]).toEqual([
      'DLOCAL',
      'BANK_TRANSFER',
      'SKRILL',
      'RESELLER_CODE',
      'RESELLER_COMP',
      'REMITTANCE_AGENT',
    ]);
  });

  it('a customer is reminded about every prepaid provider except RESELLER_COMP', () => {
    expect([...CUSTOMER_PREPAID_PROVIDERS]).toEqual([
      'DLOCAL',
      'BANK_TRANSFER',
      'SKRILL',
      'RESELLER_CODE',
      'REMITTANCE_AGENT',
    ]);
  });
});

describe('prepaidProviderOf', () => {
  it('a dLocal payment id means DLOCAL, as before WP-P1', () => {
    expect(prepaidProviderOf({ dLocalPaymentId: 'dl_1' })).toBe('DLOCAL');
  });

  it('keeps the dLocal precedence even when a Stripe subscription id is stored', () => {
    expect(
      prepaidProviderOf({ dLocalPaymentId: 'dl_1', stripeSubscriptionId: 's' })
    ).toBe('DLOCAL');
  });

  it('reads billingProvider for a bank-transfer or Skrill row', () => {
    expect(prepaidProviderOf({ billingProvider: 'BANK_TRANSFER' })).toBe(
      'BANK_TRANSFER'
    );
    expect(prepaidProviderOf({ billingProvider: 'SKRILL' })).toBe('SKRILL');
  });

  it('reads billingProvider for a reseller code or a partner comp row', () => {
    expect(prepaidProviderOf({ billingProvider: 'RESELLER_CODE' })).toBe(
      'RESELLER_CODE'
    );
    expect(prepaidProviderOf({ billingProvider: 'RESELLER_COMP' })).toBe(
      'RESELLER_COMP'
    );
  });

  it('reads billingProvider for a pass bought through a remittance agent', () => {
    expect(prepaidProviderOf({ billingProvider: 'REMITTANCE_AGENT' })).toBe(
      'REMITTANCE_AGENT'
    );
    expect(
      prepaidProviderOf({
        billingProvider: 'REMITTANCE_AGENT',
        stripeSubscriptionId: 'sub_1',
      })
    ).toBeNull();
  });

  it('a live Stripe subscription outranks a non-dLocal prepaid marker', () => {
    expect(
      prepaidProviderOf({
        billingProvider: 'BANK_TRANSFER',
        stripeSubscriptionId: 'sub_1',
      })
    ).toBeNull();
  });

  it('a card row and an empty row are not prepaid', () => {
    expect(prepaidProviderOf({ stripeSubscriptionId: 'sub_1' })).toBeNull();
    expect(prepaidProviderOf({})).toBeNull();
    expect(prepaidProviderOf({ billingProvider: 'STRIPE' })).toBeNull();
    expect(prepaidProviderOf({ billingProvider: 'garbage' })).toBeNull();
  });
});

describe('prepaidRowsWhere', () => {
  it('matches dLocal rows, and bank-transfer/Skrill rows that hold no Stripe subscription', () => {
    expect(prepaidRowsWhere()).toEqual({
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
    });
  });

  it('expires both reseller providers (the downgrade cron uses this fragment)', () => {
    const second = prepaidRowsWhere().OR[1] as {
      billingProvider: { in: string[] };
    };
    expect(second.billingProvider.in).toEqual(
      expect.arrayContaining(['RESELLER_CODE', 'RESELLER_COMP'])
    );
  });

  it('returns a new object each call, so a caller cannot change the next one', () => {
    const first = prepaidRowsWhere();
    first.OR.length = 0;
    expect(prepaidRowsWhere().OR).toHaveLength(2);
  });
});

describe('customerPrepaidRowsWhere (renewal reminders)', () => {
  it('matches the same rows as prepaidRowsWhere except RESELLER_COMP', () => {
    expect(customerPrepaidRowsWhere()).toEqual({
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
    });
  });

  it('never lists RESELLER_COMP, so a partner is not sent a renewal reminder', () => {
    const second = customerPrepaidRowsWhere().OR[1] as {
      billingProvider: { in: string[] };
    };
    expect(second.billingProvider.in).not.toContain('RESELLER_COMP');
  });

  it('returns a new object each call', () => {
    const first = customerPrepaidRowsWhere();
    first.OR.length = 0;
    expect(customerPrepaidRowsWhere().OR).toHaveLength(2);
  });
});

describe('isNonStripePrepaidRow (D-2: which row a Stripe invoice must not touch)', () => {
  const pass = (row: Record<string, unknown>) => ({
    status: 'ACTIVE',
    billingProvider: 'REMITTANCE_AGENT',
    stripeSubscriptionId: null,
    ...row,
  });

  it.each([
    'BANK_TRANSFER',
    'SKRILL',
    'RESELLER_CODE',
    'RESELLER_COMP',
    'REMITTANCE_AGENT',
  ])('protects an ACTIVE %s pass from any invoice', (billingProvider) => {
    const row = pass({ billingProvider });
    expect(isNonStripePrepaidRow(row, 'sub_parked')).toBe(true);
    expect(isNonStripePrepaidRow(row, null)).toBe(true);
  });

  it('protects an ACTIVE dLocal pass', () => {
    const row = { status: 'ACTIVE', dLocalPaymentId: 'dl_1' };
    expect(isNonStripePrepaidRow(row, 'sub_parked')).toBe(true);
  });

  it('does not read the end date: a pass that ran out but is still ACTIVE is protected', () => {
    // The daily downgrade job has not reached it yet.
    expect(
      isNonStripePrepaidRow(
        pass({ expiresAt: new Date('2020-01-01T00:00:00.000Z') }),
        'sub_parked'
      )
    ).toBe(true);
  });

  it('lets a closed pass take the invoice of a subscription: a returning customer', () => {
    expect(isNonStripePrepaidRow(pass({ status: 'CANCELED' }), 'sub_new')).toBe(
      false
    );
  });

  it('refuses an invoice with no subscription on a closed pass too', () => {
    expect(isNonStripePrepaidRow(pass({ status: 'CANCELED' }), null)).toBe(
      true
    );
  });

  it.each([
    [
      'a card row with a stale prepaid marker',
      pass({ stripeSubscriptionId: 'sub_kept' }),
    ],
    ['a card row', { status: 'ACTIVE', stripeSubscriptionId: 'sub_kept' }],
    ['a row with no provider', { status: 'ACTIVE' }],
    ['no row', null],
    ['an undefined row', undefined],
  ])('leaves %s to the other rules', (_label, row) => {
    expect(isNonStripePrepaidRow(row, null)).toBe(false);
    expect(isNonStripePrepaidRow(row, 'sub_parked')).toBe(false);
  });
});

describe('clearedPrepaidFields', () => {
  it('nulls every prepaid column, so a card checkout leaves no prepaid marker', () => {
    expect(clearedPrepaidFields()).toEqual({
      billingProvider: null,
      prepaidReference: null,
      dLocalPaymentId: null,
      dLocalPaymentMethod: null,
      dLocalCountry: null,
      dLocalCurrency: null,
    });
  });
});

describe('stackedExpiryByMonths (calendar months, days left are kept)', () => {
  const NOW = Date.parse('2026-12-10T00:00:00.000Z');

  it('no current expiry starts now', () => {
    expect(stackedExpiryByMonths(null, 4, NOW).toISOString()).toBe(
      '2027-04-10T00:00:00.000Z'
    );
  });

  it('an early renewal starts where the plan ends', () => {
    const current = new Date('2027-01-31T00:00:00.000Z');
    expect(stackedExpiryByMonths(current, 4, NOW).toISOString()).toBe(
      '2027-05-31T00:00:00.000Z'
    );
  });

  it('a renewal after the plan ended starts now', () => {
    const current = new Date('2026-11-01T00:00:00.000Z');
    expect(stackedExpiryByMonths(current, 12, NOW).toISOString()).toBe(
      '2027-12-10T00:00:00.000Z'
    );
  });

  it('clamps the end of the month', () => {
    const current = new Date('2026-10-31T00:00:00.000Z');
    const now = Date.parse('2026-10-01T00:00:00.000Z');
    expect(stackedExpiryByMonths(current, 4, now).toISOString()).toBe(
      '2027-02-28T00:00:00.000Z'
    );
  });

  it('an unreadable date counts as already over', () => {
    expect(stackedExpiryByMonths('not a date', 4, NOW).toISOString()).toBe(
      '2027-04-10T00:00:00.000Z'
    );
  });
});

describe('byte copy', () => {
  it('lib/billing/prepaid.ts is identical to money-service/src/stripe/prepaid.ts', () => {
    const root = path.resolve(__dirname, '..', '..', '..');
    const read = (file: string): string =>
      fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
    expect(read('money-service/src/stripe/prepaid.ts')).toBe(
      read('lib/billing/prepaid.ts')
    );
  });
});
