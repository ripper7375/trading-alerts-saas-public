/**
 * @jest-environment node
 */

import { buildRemittanceReceipt } from '@/lib/billing/remittance-receipt';

const payment = {
  id: 'pay_remittance_01',
  createdAt: new Date('2027-01-15T09:00:00.000Z'),
  paidAt: new Date('2027-01-15T11:00:00.000Z'),
  amount: 93.4,
  amountUSD: 20,
  currency: 'MYR',
  planType: 'MONTHLY',
};

describe('the receipt of a payment made through a remittance agent', () => {
  const receipt = buildRemittanceReceipt(payment, {
    name: 'Buyer',
    email: 'buyer@example.com',
  });

  it('shows the USD price, what was paid locally and the rate between them', () => {
    expect(receipt.totalUsd).toBe(20);
    expect(receipt.subtotalUsd).toBe(20);
    expect(receipt.discount).toBeNull();
    expect(receipt.amountPaid).toEqual({ amount: 93.4, currency: 'MYR' });
    expect(receipt.exchangeRate).toBeCloseTo(4.67, 5);
    expect(receipt.datePaid).toEqual(payment.paidAt);
    expect(receipt.items[0]?.description).toBe('DavinTrade PRO - Monthly');
    expect(receipt.billTo).toEqual(['Buyer', 'buyer@example.com']);
  });

  it('names the channel, and neither dLocal nor any agent', () => {
    expect(receipt.paymentMethod).toBe('Local payment agent');
    expect(receipt.paidVia?.note).toContain('Paid in MYR');
    expect(JSON.stringify(receipt)).not.toMatch(/dlocal/i);
  });
});
