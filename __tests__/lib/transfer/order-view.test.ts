/**
 * @jest-environment node
 */

/**
 * WP-B2: what the customer is shown for an order. Built on the server: the QR
 * payload carries the amount, and the screen says, BEFORE paying, that the
 * seller is DavinTrade LLC and that the banking app will show the configured
 * payee name. Internal columns (slip key and hash, who approved, reject reason
 * of another review) are never included.
 */

import {
  crc16,
  parseTlv,
  buildPromptPayPayload,
} from '@/lib/transfer/promptpay';
import { orderView } from '@/lib/transfer/order-view';

const NOW = new Date('2026-12-12T10:00:00.000Z');
const CONFIG = {
  promptPayId: '0812345678',
  payeeName: 'Payee Name',
  bank: {
    bankName: 'Some Bank',
    accountNumber: '123-4-56789-0',
    accountName: 'Account Name',
  },
};
const ORDER = {
  id: 'ord-1',
  reference: 'DT23456789AB',
  userId: 'user-1',
  planType: 'FOUR_MONTH',
  priceUsd: 95,
  amountThb: 3325,
  fxRate: 35,
  fxAsOf: NOW,
  expiresAt: new Date(NOW.getTime() + 48 * 60 * 60 * 1000),
  status: 'AWAITING_SLIP',
  payeeNameShown: 'Payee Name',
  slipKey: null,
  submittedAt: null,
};

describe('orderView', () => {
  it('names the order, the plan, the baht amount and the deadline', () => {
    const view = orderView(ORDER, CONFIG, NOW);
    expect(view).toMatchObject({
      reference: 'DT23456789AB',
      planType: 'FOUR_MONTH',
      amountThb: 3325,
      priceUsd: 95,
      expiresAt: ORDER.expiresAt.toISOString(),
      status: 'AWAITING_SLIP',
    });
  });

  it("carries a QR payload with this order's amount and a valid CRC", () => {
    const { qrPayload } = orderView(ORDER, CONFIG, NOW);
    expect(qrPayload).toBe(
      buildPromptPayPayload({ target: '0812345678', amountThb: 3325 })
    );
    const fields = new Map(parseTlv(qrPayload!).map((f) => [f.tag, f.value]));
    expect(fields.get('54')).toBe('3325.00');
    expect(qrPayload!.slice(-4)).toBe(crc16(qrPayload!.slice(0, -4)));
  });

  it('says who the seller is and what the banking app will show, before paying', () => {
    const { notice } = orderView(ORDER, CONFIG, NOW);
    expect(notice).toEqual({
      seller: 'DavinTrade LLC',
      payeeName: 'Payee Name',
    });
  });

  it("shows the payee name the order was made with, not today's setting", () => {
    const view = orderView(
      { ...ORDER, payeeNameShown: 'Old Name' },
      CONFIG,
      NOW
    );
    expect(view.notice.payeeName).toBe('Old Name');
  });

  it('includes bank details only when configured', () => {
    expect(orderView(ORDER, CONFIG, NOW).bank).toEqual(CONFIG.bank);
    expect(orderView(ORDER, { ...CONFIG, bank: null }, NOW).bank).toBeNull();
  });

  it('shows an unpaid order past its time as EXPIRED and drops the QR and bank details', () => {
    const view = orderView(
      { ...ORDER, expiresAt: new Date(NOW.getTime() - 1) },
      CONFIG,
      NOW
    );
    expect(view.status).toBe('EXPIRED');
    expect(view.qrPayload).toBeNull();
    expect(view.bank).toBeNull();
  });

  it.each(['PENDING_REVIEW', 'APPROVED', 'REJECTED', 'REFUNDED'])(
    'shows no QR or bank details once the order is %s',
    (status) => {
      const view = orderView({ ...ORDER, status }, CONFIG, NOW);
      expect(view.status).toBe(status);
      expect(view.qrPayload).toBeNull();
      expect(view.bank).toBeNull();
    }
  );

  it('never includes internal columns', () => {
    const view = orderView(
      {
        ...ORDER,
        slipKey: 'transfer-slips/ord-1/x.jpg',
        submittedAt: NOW,
        status: 'PENDING_REVIEW',
      },
      CONFIG,
      NOW
    );
    const text = JSON.stringify(view);
    for (const secret of [
      'slipKey',
      'slipSha256',
      'transfer-slips',
      'userId',
      'user-1',
      'ord-1',
      'approvedBy',
      '0812345678',
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});
