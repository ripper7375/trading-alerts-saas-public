/**
 * What a customer sees of their own order. No agent identity beyond the account to pay into, no fee,
 * no settlement figure, no queue. Pure.
 *
 * The account is shown only while the order is open to be paid, and only while both the account and
 * its agent are still in good standing: a frozen account or a suspended agent must not receive money.
 *
 * @module remittance/remittance-order.view
 */

export interface PaymentAccountView {
  railCode: string;
  bankOrWalletName: string;
  holderName: string;
  accountIdentifier: string;
  details: unknown;
}

export interface OwnerOrderView {
  reference: string;
  /** `WAITING_PAYMENT` past its time reads as `EXPIRED` before the cron has ended it. */
  status: string;
  countryCode: string;
  currency: string;
  localAmount: string;
  uniqueCode: number | null;
  retailPriceUsd: string;
  durationDays: number;
  createdAt: string;
  paymentExpiresAt: string;
  /** Some banks cap a first day of transfers to a payee the customer has not paid before. */
  newPayee: boolean;
  payment: PaymentAccountView | null;
  /** `true`: the order is open but its account may not be paid. Do not pay; ask support. */
  paymentBlocked: boolean;
}

export interface OwnerOrderRow {
  reference: string;
  status: string;
  countryCode: string;
  localCurrency: string;
  localAmountQuoted: { toString(): string };
  uniqueCodeOffset: number | null;
  retailPriceUsd: { toString(): string };
  subscriptionDurationDays: number;
  createdAt: Date;
  paymentExpiresAt: Date;
}

export function effectiveStatus(
  order: { status: string; paymentExpiresAt: Date },
  now: Date
): string {
  return order.status === 'WAITING_PAYMENT' &&
    order.paymentExpiresAt.getTime() <= now.getTime()
    ? 'EXPIRED'
    : order.status;
}

export function ownerOrderView(
  order: OwnerOrderRow,
  context: {
    now: Date;
    newPayee: boolean;
    /** `null`: the account may not be paid. Asked for only while the order is open. */
    account: PaymentAccountView | null;
  }
): OwnerOrderView {
  const status = effectiveStatus(order, context.now);
  const open = status === 'WAITING_PAYMENT';
  return {
    reference: order.reference,
    status,
    countryCode: order.countryCode,
    currency: order.localCurrency,
    localAmount: order.localAmountQuoted.toString(),
    uniqueCode: order.uniqueCodeOffset,
    retailPriceUsd: order.retailPriceUsd.toString(),
    durationDays: order.subscriptionDurationDays,
    createdAt: order.createdAt.toISOString(),
    paymentExpiresAt: order.paymentExpiresAt.toISOString(),
    newPayee: context.newPayee,
    payment: open ? context.account : null,
    paymentBlocked: open && context.account === null,
  };
}
