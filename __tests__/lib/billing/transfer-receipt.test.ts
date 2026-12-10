/**
 * @jest-environment node
 */

/**
 * WP-B3: a bank-transfer receipt names DavinTrade LLC as the seller and the
 * Thai payee name as the receiving channel, in USD with the baht actually paid.
 */

import { buildTransferReceipt } from '@/lib/billing/transfer-receipt';
import { renderReceiptPdf } from '@/lib/billing/receipt-pdf';

const PAYMENT = {
  id: 'pay_12345678abcdef',
  createdAt: new Date('2026-12-15T09:00:00.000Z'),
  paidAt: new Date('2026-12-15T09:00:00.000Z'),
  amount: 3325,
  amountUSD: 95,
  currency: 'THB',
  planType: 'FOUR_MONTH',
};
const CUSTOMER = { name: 'Buyer', email: 'buyer@example.com' };

describe('buildTransferReceipt', () => {
  const receipt = buildTransferReceipt(PAYMENT, CUSTOMER, 'Payee Name');

  it('names DavinTrade LLC as the seller, whatever the environment says', () => {
    expect(receipt.seller.name).toBe('DavinTrade LLC');
  });

  it('names the receiving channel and keeps the baht actually paid', () => {
    expect(receipt.paidVia).toEqual({
      note: 'Paid in THB by bank transfer to "Payee Name". Prices are set in USD; the conversion is shown below.',
      rateLabel: 'Exchange rate used for this order',
    });
    expect(receipt.amountPaid).toEqual({ amount: 3325, currency: 'THB' });
    expect(receipt.totalUsd).toBe(95);
    expect(receipt.exchangeRate).toBeCloseTo(35, 5);
    expect(receipt.paymentMethod).toBe('Bank transfer (PromptPay)');
  });

  it('describes a four-month and a yearly plan correctly', () => {
    expect(receipt.items[0]!.description).toBe('Trading Alerts PRO - 4 Months');
    expect(
      buildTransferReceipt({ ...PAYMENT, planType: 'YEARLY' }, CUSTOMER, 'P')
        .items[0]!.description
    ).toBe('Trading Alerts PRO - Annual');
  });

  it('omits the payee name when it is not configured, rather than inventing one', () => {
    expect(buildTransferReceipt(PAYMENT, CUSTOMER, null).paidVia?.note).toBe(
      'Paid in THB by bank transfer. Prices are set in USD; the conversion is shown below.'
    );
  });

  it('renders to a PDF', async () => {
    const pdf = await renderReceiptPdf(receipt);
    expect(Buffer.from(pdf).subarray(0, 5).toString()).toBe('%PDF-');
  });
});
