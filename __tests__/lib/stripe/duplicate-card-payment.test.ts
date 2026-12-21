/**
 * A card checkout paid for an account that already holds PRO is parked
 * (lib/stripe/duplicate-card-payment.ts): the new subscription is cancelled, an
 * admin is alerted to refund the one payment, the customer is told. Nothing here
 * touches the plan the account already holds.
 */

const mockAlertCreate = jest.fn();
const mockNotificationCreate = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    fraudAlert: { create: (...a: unknown[]) => mockAlertCreate(...a) },
    notification: { create: (...a: unknown[]) => mockNotificationCreate(...a) },
  },
}));

const mockCancelSubscription = jest.fn();
jest.mock('@/lib/stripe/stripe', () => ({
  __esModule: true,
  cancelSubscription: (...a: unknown[]) => mockCancelSubscription(...a),
}));

jest.mock('@/lib/logger', () => ({
  __esModule: true,
  logger: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));

import {
  DUPLICATE_PRO_PAYMENT_PATTERN,
  parkDuplicateCardPayment,
} from '@/lib/stripe/duplicate-card-payment';

const INPUT = {
  userId: 'user-1',
  sessionId: 'cs_new',
  subscriptionId: 'sub_new',
  customerId: 'cus_1',
  held: 'PREPAID' as const,
};

describe('parkDuplicateCardPayment', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCancelSubscription.mockResolvedValue({ id: 'sub_new' });
    mockAlertCreate.mockResolvedValue({ id: 'alert-1' });
    mockNotificationCreate.mockResolvedValue({ id: 'note-1' });
  });

  it('cancels the NEW subscription, and only that one, so it never bills again', async () => {
    const result = await parkDuplicateCardPayment(INPUT);

    expect(result).toEqual({ cancelled: true });
    expect(mockCancelSubscription).toHaveBeenCalledTimes(1);
    expect(mockCancelSubscription).toHaveBeenCalledWith('sub_new');
  });

  it('raises a HIGH alert with what an admin needs to refund the payment', async () => {
    await parkDuplicateCardPayment(INPUT);

    expect(mockAlertCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        pattern: DUPLICATE_PRO_PAYMENT_PATTERN,
        severity: 'HIGH',
        additionalData: {
          sessionId: 'cs_new',
          subscriptionId: 'sub_new',
          customerId: 'cus_1',
          held: 'PREPAID',
          cancelled: true,
        },
      }),
    });
  });

  it('tells the customer in the app, without promising a refund', async () => {
    await parkDuplicateCardPayment(INPUT);

    const { data } = mockNotificationCreate.mock.calls[0]![0] as {
      data: { userId: string; type: string; priority: string; body: string };
    };
    expect(data).toMatchObject({
      userId: 'user-1',
      type: 'SUBSCRIPTION',
      priority: 'HIGH',
    });
    expect(data.body).toContain('existing plan is unchanged');
    expect(data.body).not.toMatch(/refund/i);
  });

  it('says so in the alert when the new subscription could not be cancelled', async () => {
    mockCancelSubscription.mockRejectedValue(new Error('stripe is away'));

    const result = await parkDuplicateCardPayment(INPUT);

    expect(result).toEqual({ cancelled: false });
    const { data } = mockAlertCreate.mock.calls[0]![0] as {
      data: { description: string; additionalData: { cancelled: boolean } };
    };
    expect(data.description).toContain('could NOT be cancelled');
    expect(data.additionalData.cancelled).toBe(false);
    expect(mockNotificationCreate).toHaveBeenCalledTimes(1);
  });

  it('never throws: the webhook must answer Stripe, or it is retried into the same conflict', async () => {
    mockCancelSubscription.mockRejectedValue(new Error('stripe is away'));
    mockAlertCreate.mockRejectedValue(new Error('db blip'));
    mockNotificationCreate.mockRejectedValue(new Error('db blip'));

    await expect(parkDuplicateCardPayment(INPUT)).resolves.toEqual({
      cancelled: false,
    });
  });

  it('still cancels and notifies when the alert cannot be written', async () => {
    mockAlertCreate.mockRejectedValue(new Error('db blip'));

    await parkDuplicateCardPayment(INPUT);

    expect(mockCancelSubscription).toHaveBeenCalledWith('sub_new');
    expect(mockNotificationCreate).toHaveBeenCalledTimes(1);
  });
});
