/**
 * @jest-environment node
 */

/**
 * GET /api/subscription -- Manage Subscription S1, defect B2 (and the
 * allowedActions / displayState / openInvoiceUrl additions).
 *
 * A user whose renewal failed must still receive the subscription block, even
 * when the tier is FREE (UNPAID, or a PAST_DUE row downgraded before the grace
 * fix), so the billing page can offer "Pay now" and "Update card".
 *
 * Manage Subscription S2 added: an explicit `select` on the Subscription read
 * (F21), the scheduled cancellation (`cancelAtPeriodEnd`, CANCEL_SCHEDULED and
 * its `resume` action), Stripe's live period end, and no cancel for dLocal (D8).
 *
 * Manage Subscription S4 added `renewsAutomatically`, the dLocal EXPIRING state
 * (three days before `expiresAt`) and `renew_now` (W6).
 *
 * @module __tests__/api/subscription-get.test
 */

const mockGetServerSession = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: (...a: unknown[]) => mockGetServerSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({
  __esModule: true,
  authOptions: {},
}));

const mockUserFindUnique = jest.fn();
const mockSubscriptionFindUnique = jest.fn();
const mockTrialGrantFindUnique = jest.fn();
const mockSampleCodeFindFirst = jest.fn();
const mockProfileFindUnique = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    subscription: {
      findUnique: (...a: unknown[]) => mockSubscriptionFindUnique(...a),
    },
    trialGrant: {
      findUnique: (...a: unknown[]) => mockTrialGrantFindUnique(...a),
    },
    sampleCode: {
      findFirst: (...a: unknown[]) => mockSampleCodeFindFirst(...a),
    },
    resellerProfile: {
      findUnique: (...a: unknown[]) => mockProfileFindUnique(...a),
    },
  },
}));

const mockResolveViewAsSubject = jest.fn();
jest.mock('@/lib/admin/user-view-as', () => ({
  __esModule: true,
  VIEW_AS_DENIED_BODY: { error: 'denied' },
  resolveViewAsSubject: (...a: unknown[]) => mockResolveViewAsSubject(...a),
}));

const mockGetSubscription = jest.fn();
const mockGetCustomerPaymentMethods = jest.fn();
const mockGetOpenInvoiceUrl = jest.fn();
jest.mock('@/lib/stripe/stripe', () => ({
  __esModule: true,
  getSubscription: (...a: unknown[]) => mockGetSubscription(...a),
  getCustomerPaymentMethods: (...a: unknown[]) =>
    mockGetCustomerPaymentMethods(...a),
  getOpenInvoiceUrl: (...a: unknown[]) => mockGetOpenInvoiceUrl(...a),
}));

import { GET } from '@/app/api/subscription/route';
import { DIRECTORY_PROFILE_SELECT } from '@/lib/reseller/directory';

const INVOICE_URL = 'https://invoice.stripe.com/i/acct_1/test_1';

const TRIAL_FIELDS = {
  trialStatus: 'CONVERTED',
  trialConvertedAt: null,
  trialCancelledAt: null,
  hasUsedFreeTrial: true,
};

function stripeRow(status: string): Record<string, unknown> {
  return {
    id: 'row_1',
    status,
    planType: 'MONTHLY',
    amountUsd: 29,
    stripeCustomerId: 'cus_1',
    stripeSubscriptionId: 'sub_1',
    stripeCurrentPeriodEnd: new Date('2026-11-21T00:00:00.000Z'),
    expiresAt: new Date('2026-11-21T00:00:00.000Z'),
    dLocalPaymentId: null,
    dLocalPaymentMethod: null,
    dLocalCountry: null,
    cancelAtPeriodEnd: false,
    pendingPlanType: null,
    pendingPlanEffectiveAt: null,
  };
}

async function get(): Promise<{
  status: number;
  body: Record<string, any>;
}> {
  const res = await GET({} as never);
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockGetServerSession.mockResolvedValue({ user: { id: 'u1' } });
  mockResolveViewAsSubject.mockResolvedValue({ kind: 'self', userId: 'u1' });
  mockGetSubscription.mockResolvedValue({
    cancel_at_period_end: false,
    trial_end: null,
  });
  mockGetCustomerPaymentMethods.mockResolvedValue([
    { card: { brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2030 } },
  ]);
  mockGetOpenInvoiceUrl.mockResolvedValue(null);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('GET /api/subscription -- failed payments (B2)', () => {
  it('returns the subscription block, the invoice URL and pay now for a PRO user in grace (PAST_DUE)', async () => {
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue(stripeRow('PAST_DUE'));
    mockGetOpenInvoiceUrl.mockResolvedValue(INVOICE_URL);

    const { status, body } = await get();

    expect(status).toBe(200);
    expect(body.tier).toBe('PRO');
    expect(body.status).toBe('PAST_DUE');
    expect(body.displayState).toBe('PAST_DUE');
    expect(body.allowedActions).toEqual(['pay_now', 'update_card']);
    expect(body.subscription.openInvoiceUrl).toBe(INVOICE_URL);
    expect(body.subscription.paymentMethod).toEqual({
      brand: 'visa',
      last4: '4242',
      expiryMonth: 12,
      expiryYear: 2030,
    });
    expect(mockGetOpenInvoiceUrl).toHaveBeenCalledWith('sub_1');
  });

  it('returns the block for a FREE user whose subscription is UNPAID, instead of subscription: null', async () => {
    mockUserFindUnique.mockResolvedValue({ tier: 'FREE', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue(stripeRow('UNPAID'));
    mockGetOpenInvoiceUrl.mockResolvedValue(INVOICE_URL);

    const { body } = await get();

    expect(body.tier).toBe('FREE');
    expect(body.status).toBe('UNPAID');
    expect(body.displayState).toBe('UNPAID');
    expect(body.allowedActions).toEqual(['pay_now', 'update_card']);
    expect(body.subscription).not.toBeNull();
    expect(body.subscription.openInvoiceUrl).toBe(INVOICE_URL);
  });

  it('returns the block for a FREE user whose row is still PAST_DUE (downgraded before the grace fix)', async () => {
    mockUserFindUnique.mockResolvedValue({ tier: 'FREE', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue(stripeRow('PAST_DUE'));
    mockGetOpenInvoiceUrl.mockResolvedValue(INVOICE_URL);

    const { body } = await get();

    expect(body.displayState).toBe('PAST_DUE');
    expect(body.subscription).not.toBeNull();
    expect(body.allowedActions).toEqual(['pay_now', 'update_card']);
  });

  it('still answers, with update card only, when Stripe cannot find the open invoice', async () => {
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue(stripeRow('PAST_DUE'));
    mockGetOpenInvoiceUrl.mockRejectedValue(new Error('stripe is down'));

    const { status, body } = await get();

    expect(status).toBe(200);
    expect(body.subscription.openInvoiceUrl).toBeNull();
    expect(body.allowedActions).toEqual(['update_card']);
  });

  it('keeps subscription: null for a FREE user whose subscription is CANCELED', async () => {
    mockUserFindUnique.mockResolvedValue({ tier: 'FREE', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue(stripeRow('CANCELED'));

    const { body } = await get();

    expect(body).toMatchObject({
      tier: 'FREE',
      status: 'none',
      displayState: 'FREE',
      allowedActions: [],
      subscription: null,
    });
    expect(mockGetOpenInvoiceUrl).not.toHaveBeenCalled();
  });

  it('does not look for an invoice while the subscription is healthy', async () => {
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue(stripeRow('ACTIVE'));

    const { body } = await get();

    expect(body.displayState).toBe('ACTIVE');
    expect(body.allowedActions).toEqual([
      'update_card',
      'upgrade_to_yearly',
      'cancel',
    ]);
    expect(body.subscription.openInvoiceUrl).toBeNull();
    expect(mockGetOpenInvoiceUrl).not.toHaveBeenCalled();
  });
});

describe('GET /api/subscription -- other providers and view-as', () => {
  it('offers only renew now (no card update, no cancel, no invoice) for a dLocal subscription (D8, W6)', async () => {
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue({
      ...stripeRow('ACTIVE'),
      stripeCustomerId: null,
      stripeSubscriptionId: null,
      dLocalPaymentId: 'dl_1',
      expiresAt: new Date(Date.now() + 20 * 86_400_000),
    });

    const { body } = await get();

    expect(body.subscription.provider).toBe('DLOCAL');
    expect(body.allowedActions).toEqual(['renew_now']);
    expect(mockGetSubscription).not.toHaveBeenCalled();
    expect(mockGetOpenInvoiceUrl).not.toHaveBeenCalled();
  });

  it('hides every action and the invoice URL in admin view-as, and never asks Stripe for the invoice', async () => {
    mockResolveViewAsSubject.mockResolvedValue({
      kind: 'view-as',
      userId: 'u2',
      target: {},
    });
    mockUserFindUnique.mockResolvedValue({ tier: 'FREE', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue(stripeRow('UNPAID'));
    mockGetOpenInvoiceUrl.mockResolvedValue(INVOICE_URL);

    const { body } = await get();

    // The viewed user's state is still shown...
    expect(body.displayState).toBe('UNPAID');
    expect(body.subscription).not.toBeNull();
    // ...but nothing can be started from the admin's session.
    expect(body.allowedActions).toEqual([]);
    expect(body.subscription.openInvoiceUrl).toBeNull();
    expect(mockGetOpenInvoiceUrl).not.toHaveBeenCalled();
  });

  it('answers 401 without a session', async () => {
    mockGetServerSession.mockResolvedValue(null);

    const { status } = await get();

    expect(status).toBe(401);
  });
});

describe('GET /api/subscription -- scheduled cancellation (S2, W3/W4)', () => {
  const PERIOD_END = '2027-01-01T00:00:00.000Z';
  const FUTURE = new Date(Date.now() + 5 * 86_400_000);
  const FUTURE_SECONDS = Math.floor(FUTURE.getTime() / 1000);

  function scheduledRow(
    overrides: Record<string, unknown> = {}
  ): Record<string, unknown> {
    return {
      ...stripeRow('ACTIVE'),
      stripeCurrentPeriodEnd: FUTURE,
      cancelAtPeriodEnd: true,
      ...overrides,
    };
  }

  it('reads the Subscription with an explicit select, never a full row (F21)', async () => {
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue(stripeRow('ACTIVE'));

    await get();

    expect(mockSubscriptionFindUnique).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      select: {
        id: true,
        status: true,
        planType: true,
        amountUsd: true,
        expiresAt: true,
        stripeCustomerId: true,
        stripeSubscriptionId: true,
        stripeCurrentPeriodEnd: true,
        dLocalPaymentId: true,
        billingProvider: true,
        dLocalPaymentMethod: true,
        dLocalCountry: true,
        cancelAtPeriodEnd: true,
        pendingPlanType: true,
        pendingPlanEffectiveAt: true,
      },
    });
  });

  describe('eligibleForCardTrial: what the pricing page may promise', () => {
    const fresh = {
      tier: 'FREE',
      trialStatus: 'NONE',
      trialConvertedAt: null,
      trialCancelledAt: null,
      trialEndDate: null,
      hasUsedFreeTrial: false,
      hasUsedStripeTrial: false,
    };

    it('is true for an account that never used a trial and never subscribed', async () => {
      mockUserFindUnique.mockResolvedValue(fresh);
      mockSubscriptionFindUnique.mockResolvedValue(null);
      const { body } = await get();
      expect(body.trial.eligibleForCardTrial).toBe(true);
    });

    it.each([
      ['used the free trial', { hasUsedFreeTrial: true }],
      ['used the card trial', { hasUsedStripeTrial: true }],
    ])('is false for an account that %s', async (_name, used) => {
      mockUserFindUnique.mockResolvedValue({ ...fresh, ...used });
      mockSubscriptionFindUnique.mockResolvedValue(null);
      const { body } = await get();
      expect(body.trial.eligibleForCardTrial).toBe(false);
    });

    it('is false once a Subscription row exists, whatever its state (checkout gives no second trial)', async () => {
      mockUserFindUnique.mockResolvedValue(fresh);
      mockSubscriptionFindUnique.mockResolvedValue(stripeRow('CANCELED'));
      const { body } = await get();
      expect(body.trial.eligibleForCardTrial).toBe(false);
    });

    it('is false for an active subscriber, on the answer that carries the subscription block', async () => {
      mockUserFindUnique.mockResolvedValue({ ...fresh, tier: 'PRO' });
      mockSubscriptionFindUnique.mockResolvedValue(stripeRow('ACTIVE'));
      mockGetSubscription.mockResolvedValue(null);
      const { body } = await get();
      expect(body.subscription).not.toBeNull();
      expect(body.trial.eligibleForCardTrial).toBe(false);
    });

    it('reads hasUsedStripeTrial in the explicit user select', async () => {
      mockUserFindUnique.mockResolvedValue(fresh);
      mockSubscriptionFindUnique.mockResolvedValue(null);
      await get();
      expect(mockUserFindUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          select: expect.objectContaining({ hasUsedStripeTrial: true }),
        })
      );
    });
  });

  describe('a no-card trial: PRO with no Subscription row (WP-B1b)', () => {
    const ENDS_AT = new Date('2026-12-18T10:00:00.000Z');

    it('returns the end of the trial, and no subscription block', async () => {
      mockUserFindUnique.mockResolvedValue({
        tier: 'PRO',
        trialStatus: 'ACTIVE',
        trialConvertedAt: null,
        trialCancelledAt: null,
        hasUsedFreeTrial: true,
        trialEndDate: ENDS_AT,
      });
      mockSubscriptionFindUnique.mockResolvedValue(null);

      const { status, body } = await get();

      expect(status).toBe(200);
      expect(body.tier).toBe('PRO');
      expect(body.subscription).toBeNull();
      expect(body.trial).toMatchObject({
        status: 'ACTIVE',
        endsAt: ENDS_AT.toISOString(),
      });
    });

    it('endsAt is null when there is no trial end date', async () => {
      mockUserFindUnique.mockResolvedValue({ tier: 'FREE', ...TRIAL_FIELDS });
      mockSubscriptionFindUnique.mockResolvedValue(null);

      const { body } = await get();

      expect(body.trial.endsAt).toBeNull();
    });

    it('reads trialEndDate in the explicit user select', async () => {
      mockUserFindUnique.mockResolvedValue({ tier: 'FREE', ...TRIAL_FIELDS });
      mockSubscriptionFindUnique.mockResolvedValue(null);

      await get();

      expect(mockUserFindUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          select: expect.objectContaining({ trialEndDate: true }),
        })
      );
    });
  });

  it('shows CANCEL_SCHEDULED with resume and update card, no second cancel', async () => {
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue(scheduledRow());
    mockGetSubscription.mockResolvedValue({
      cancel_at_period_end: true,
      current_period_end: FUTURE_SECONDS,
      trial_end: null,
    });

    const { body } = await get();

    expect(body.tier).toBe('PRO');
    expect(body.displayState).toBe('CANCEL_SCHEDULED');
    expect(body.allowedActions).toEqual(['resume', 'update_card']);
    expect(body.subscription.cancelAtPeriodEnd).toBe(true);
  });

  it("takes Stripe's answer over the stored flag: a cancellation scheduled outside this app shows", async () => {
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue(
      scheduledRow({ cancelAtPeriodEnd: false })
    );
    mockGetSubscription.mockResolvedValue({
      cancel_at_period_end: true,
      current_period_end: FUTURE_SECONDS,
      trial_end: null,
    });

    const { body } = await get();

    expect(body.displayState).toBe('CANCEL_SCHEDULED');
  });

  it("takes Stripe's answer over the stored flag: a resume done outside this app shows", async () => {
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue(scheduledRow());
    mockGetSubscription.mockResolvedValue({
      cancel_at_period_end: false,
      current_period_end: FUTURE_SECONDS,
      trial_end: null,
    });

    const { body } = await get();

    expect(body.displayState).toBe('ACTIVE');
    expect(body.allowedActions).toEqual([
      'update_card',
      'upgrade_to_yearly',
      'cancel',
    ]);
  });

  it('falls back to the stored flag and period end when Stripe cannot be reached', async () => {
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue(scheduledRow());
    mockGetSubscription.mockRejectedValue(new Error('stripe is down'));

    const { status, body } = await get();

    expect(status).toBe(200);
    expect(body.displayState).toBe('CANCEL_SCHEDULED');
    expect(body.subscription.cancelAtPeriodEnd).toBe(true);
    expect(body.subscription.currentPeriodEnd).toBe(FUTURE.toISOString());
  });

  it("promises Stripe's own period end, not the stored estimate (a trial's stored end is only a guess until the first webhook)", async () => {
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue(
      scheduledRow({ status: 'TRIALING', stripeCurrentPeriodEnd: FUTURE })
    );
    mockGetSubscription.mockResolvedValue({
      cancel_at_period_end: true,
      current_period_end: Math.floor(new Date(PERIOD_END).getTime() / 1000),
      trial_end: Math.floor(new Date(PERIOD_END).getTime() / 1000),
    });

    const { body } = await get();

    expect(body.subscription.currentPeriodEnd).toBe(PERIOD_END);
  });

  it('withdraws resume once the period end has passed', async () => {
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue(scheduledRow());
    mockGetSubscription.mockResolvedValue({
      cancel_at_period_end: true,
      current_period_end: Math.floor(Date.now() / 1000) - 60,
      trial_end: null,
    });

    const { body } = await get();

    expect(body.displayState).toBe('CANCEL_SCHEDULED');
    expect(body.allowedActions).toEqual(['update_card']);
  });

  it('keeps the payment problem first when a cancellation is also scheduled', async () => {
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue(
      scheduledRow({ status: 'PAST_DUE' })
    );
    mockGetSubscription.mockResolvedValue({
      cancel_at_period_end: true,
      current_period_end: FUTURE_SECONDS,
      trial_end: null,
    });
    mockGetOpenInvoiceUrl.mockResolvedValue(INVOICE_URL);

    const { body } = await get();

    expect(body.displayState).toBe('PAST_DUE');
    expect(body.allowedActions).toEqual(['pay_now', 'update_card']);
  });

  it('shows no actions in admin view-as, even for a scheduled cancellation', async () => {
    mockResolveViewAsSubject.mockResolvedValue({
      kind: 'view-as',
      userId: 'u2',
      target: {},
    });
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue(scheduledRow());
    mockGetSubscription.mockResolvedValue({
      cancel_at_period_end: true,
      current_period_end: FUTURE_SECONDS,
      trial_end: null,
    });

    const { body } = await get();

    expect(body.displayState).toBe('CANCEL_SCHEDULED');
    expect(body.allowedActions).toEqual([]);
  });
});

describe('GET /api/subscription -- billing period (S3, W5a/W5b)', () => {
  const NEXT = new Date('2027-10-31T00:00:00.000Z');
  const NEXT_SECONDS = NEXT.getTime() / 1000;

  const yearlyRow = (over: Record<string, unknown> = {}) => ({
    ...stripeRow('ACTIVE'),
    planType: 'YEARLY',
    amountUsd: 290,
    stripeCurrentPeriodEnd: NEXT,
    ...over,
  });
  const pendingRow = (over: Record<string, unknown> = {}) =>
    yearlyRow({
      pendingPlanType: 'MONTHLY',
      pendingPlanEffectiveAt: NEXT,
      ...over,
    });
  const live = (
    interval: 'month' | 'year',
    over: Record<string, unknown> = {}
  ) => ({
    status: 'active',
    cancel_at_period_end: false,
    current_period_end: NEXT_SECONDS,
    trial_end: null,
    schedule: null,
    items: { data: [{ id: 'si_1', price: { recurring: { interval } } }] },
    ...over,
  });

  beforeEach(() => {
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
  });

  it('a yearly plan offers the switch to monthly at renewal', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(yearlyRow());
    mockGetSubscription.mockResolvedValue(live('year'));

    const { body } = await get();

    expect(body.displayState).toBe('ACTIVE');
    expect(body.allowedActions).toEqual([
      'update_card',
      'switch_to_monthly',
      'cancel',
    ]);
    expect(body.subscription.planType).toBe('YEARLY');
    expect(body.subscription.pendingPlanChange).toBeNull();
  });

  it('a pending switch to monthly: DOWNGRADE_PENDING, keep yearly, the date, no second switch', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(pendingRow());
    mockGetSubscription.mockResolvedValue(
      live('year', { schedule: 'sub_sched_1' })
    );

    const { body } = await get();

    expect(body.displayState).toBe('DOWNGRADE_PENDING');
    expect(body.allowedActions).toEqual([
      'keep_yearly',
      'update_card',
      'cancel',
    ]);
    expect(body.subscription.pendingPlanChange).toEqual({
      planType: 'MONTHLY',
      effectiveAt: NEXT.toISOString(),
    });
    // The user still pays and uses the yearly plan until then.
    expect(body.subscription.planType).toBe('YEARLY');
    expect(body.tier).toBe('PRO');
  });

  it('uses the end of the paid period when the stored switch has no date', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(
      pendingRow({ pendingPlanEffectiveAt: null })
    );
    mockGetSubscription.mockResolvedValue(
      live('year', { schedule: 'sub_sched_1' })
    );

    const { body } = await get();

    expect(body.subscription.pendingPlanChange.effectiveAt).toBe(
      NEXT.toISOString()
    );
  });

  it('Stripe wins: a schedule released in its dashboard is not shown as pending', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(pendingRow());
    mockGetSubscription.mockResolvedValue(live('year', { schedule: null }));

    const { body } = await get();

    expect(body.displayState).toBe('ACTIVE');
    expect(body.subscription.pendingPlanChange).toBeNull();
    expect(body.allowedActions).toContain('switch_to_monthly');
  });

  it('Stripe wins: once the subscription bills monthly (phase 2, webhook late) the switch is done, not pending, and the plan is MONTHLY', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(pendingRow());
    mockGetSubscription.mockResolvedValue(
      live('month', { schedule: 'sub_sched_1' })
    );

    const { body } = await get();

    expect(body.displayState).toBe('ACTIVE');
    expect(body.subscription.pendingPlanChange).toBeNull();
    expect(body.subscription.planType).toBe('MONTHLY');
    expect(body.allowedActions).toEqual([
      'update_card',
      'upgrade_to_yearly',
      'cancel',
    ]);
  });

  it('Stripe wins on the plan: a row still saying MONTHLY on a subscription Stripe bills yearly shows YEARLY', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(stripeRow('ACTIVE'));
    mockGetSubscription.mockResolvedValue(live('year'));

    const { body } = await get();

    expect(body.subscription.planType).toBe('YEARLY');
    expect(body.allowedActions).toContain('switch_to_monthly');
    expect(body.allowedActions).not.toContain('upgrade_to_yearly');
  });

  it('without Stripe it falls back to the stored switch while its date is in the future', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(
      pendingRow({ pendingPlanEffectiveAt: new Date(Date.now() + 86_400_000) })
    );
    mockGetSubscription.mockRejectedValue(new Error('Stripe is down'));

    const { body } = await get();

    expect(body.displayState).toBe('DOWNGRADE_PENDING');
    expect(body.subscription.pendingPlanChange).not.toBeNull();
  });

  it('without Stripe a stored switch whose date has passed is not shown', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(
      pendingRow({ pendingPlanEffectiveAt: new Date(Date.now() - 86_400_000) })
    );
    mockGetSubscription.mockRejectedValue(new Error('Stripe is down'));

    const { body } = await get();

    expect(body.subscription.pendingPlanChange).toBeNull();
  });

  it('a row that says ACTIVE during a trial is read as TRIALING from Stripe: the upgrade is offered, the switch to monthly is not', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(stripeRow('ACTIVE'));
    mockGetSubscription.mockResolvedValue(
      live('month', { status: 'trialing', trial_end: NEXT_SECONDS })
    );

    const { body } = await get();

    expect(body.displayState).toBe('TRIALING');
    expect(body.allowedActions).toEqual([
      'update_card',
      'upgrade_to_yearly',
      'cancel',
    ]);
  });

  it('a failed payment comes first: no billing-period action', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(stripeRow('PAST_DUE'));
    mockGetSubscription.mockResolvedValue(live('month'));
    mockGetOpenInvoiceUrl.mockResolvedValue(INVOICE_URL);

    const { body } = await get();

    expect(body.allowedActions).toEqual(['pay_now', 'update_card']);
  });

  it('a scheduled cancellation comes first: no billing-period action', async () => {
    mockSubscriptionFindUnique.mockResolvedValue({
      ...stripeRow('ACTIVE'),
      cancelAtPeriodEnd: true,
    });
    mockGetSubscription.mockResolvedValue(
      live('month', { cancel_at_period_end: true })
    );

    const { body } = await get();

    expect(body.displayState).toBe('CANCEL_SCHEDULED');
    expect(body.allowedActions).toEqual(['resume', 'update_card']);
  });

  it('admin view-as shows the state but offers nothing', async () => {
    mockResolveViewAsSubject.mockResolvedValue({
      kind: 'view-as',
      userId: 'u2',
    });
    mockSubscriptionFindUnique.mockResolvedValue(pendingRow());
    mockGetSubscription.mockResolvedValue(
      live('year', { schedule: 'sub_sched_1' })
    );

    const { body } = await get();

    expect(body.displayState).toBe('DOWNGRADE_PENDING');
    expect(body.allowedActions).toEqual([]);
  });

  it('a dLocal row ignores a stale pending column and offers no billing-period action', async () => {
    mockSubscriptionFindUnique.mockResolvedValue({
      ...pendingRow(),
      dLocalPaymentId: 'dl_1',
      stripeSubscriptionId: null,
      expiresAt: NEXT,
    });

    const { body } = await get();

    expect(body.displayState).toBe('ACTIVE');
    expect(body.allowedActions).toEqual(['renew_now']);
  });
});

describe('GET /api/subscription -- reseller plans (Reseller M2, H-13)', () => {
  const DAY = 86_400_000;

  function resellerRow(
    billingProvider: 'RESELLER_CODE' | 'RESELLER_COMP',
    amountUsd: number
  ): Record<string, unknown> {
    return {
      ...stripeRow('ACTIVE'),
      stripeCustomerId: null,
      stripeSubscriptionId: null,
      stripeCurrentPeriodEnd: null,
      billingProvider,
      amountUsd,
      expiresAt: new Date(Date.now() + 20 * DAY),
    };
  }

  beforeEach(() => {
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
  });

  it.each(['RESELLER_CODE', 'RESELLER_COMP'] as const)(
    '%s returns amountUsd null even if a stored amount were ever non-zero',
    async (billingProvider) => {
      mockSubscriptionFindUnique.mockResolvedValue(
        resellerRow(billingProvider, 20)
      );

      const { body } = await get();

      expect(body.subscription.provider).toBe(billingProvider);
      expect(body.subscription.amountUsd).toBeNull();
      expect(body.subscription.renewsAutomatically).toBe(false);
      expect(JSON.stringify(body)).not.toContain('20,');
    }
  );

  it('RESELLER_CODE offers renew now and nothing else; Stripe is never asked', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(
      resellerRow('RESELLER_CODE', 0)
    );

    const { body } = await get();

    expect(body.allowedActions).toEqual(['renew_now']);
    expect(mockGetSubscription).not.toHaveBeenCalled();
    expect(mockGetOpenInvoiceUrl).not.toHaveBeenCalled();
  });

  it('RESELLER_COMP offers no action, even close to its end (no renewal banner)', async () => {
    mockSubscriptionFindUnique.mockResolvedValue({
      ...resellerRow('RESELLER_COMP', 0),
      expiresAt: new Date(Date.now() + DAY),
    });

    const { body } = await get();

    expect(body.allowedActions).toEqual([]);
    expect(body.displayState).toBe('ACTIVE');
  });

  it('a card row still returns its own price', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(stripeRow('ACTIVE'));

    const { body } = await get();

    expect(body.subscription.amountUsd).toBe(29);
  });
});

describe('GET /api/subscription -- dLocal renewal (S4, W6, B10)', () => {
  const DAY = 86_400_000;

  function dLocalRow(expiresAt: Date | null): Record<string, unknown> {
    return {
      ...stripeRow('ACTIVE'),
      stripeCustomerId: null,
      stripeSubscriptionId: null,
      stripeCurrentPeriodEnd: null,
      dLocalPaymentId: 'dl_1',
      dLocalPaymentMethod: 'UPI',
      dLocalCountry: 'IN',
      expiresAt,
    };
  }

  beforeEach(() => {
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
  });

  it('says a dLocal plan does not renew automatically', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(
      dLocalRow(new Date(Date.now() + 20 * DAY))
    );

    const { body } = await get();

    expect(body.subscription.renewsAutomatically).toBe(false);
    expect(body.subscription.provider).toBe('DLOCAL');
  });

  it('is ACTIVE with 20 days left, and offers renew now already', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(
      dLocalRow(new Date(Date.now() + 20 * DAY))
    );

    const { body } = await get();

    expect(body.displayState).toBe('ACTIVE');
    expect(body.allowedActions).toEqual(['renew_now']);
  });

  it('is EXPIRING within three days of expiresAt', async () => {
    const expiresAt = new Date(Date.now() + 2 * DAY);
    mockSubscriptionFindUnique.mockResolvedValue(dLocalRow(expiresAt));

    const { body } = await get();

    expect(body.displayState).toBe('EXPIRING');
    expect(body.allowedActions).toEqual(['renew_now']);
    expect(body.subscription.expiresAt).toBe(expiresAt.toISOString());
    expect(body.subscription.renewsAutomatically).toBe(false);
  });

  it('is still ACTIVE 4 days before expiresAt', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(
      dLocalRow(new Date(Date.now() + 4 * DAY))
    );

    const { body } = await get();

    expect(body.displayState).toBe('ACTIVE');
  });

  it('a plan past its date that the cron has not downgraded yet is EXPIRING and renewable', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(
      dLocalRow(new Date(Date.now() - 3 * 3_600_000))
    );

    const { body } = await get();

    expect(body.displayState).toBe('EXPIRING');
    expect(body.allowedActions).toEqual(['renew_now']);
  });

  it('is never EXPIRING when the row has no date', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(dLocalRow(null));

    const { body } = await get();

    expect(body.displayState).toBe('ACTIVE');
  });

  it('hides renew now in admin view-as', async () => {
    mockResolveViewAsSubject.mockResolvedValue({
      kind: 'view-as',
      userId: 'u2',
      target: {},
    });
    mockSubscriptionFindUnique.mockResolvedValue(
      dLocalRow(new Date(Date.now() + 1 * DAY))
    );

    const { body } = await get();

    expect(body.displayState).toBe('EXPIRING');
    expect(body.allowedActions).toEqual([]);
  });

  it('a Stripe subscription renews automatically, until its cancellation is scheduled', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(stripeRow('ACTIVE'));
    expect((await get()).body.subscription.renewsAutomatically).toBe(true);

    mockGetSubscription.mockResolvedValue({
      cancel_at_period_end: true,
      trial_end: null,
    });
    expect((await get()).body.subscription.renewsAutomatically).toBe(false);
  });

  it('a Stripe subscription whose stored date is near is NOT EXPIRING (dLocal only)', async () => {
    mockSubscriptionFindUnique.mockResolvedValue({
      ...stripeRow('ACTIVE'),
      expiresAt: new Date(Date.now() + 1 * DAY),
    });

    const { body } = await get();

    expect(body.displayState).toBe('ACTIVE');
    expect(body.allowedActions).not.toContain('renew_now');
  });
});

describe('GET /api/subscription -- a monthly plan that is no longer on sale', () => {
  const original = process.env['PRICING_V2_ENABLED'];

  afterEach(() => {
    if (original === undefined) delete process.env['PRICING_V2_ENABLED'];
    else process.env['PRICING_V2_ENABLED'] = original;
  });

  async function monthlyNotOnSale(
    flag: string | undefined,
    planType: string
  ): Promise<unknown> {
    if (flag === undefined) delete process.env['PRICING_V2_ENABLED'];
    else process.env['PRICING_V2_ENABLED'] = flag;
    mockUserFindUnique.mockResolvedValue({ tier: 'PRO', ...TRIAL_FIELDS });
    mockSubscriptionFindUnique.mockResolvedValue({
      ...stripeRow('ACTIVE'),
      planType,
    });
    return (await get()).body.subscription.monthlyNotOnSale;
  }

  it('says so for a monthly subscriber while monthly is not sold to the public', async () => {
    expect(await monthlyNotOnSale('true', 'MONTHLY')).toBe(true);
  });

  it('does not say so while the public can still buy monthly', async () => {
    expect(await monthlyNotOnSale(undefined, 'MONTHLY')).toBe(false);
  });

  it('does not say so for a yearly subscriber', async () => {
    expect(await monthlyNotOnSale('true', 'YEARLY')).toBe(false);
  });
});

describe('GET /api/subscription -- trial path and reseller contact (free samples M2)', () => {
  const DAY = 86_400_000;
  const SAMPLE_TRIAL = {
    tier: 'PRO',
    trialStatus: 'ACTIVE',
    trialConvertedAt: null,
    trialCancelledAt: null,
    hasUsedFreeTrial: true,
    trialEndDate: new Date('2026-12-29T12:00:00.000Z'),
  };
  const LISTING = {
    isPublished: true,
    displayName: 'Ton Trading',
    publicContactChannel: 'LINE',
    publicContactHandle: '@tontrading',
  };
  const running = {
    status: 'ACTIVE',
    startDate: new Date(Date.now() - 30 * DAY),
    endDate: new Date(Date.now() + 30 * DAY),
  };
  /** A verified, published partner, as `DIRECTORY_PROFILE_SELECT` reads one. */
  const profile = (over: Record<string, unknown> = {}) => ({
    partnerHandle: 'TON',
    country: 'TH',
    status: 'ACTIVE',
    primaryPlatform: 'TIKTOK',
    primaryChannelUrl: 'https://example.test/ton',
    contracts: [running],
    publicListing: LISTING,
    ...over,
  });

  beforeEach(() => {
    mockUserFindUnique.mockResolvedValue(SAMPLE_TRIAL);
    mockSubscriptionFindUnique.mockResolvedValue(null);
    mockTrialGrantFindUnique.mockResolvedValue({ path: 'sample_code' });
    mockSampleCodeFindFirst.mockResolvedValue({ holderResellerId: 'r1' });
    mockProfileFindUnique.mockResolvedValue(profile());
  });

  it('says the trial came from a sample and shows the published contact only', async () => {
    const { body } = await get();

    expect(body.trial.path).toBe('sample_code');
    expect(body.trial.resellerContact).toEqual({
      displayName: 'Ton Trading',
      channel: 'LINE',
      handle: '@tontrading',
    });
    expect(mockSampleCodeFindFirst).toHaveBeenCalledWith({
      where: { redeemedByUserId: 'u1' },
      select: { holderResellerId: true },
    });
    // The public directory's own allowlist: no legal name, e-mail or id.
    expect(mockProfileFindUnique).toHaveBeenCalledWith({
      where: { id: 'r1' },
      select: DIRECTORY_PROFILE_SELECT,
    });
  });

  // P-M2-1 F1: whoever the directory would not show with a contact.
  it.each([
    ['a suspended reseller', { status: 'SUSPENDED' }],
    ['a terminated reseller', { status: 'TERMINATED' }],
    ['a reseller still onboarding', { status: 'PENDING_ONBOARDING' }],
    [
      'an expired contract',
      {
        contracts: [{ ...running, endDate: new Date(Date.now() - DAY) }],
      },
    ],
    [
      'a contract that has not started',
      {
        contracts: [{ ...running, startDate: new Date(Date.now() + DAY) }],
      },
    ],
    ['no contract', { contracts: [] }],
    [
      'an unpublished listing',
      { publicListing: { ...LISTING, isPublished: false } },
    ],
    [
      'a nameless listing',
      { publicListing: { ...LISTING, displayName: null } },
    ],
    ['no listing', { publicListing: null }],
  ])('shows no contact for %s', async (_name, over) => {
    mockProfileFindUnique.mockResolvedValue(profile(over));
    const { body } = await get();
    expect(body.trial.path).toBe('sample_code');
    expect(body.trial).not.toHaveProperty('resellerContact');
  });

  it('keeps the name but drops a chat channel the directory does not allow', async () => {
    mockProfileFindUnique.mockResolvedValue(
      profile({
        publicListing: { ...LISTING, publicContactChannel: 'DISCORD' },
      })
    );
    const { body } = await get();
    expect(body.trial.resellerContact).toEqual({
      displayName: 'Ton Trading',
      channel: null,
      handle: null,
    });
  });

  it('shows no contact for a code the admin handed out', async () => {
    mockSampleCodeFindFirst.mockResolvedValue({ holderResellerId: null });
    const { body } = await get();
    expect(body.trial).not.toHaveProperty('resellerContact');
    expect(mockProfileFindUnique).not.toHaveBeenCalled();
  });

  it.each([['no_card'], ['card']])(
    'never reads a sample or a listing for a %s trial',
    async (path) => {
      mockTrialGrantFindUnique.mockResolvedValue({ path });
      const { body } = await get();
      expect(body.trial.path).toBe(path);
      expect(mockSampleCodeFindFirst).not.toHaveBeenCalled();
      expect(body.trial).not.toHaveProperty('resellerContact');
    }
  );

  it('answers path null for an account that never had a trial', async () => {
    mockTrialGrantFindUnique.mockResolvedValue(null);
    const { body } = await get();
    expect(body.trial.path).toBeNull();
  });

  it('keeps the billing answer when the contact cannot be read', async () => {
    mockSampleCodeFindFirst.mockRejectedValue(new Error('down'));
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.trial).not.toHaveProperty('resellerContact');
  });
});

// A stored subscription id the Stripe account does not have (for example a
// test-mode id left in the row after the move to live keys).
describe('GET /api/subscription -- the stored subscription is not in Stripe', () => {
  const stripeError = (code: string): Error =>
    Object.assign(new Error("No such subscription: 'sub_1'"), { code });

  beforeEach(() => {
    mockUserFindUnique.mockResolvedValue({ ...TRIAL_FIELDS, tier: 'PRO' });
    mockSubscriptionFindUnique.mockResolvedValue(stripeRow('ACTIVE'));
  });

  it('offers no Stripe action and promises no renewal', async () => {
    mockGetSubscription.mockRejectedValue(stripeError('resource_missing'));
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.allowedActions).toEqual([]);
    expect(body.subscription.renewsAutomatically).toBe(false);
    expect(body.subscription.currentPeriodEnd).toBeNull();
  });

  it('looks up no invoice to pay for it', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(stripeRow('PAST_DUE'));
    mockGetSubscription.mockRejectedValue(stripeError('resource_missing'));
    const { body } = await get();
    expect(mockGetOpenInvoiceUrl).not.toHaveBeenCalled();
    expect(body.allowedActions).toEqual([]);
  });

  it('keeps the stored answer on any other Stripe failure', async () => {
    mockGetSubscription.mockRejectedValue(stripeError('api_connection_error'));
    const { body } = await get();
    expect(body.allowedActions).toContain('cancel');
    expect(body.subscription.renewsAutomatically).toBe(true);
    expect(body.subscription.currentPeriodEnd).not.toBeNull();
  });

  it('keeps the plan when only the customer lookup is missing', async () => {
    mockGetCustomerPaymentMethods.mockRejectedValue(
      stripeError('resource_missing')
    );
    const { body } = await get();
    expect(body.allowedActions).toContain('cancel');
  });
});
