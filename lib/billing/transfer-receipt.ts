/**
 * The receipt of a Thai bank-transfer payment (WP-B3). The seller is always
 * DavinTrade LLC (not the configurable dLocal seller block), the receiving
 * channel is the configured Thai payee name, and the amounts are the USD price
 * and the baht actually received.
 *
 * Server only.
 *
 * @module lib/billing/transfer-receipt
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

export const TRANSFER_SELLER_NAME = 'DavinTrade LLC';

export function buildTransferReceipt(
  payment: {
    id: string;
    createdAt: Date;
    paidAt: Date | null;
    amount: number | string | { toString(): string };
    amountUSD: number | string | { toString(): string };
    currency: string;
    planType: string | null;
  },
  customer: ReceiptCustomerInput,
  payeeName: string | null
): ReceiptData {
  const paidAt = payment.paidAt ?? payment.createdAt;
  const totalUsd = roundMoney(Number(payment.amountUSD));
  const local = roundMoney(Number(payment.amount));
  const channel = payeeName ? ` to "${payeeName}"` : '';

  return {
    receiptNumber: receiptNumberFor(payment.id),
    invoiceNumber: invoiceNumberFor(payment.id, paidAt),
    datePaid: paidAt,
    paymentMethod: 'Bank transfer (PromptPay)',
    seller: { ...getReceiptSeller(), name: TRANSFER_SELLER_NAME },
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
      note: `Paid in ${payment.currency.toUpperCase()} by bank transfer${channel}. Prices are set in USD; the conversion is shown below.`,
      rateLabel: 'Exchange rate used for this order',
    },
  };
}
