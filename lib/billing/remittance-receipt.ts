/**
 * The receipt of a payment made through a remittance agent (Remittance M2b).
 * The amounts are the USD price of the pass and what the buyer paid in local
 * money; no agent, account or fee is named.
 *
 * Server only.
 *
 * @module lib/billing/remittance-receipt
 */

import {
  getReceiptSeller,
  invoiceNumberFor,
  planDescription,
  receiptNumberFor,
  type ReceiptCustomerInput,
  type ReceiptData,
} from './dlocal-receipt';
import { impliedExchangeRate, roundMoney } from './invoice-amounts';

export function buildRemittanceReceipt(
  payment: {
    id: string;
    createdAt: Date;
    paidAt: Date | null;
    amount: number | string | { toString(): string };
    amountUSD: number | string | { toString(): string };
    currency: string;
    planType: string | null;
  },
  customer: ReceiptCustomerInput
): ReceiptData {
  const paidAt = payment.paidAt ?? payment.createdAt;
  const totalUsd = roundMoney(Number(payment.amountUSD));
  const local = roundMoney(Number(payment.amount));

  return {
    receiptNumber: receiptNumberFor(payment.id),
    invoiceNumber: invoiceNumberFor(payment.id, paidAt),
    datePaid: paidAt,
    paymentMethod: 'Local payment agent',
    seller: getReceiptSeller(),
    billTo: [customer.name, customer.email].filter((line): line is string =>
      Boolean(line)
    ),
    items: [
      {
        description: planDescription(payment.planType),
        period: null,
        quantity: 1,
        unitPriceUsd: totalUsd,
        amountUsd: totalUsd,
      },
    ],
    subtotalUsd: totalUsd,
    discount: null,
    totalUsd,
    amountPaid: { amount: local, currency: payment.currency },
    exchangeRate: impliedExchangeRate(local, totalUsd),
    paidVia: {
      note: `Paid in ${payment.currency.toUpperCase()} by local transfer through a payment agent. Prices are set in USD; the conversion is shown below.`,
      rateLabel: 'Exchange rate used for this order',
    },
  };
}
