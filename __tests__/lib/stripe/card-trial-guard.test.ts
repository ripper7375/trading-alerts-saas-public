/**
 * One free trial per payment card (lib/stripe/card-trial-guard.ts).
 */

const mockIdentityFindUnique = jest.fn();
const mockIdentityCreate = jest.fn();
const mockAlertFindFirst = jest.fn();
const mockAlertCreate = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    verifiedIdentity: {
      findUnique: (...a: unknown[]) => mockIdentityFindUnique(...a),
      create: (...a: unknown[]) => mockIdentityCreate(...a),
    },
    fraudAlert: {
      findFirst: (...a: unknown[]) => mockAlertFindFirst(...a),
      create: (...a: unknown[]) => mockAlertCreate(...a),
    },
  },
}));

const mockSubscriptionsRetrieve = jest.fn();
const mockSubscriptionsUpdate = jest.fn();
const mockCustomersRetrieve = jest.fn();
const mockGetCustomerPaymentMethods = jest.fn();
jest.mock('@/lib/stripe/stripe', () => ({
  __esModule: true,
  getStripeClient: () => ({
    subscriptions: {
      retrieve: (...a: unknown[]) => mockSubscriptionsRetrieve(...a),
      update: (...a: unknown[]) => mockSubscriptionsUpdate(...a),
    },
    customers: { retrieve: (...a: unknown[]) => mockCustomersRetrieve(...a) },
  }),
  getCustomerPaymentMethods: (...a: unknown[]) =>
    mockGetCustomerPaymentMethods(...a),
}));

import {
  cardFingerprintOfSubscription,
  claimCardForTrial,
  enforceOneTrialPerCard,
  hashCardFingerprint,
} from '@/lib/stripe/card-trial-guard';

const card = (fingerprint: string | null) => ({ card: { fingerprint } });
const INPUT = {
  userId: 'user-2',
  subscriptionId: 'sub_1',
  customerId: 'cus_1',
};

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  mockSubscriptionsRetrieve.mockResolvedValue({
    default_payment_method: card('fp_abc'),
  });
  mockIdentityFindUnique.mockResolvedValue(null);
  mockIdentityCreate.mockResolvedValue({});
  mockSubscriptionsUpdate.mockResolvedValue({});
  mockAlertFindFirst.mockResolvedValue(null);
  mockAlertCreate.mockResolvedValue({});
});

describe('hashCardFingerprint', () => {
  it('is a stable sha-256 that does not contain the fingerprint', () => {
    const hash = hashCardFingerprint('fp_abc');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashCardFingerprint('fp_abc'));
    expect(hash).not.toBe(hashCardFingerprint('fp_abd'));
    expect(hash).not.toContain('fp_abc');
  });
});

describe('cardFingerprintOfSubscription', () => {
  it('reads the subscription default payment method first', async () => {
    await expect(cardFingerprintOfSubscription('sub_1', 'cus_1')).resolves.toBe(
      'fp_abc'
    );
    expect(mockSubscriptionsRetrieve).toHaveBeenCalledWith('sub_1', {
      expand: ['default_payment_method'],
    });
    expect(mockCustomersRetrieve).not.toHaveBeenCalled();
  });

  it('falls back to the customer default, then to the first card on the customer', async () => {
    mockSubscriptionsRetrieve.mockResolvedValue({
      default_payment_method: null,
    });
    mockCustomersRetrieve.mockResolvedValue({
      deleted: false,
      invoice_settings: { default_payment_method: card('fp_customer') },
    });
    await expect(cardFingerprintOfSubscription('sub_1', 'cus_1')).resolves.toBe(
      'fp_customer'
    );

    mockCustomersRetrieve.mockResolvedValue({
      deleted: false,
      invoice_settings: { default_payment_method: null },
    });
    mockGetCustomerPaymentMethods.mockResolvedValue([card('fp_listed')]);
    await expect(cardFingerprintOfSubscription('sub_1', 'cus_1')).resolves.toBe(
      'fp_listed'
    );
  });

  it('is null when Stripe has no card to give', async () => {
    mockSubscriptionsRetrieve.mockResolvedValue({
      default_payment_method: 'pm_1',
    });
    mockCustomersRetrieve.mockResolvedValue({ deleted: true });
    mockGetCustomerPaymentMethods.mockResolvedValue([card(null)]);
    await expect(
      cardFingerprintOfSubscription('sub_1', 'cus_1')
    ).resolves.toBeNull();
  });
});

describe('claimCardForTrial', () => {
  it('remembers a card never seen, holding only its hash', async () => {
    await expect(claimCardForTrial('user-2', 'fp_abc')).resolves.toEqual({
      outcome: 'FIRST_USE',
    });
    const data = mockIdentityCreate.mock.calls[0]![0].data;
    expect(data).toEqual({
      provider: 'CARD',
      subjectHash: hashCardFingerprint('fp_abc'),
      userId: 'user-2',
    });
    expect(JSON.stringify(data)).not.toContain('fp_abc');
  });

  it('says a card another account had a trial with is reused', async () => {
    mockIdentityFindUnique.mockResolvedValue({ userId: 'user-1' });
    await expect(claimCardForTrial('user-2', 'fp_abc')).resolves.toEqual({
      outcome: 'REUSED',
      previousUserId: 'user-1',
    });
    expect(mockIdentityCreate).not.toHaveBeenCalled();
  });

  it('does not count a card this very account remembered (a replayed webhook)', async () => {
    mockIdentityFindUnique.mockResolvedValue({ userId: 'user-2' });
    await expect(claimCardForTrial('user-2', 'fp_abc')).resolves.toEqual({
      outcome: 'SAME_ACCOUNT',
    });
  });

  it('lets the checkout that wrote the row first win a race', async () => {
    mockIdentityFindUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ userId: 'user-1' });
    mockIdentityCreate.mockRejectedValue({ code: 'P2002' });
    await expect(claimCardForTrial('user-2', 'fp_abc')).resolves.toEqual({
      outcome: 'REUSED',
      previousUserId: 'user-1',
    });
  });

  it('rethrows any other database error', async () => {
    mockIdentityCreate.mockRejectedValue(new Error('db down'));
    await expect(claimCardForTrial('user-2', 'fp_abc')).rejects.toThrow(
      'db down'
    );
  });
});

describe('enforceOneTrialPerCard', () => {
  it('lets the trial of a new card stand, and touches nothing in Stripe', async () => {
    const result = await enforceOneTrialPerCard(INPUT);
    expect(result).toEqual({
      trialStands: true,
      decision: { outcome: 'FIRST_USE' },
    });
    expect(mockSubscriptionsUpdate).not.toHaveBeenCalled();
    expect(mockAlertCreate).not.toHaveBeenCalled();
  });

  it('ends the trial of a card that already had one, so the first payment is taken now, and leaves an alert', async () => {
    mockIdentityFindUnique.mockResolvedValue({ userId: 'user-1' });

    const result = await enforceOneTrialPerCard(INPUT);

    expect(result.trialStands).toBe(false);
    expect(mockSubscriptionsUpdate).toHaveBeenCalledWith('sub_1', {
      trial_end: 'now',
    });
    const alert = mockAlertCreate.mock.calls[0]![0].data;
    expect(alert).toMatchObject({
      userId: 'user-2',
      pattern: 'CARD_TRIAL_REUSE',
      severity: 'MEDIUM',
      additionalData: {
        subscriptionId: 'sub_1',
        previousUserId: 'user-1',
        trialEnded: true,
      },
    });
    expect(JSON.stringify(alert)).not.toContain('fp_abc');
  });

  it('says so in the alert when Stripe would not end the trial', async () => {
    mockIdentityFindUnique.mockResolvedValue({ userId: 'user-1' });
    mockSubscriptionsUpdate.mockRejectedValue(new Error('stripe down'));

    const result = await enforceOneTrialPerCard(INPUT);

    expect(result.trialStands).toBe(true);
    const alert = mockAlertCreate.mock.calls[0]![0].data;
    expect(alert.additionalData.trialEnded).toBe(false);
    expect(alert.description).toContain('could NOT be ended');
  });

  it('leaves one alert per account when the event is replayed', async () => {
    mockIdentityFindUnique.mockResolvedValue({ userId: 'user-1' });
    mockAlertFindFirst.mockResolvedValue({ id: 'alert-1' });
    await enforceOneTrialPerCard(INPUT);
    expect(mockAlertCreate).not.toHaveBeenCalled();
  });

  it('leaves the trial as it was, without failing, when there is no fingerprint', async () => {
    mockSubscriptionsRetrieve.mockResolvedValue({
      default_payment_method: null,
    });
    mockCustomersRetrieve.mockResolvedValue({
      deleted: false,
      invoice_settings: { default_payment_method: null },
    });
    mockGetCustomerPaymentMethods.mockResolvedValue([]);

    await expect(enforceOneTrialPerCard(INPUT)).resolves.toEqual({
      trialStands: true,
      decision: { outcome: 'UNKNOWN' },
    });
    expect(mockIdentityCreate).not.toHaveBeenCalled();
  });

  it.each([
    [
      'Stripe cannot be reached',
      () => mockSubscriptionsRetrieve.mockRejectedValue(new Error('x')),
    ],
    [
      'the database cannot be reached',
      () => mockIdentityFindUnique.mockRejectedValue(new Error('x')),
    ],
  ])('never fails the webhook when %s', async (_name, arrange) => {
    arrange();
    await expect(enforceOneTrialPerCard(INPUT)).resolves.toEqual({
      trialStands: true,
      decision: { outcome: 'UNKNOWN' },
    });
  });
});
