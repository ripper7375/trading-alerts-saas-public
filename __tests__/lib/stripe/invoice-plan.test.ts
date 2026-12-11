/**
 * invoicePlan: the billing period and list price an invoice bills, read from
 * the subscription's own line (Manage Subscription S3, defect B8).
 *
 * The line shapes below are the ones Stripe returned in test mode for a
 * monthly-to-yearly upgrade with `proration_behavior: 'always_invoice'`: the
 * credit for the unused monthly time (an `invoiceitem`, `proration: true`,
 * priced monthly) comes FIRST, then the yearly subscription line.
 */

import type Stripe from 'stripe';

import { invoicePlan } from '@/lib/stripe/invoice-plan';
import { invoicePlan as moneyServiceInvoicePlan } from '../../../money-service/src/stripe/invoice-plan';

type Line = Pick<
  Stripe.InvoiceLineItem,
  'type' | 'proration' | 'amount' | 'description'
> & {
  price: {
    currency: string;
    unit_amount: number | null;
    recurring: { interval: 'month' | 'year'; interval_count?: number } | null;
  } | null;
};

const MONTHLY_PRICE = {
  currency: 'usd',
  unit_amount: 2900,
  recurring: { interval: 'month' as const },
};
const FOUR_MONTH_PRICE = {
  currency: 'usd',
  unit_amount: 8000,
  recurring: { interval: 'month' as const, interval_count: 4 },
};
const YEARLY_PRICE = {
  currency: 'usd',
  unit_amount: 29000,
  recurring: { interval: 'year' as const },
};

const creditLine: Line = {
  description: 'Unused time on PRO after 31 Oct 2026',
  type: 'invoiceitem',
  proration: true,
  amount: -1965,
  price: MONTHLY_PRICE,
};
const yearlyLine: Line = {
  description: '1 × PRO (at $290.00 / year)',
  type: 'subscription',
  proration: false,
  amount: 29000,
  price: YEARLY_PRICE,
};
const fourMonthLine: Line = {
  description: '1 × PRO (at $80.00 / 4 months)',
  type: 'subscription',
  proration: false,
  amount: 8000,
  price: FOUR_MONTH_PRICE,
};
const monthlyLine: Line = {
  description: '1 × PRO (at $29.00 / month)',
  type: 'subscription',
  proration: false,
  amount: 2900,
  price: MONTHLY_PRICE,
};
const oneOffLine: Line = {
  description: 'Setup',
  type: 'invoiceitem',
  proration: false,
  amount: 500,
  price: { currency: 'usd', unit_amount: 500, recurring: null },
};

function invoiceWith(...lines: Line[]): Stripe.Invoice {
  return { lines: { data: lines } } as unknown as Stripe.Invoice;
}

const implementations: Array<[string, typeof invoicePlan]> = [
  ['the monolith copy', invoicePlan],
  ["money-service's copy", moneyServiceInvoicePlan],
];

describe.each(implementations)('invoicePlan (%s)', (_name, plan) => {
  it('an ordinary monthly invoice is monthly at the monthly price', () => {
    expect(plan(invoiceWith(monthlyLine))).toEqual({
      planType: 'MONTHLY',
      months: 1,
      listPriceUsd: 29,
    });
  });

  it('an ordinary yearly invoice is yearly at the yearly price', () => {
    expect(plan(invoiceWith(yearlyLine))).toEqual({
      planType: 'YEARLY',
      months: 12,
      listPriceUsd: 290,
    });
  });

  it('B8: a prorated upgrade invoice is YEARLY at the yearly price when the credit line comes first', () => {
    expect(plan(invoiceWith(creditLine, yearlyLine))).toEqual({
      planType: 'YEARLY',
      months: 12,
      listPriceUsd: 290,
    });
  });

  it('B8: the result does not depend on line order', () => {
    expect(plan(invoiceWith(yearlyLine, creditLine))).toEqual(
      plan(invoiceWith(creditLine, yearlyLine))
    );
  });

  it('skips a one-off line that has no recurring price', () => {
    expect(plan(invoiceWith(oneOffLine, yearlyLine))).toEqual({
      planType: 'YEARLY',
      months: 12,
      listPriceUsd: 290,
    });
  });

  it('a downgrade renewal invoice (monthly line after a yearly period) is monthly', () => {
    expect(plan(invoiceWith(monthlyLine))).toMatchObject({
      planType: 'MONTHLY',
      months: 1,
    });
  });

  it('falls back to a proration line only when it is the sole recurring line', () => {
    expect(plan(invoiceWith(creditLine))).toEqual({
      planType: 'MONTHLY',
      months: 1,
      listPriceUsd: 29,
    });
  });

  it('prefers a non-proration line even if it is not typed as a subscription line', () => {
    const untyped: Line = { ...yearlyLine, type: 'invoiceitem' };
    expect(plan(invoiceWith(creditLine, untyped))).toMatchObject({
      planType: 'YEARLY',
    });
  });

  it('an invoice with no lines has no known plan, one month and no price', () => {
    const none = { planType: null, months: 1, listPriceUsd: null };
    expect(plan(invoiceWith())).toEqual(none);
    expect(plan({} as Stripe.Invoice)).toEqual(none);
  });

  it('does not report a list price for a non-USD line', () => {
    const eur: Line = {
      ...monthlyLine,
      price: { ...MONTHLY_PRICE, currency: 'eur' },
    };
    expect(plan(invoiceWith(eur))).toEqual({
      planType: 'MONTHLY',
      months: 1,
      listPriceUsd: null,
    });
  });
  it('a four-month invoice is FOUR_MONTH, 4 months, at the four-month price', () => {
    expect(plan(invoiceWith(fourMonthLine))).toEqual({
      planType: 'FOUR_MONTH',
      months: 4,
      listPriceUsd: 80,
    });
  });

  it('a four-month line is not mistaken for monthly when a monthly credit comes first', () => {
    expect(plan(invoiceWith(creditLine, fourMonthLine))).toMatchObject({
      planType: 'FOUR_MONTH',
      months: 4,
    });
  });

  it('an unknown cadence (every 2 months) is not reported as a PRO plan', () => {
    const everyTwo: Line = {
      ...monthlyLine,
      price: {
        ...MONTHLY_PRICE,
        recurring: { interval: 'month' as const, interval_count: 2 },
      },
    };
    expect(plan(invoiceWith(everyTwo))).toMatchObject({
      planType: null,
      months: 1,
    });
  });
});
