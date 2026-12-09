/**
 * What a customer is shown for their transfer order (WP-B2). Built on the
 * server so the QR payload carries this order's amount and the notice cannot
 * be edited by the client.
 *
 * Before paying the customer is told two things: the seller is DavinTrade LLC,
 * and their banking app will show the configured payee name. Only an order that
 * is still waiting for its slip shows the QR and the bank details; an expired,
 * reviewed, approved or refunded order shows neither. Internal columns (user
 * and order ids, slip key and hash, who approved) are never included, and
 * neither is the PromptPay id except inside the QR payload.
 *
 * @module lib/transfer/order-view
 */

import type { TransferConfig } from './config';
import { effectiveStatus, type TransferOrderRow } from './orders';
import { buildPromptPayPayload } from './promptpay';

/** The legal seller, named to the customer before they pay. */
export const SELLER_NAME = 'DavinTrade LLC';

export interface OrderView {
  reference: string;
  planType: string;
  priceUsd: number;
  amountThb: number;
  expiresAt: string;
  status: string;
  qrPayload: string | null;
  bank: TransferConfig['bank'];
  notice: { seller: string; payeeName: string };
}

export function orderView(
  order: TransferOrderRow,
  config: TransferConfig,
  now: Date
): OrderView {
  const status = effectiveStatus(order, now);
  const payable = status === 'AWAITING_SLIP';
  return {
    reference: order.reference,
    planType: order.planType,
    priceUsd: order.priceUsd,
    amountThb: order.amountThb,
    expiresAt: order.expiresAt.toISOString(),
    status,
    qrPayload: payable
      ? buildPromptPayPayload({
          target: config.promptPayId,
          amountThb: order.amountThb,
        })
      : null,
    bank: payable ? config.bank : null,
    notice: { seller: SELLER_NAME, payeeName: order.payeeNameShown },
  };
}
