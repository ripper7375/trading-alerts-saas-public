/**
 * @jest-environment node
 */

/**
 * Self-serve redemption of a reseller pass code (Reseller M2): the order of the
 * checks, every refusal, the stacked expiry and the 365-day cap, the atomic
 * claim, what is written, and what is never written (price, code).
 *
 * The transaction is a mock: the real serialisation (`FOR UPDATE`) and the
 * database triggers are covered by `redeem.pg.spec.ts` on a scratch Postgres.
 *
 * @module __tests__/lib/reseller/redeem.test
 */

const mockGetSettings = jest.fn();
const mockReserve = jest.fn();
const mockRelease = jest.fn();
const mockRecordFailure = jest.fn();
const mockOpenCase = jest.fn();
const mockResolveCases = jest.fn();
const mockHeldCase = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    user: { findUnique: jest.fn(), update: jest.fn() },
    resellerCode: {
      findUnique: jest.fn(),
      updateMany: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
    },
    subscription: { findUnique: jest.fn(), upsert: jest.fn() },
    trialGrant: { findUnique: jest.fn() },
    notification: { create: jest.fn() },
    resellerAuditLog: { create: jest.fn() },
    outboxEvent: { create: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  },
}));
jest.mock('@/lib/reseller/problem-cases', () => ({
  openCase: (...a: unknown[]) => mockOpenCase(...a),
  resolveCasesOnRedemption: (...a: unknown[]) => mockResolveCases(...a),
  openCaseForHeldCode: (...a: unknown[]) => mockHeldCase(...a),
}));
jest.mock('@/lib/reseller/config', () => ({
  getResellerSettings: (...a: unknown[]) => mockGetSettings(...a),
}));
jest.mock('@/lib/reseller/redeem-throttle', () => {
  class RedeemThrottleUnavailableError extends Error {}
  return {
    RedeemThrottleUnavailableError,
    reserveRedeemAttempt: (...a: unknown[]) => mockReserve(...a),
    releaseRedeemAttempt: (...a: unknown[]) => mockRelease(...a),
    recordRedeemFailure: (...a: unknown[]) => mockRecordFailure(...a),
  };
});

import { prisma } from '@/lib/db/prisma';
import { RedeemThrottleUnavailableError } from '@/lib/reseller/redeem-throttle';
import {
  MAX_STACK_DAYS,
  REDEEM_TRANSACTION_TIMEOUT_MS,
  redeemResellerCode,
} from '@/lib/reseller/redeem';

const mockDb = prisma as any;

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-16T12:00:00.000Z');
const CODE = 'DAVIN-TON-ABCDEFGHJK';
const RESERVATION = { keys: ['k1', 'k2'] };

function codeRow(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'code-1',
    code: CODE,
    status: 'ACTIVE',
    durationDays: 30,
    resellerId: 'res-1',
    reseller: { userId: 'creator-1' },
    ...over,
  };
}

const user = (over: Record<string, unknown> = {}) => ({
  id: 'u1',
  isActive: true,
  deletedAt: null,
  trialStatus: 'NOT_STARTED',
  ...over,
});

function redeem(over: Record<string, unknown> = {}) {
  return redeemResellerCode({
    userId: 'u1',
    rawCode: CODE,
    ip: '203.0.113.9',
    country: 'TH',
    now: NOW,
    ...over,
  });
}

beforeEach(() => {
  jest.resetAllMocks();
  mockGetSettings.mockResolvedValue({ effectiveEnabled: true });
  mockReserve.mockResolvedValue({ blocked: false, reservation: RESERVATION });
  mockRelease.mockResolvedValue(undefined);
  mockRecordFailure.mockResolvedValue(undefined);
  mockDb.user.findUnique.mockResolvedValue(user());
  mockDb.resellerCode.findUnique.mockImplementation(
    async (args: { where: { code?: string; id?: string } }) =>
      args.where.code !== undefined
        ? { id: 'code-1', status: 'ACTIVE' }
        : codeRow()
  );
  mockDb.subscription.findUnique.mockResolvedValue(null);
  mockDb.trialGrant.findUnique.mockResolvedValue(null);
  mockDb.resellerCode.updateMany.mockResolvedValue({ count: 1 });
  mockDb.resellerCode.update.mockResolvedValue({});
  mockDb.subscription.upsert.mockResolvedValue({ id: 'sub-1' });
  mockDb.user.update.mockResolvedValue({});
  mockDb.notification.create.mockResolvedValue({});
  mockDb.resellerAuditLog.create.mockResolvedValue({});
  mockDb.outboxEvent.create.mockResolvedValue({});
  mockDb.$queryRaw.mockResolvedValue([{ id: 'u1' }]);
  mockDb.$transaction.mockImplementation(
    async (cb: (tx: typeof mockDb) => unknown) => cb(mockDb)
  );
});

describe('the master switch (A-07, B-12)', () => {
  it('refuses with 503 when the program is off, before touching the account or counting', async () => {
    mockGetSettings.mockResolvedValue({ effectiveEnabled: false });
    expect(await redeem()).toMatchObject({
      ok: false,
      code: 'RESELLER_PROGRAM_DISABLED',
      status: 503,
    });
    expect(mockDb.user.findUnique).not.toHaveBeenCalled();
    expect(mockReserve).not.toHaveBeenCalled();
  });

  it('fails closed when the settings cannot be read', async () => {
    mockGetSettings.mockRejectedValue(new Error('mockDb down'));
    expect(await redeem()).toMatchObject({
      code: 'RESELLER_PROGRAM_DISABLED',
      status: 503,
    });
  });
});

describe('the account (C-04)', () => {
  it.each([
    ['missing', null],
    ['deactivated', user({ isActive: false })],
    ['soft-deleted', user({ deletedAt: new Date('2026-12-01T00:00:00Z') })],
  ])('refuses a %s user with 403 and counts nothing', async (_l, row) => {
    mockDb.user.findUnique.mockResolvedValue(row);
    expect(await redeem()).toMatchObject({
      code: 'ACCOUNT_INACTIVE',
      status: 403,
    });
    expect(mockReserve).not.toHaveBeenCalled();
    expect(mockDb.$transaction).not.toHaveBeenCalled();
  });
});

describe('the throttle (C-02)', () => {
  it('reserves the attempt BEFORE the code is looked up', async () => {
    const order: string[] = [];
    mockReserve.mockImplementation(async () => {
      order.push('reserve');
      return { blocked: false, reservation: RESERVATION };
    });
    mockDb.resellerCode.findUnique.mockImplementation(async () => {
      order.push('lookup');
      return null;
    });
    await redeem();
    expect(order).toEqual(['reserve', 'lookup']);
  });

  it('answers 429 with Retry-After seconds and never looks the code up', async () => {
    mockReserve.mockResolvedValue({
      blocked: true,
      retryAfterSeconds: 600,
      reservation: RESERVATION,
    });
    expect(await redeem()).toMatchObject({
      ok: false,
      code: 'RATE_LIMITED',
      status: 429,
      retryAfterSeconds: 600,
    });
    expect(mockDb.resellerCode.findUnique).not.toHaveBeenCalled();
    expect(mockRelease).not.toHaveBeenCalled();
    expect(mockRecordFailure).not.toHaveBeenCalled();
  });

  it('FAILS CLOSED with 503 RATE_LIMIT_UNAVAILABLE when Redis is down', async () => {
    mockReserve.mockRejectedValue(new RedeemThrottleUnavailableError('x'));
    expect(await redeem()).toMatchObject({
      code: 'RATE_LIMIT_UNAVAILABLE',
      status: 503,
    });
    expect(mockDb.resellerCode.findUnique).not.toHaveBeenCalled();
  });

  it('rethrows an unexpected error from the throttle', async () => {
    mockReserve.mockRejectedValue(new TypeError('bug'));
    await expect(redeem()).rejects.toThrow('bug');
  });
});

describe('failures that count (pre-transaction refusals)', () => {
  it.each([
    [
      'garbage that is not a code',
      'hello',
      null,
      'CODE_INVALID',
      404,
      'INVALID',
    ],
    ['no body code', undefined, null, 'CODE_INVALID', 404, 'INVALID'],
    ['an unknown code', CODE, null, 'CODE_INVALID', 404, 'INVALID'],
    [
      'a code not activated yet',
      CODE,
      { id: 'c', status: 'PENDING_PAYMENT' },
      'CODE_NOT_ACTIVATED',
      409,
      'NOT_ACTIVATED',
    ],
    [
      'a used code',
      CODE,
      { id: 'c', status: 'REDEEMED' },
      'CODE_ALREADY_REDEEMED',
      409,
      'ALREADY_REDEEMED',
    ],
    [
      'a revoked code',
      CODE,
      { id: 'c', status: 'REVOKED' },
      'CODE_UNAVAILABLE',
      410,
      'UNAVAILABLE',
    ],
    [
      'an expired code',
      CODE,
      { id: 'c', status: 'EXPIRED' },
      'CODE_UNAVAILABLE',
      410,
      'UNAVAILABLE',
    ],
  ])(
    '%s -> %s: recorded as a failure, outside the transaction',
    async (_l, raw, found, code, status, kind) => {
      mockDb.resellerCode.findUnique.mockResolvedValue(found);
      expect(await redeem({ rawCode: raw })).toMatchObject({
        ok: false,
        code,
        status,
      });
      expect(mockRecordFailure).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'u1', kind })
      );
      expect(mockRelease).not.toHaveBeenCalled();
      expect(mockDb.$transaction).not.toHaveBeenCalled();
    }
  );

  it('never passes the typed code to the failure record', async () => {
    mockDb.resellerCode.findUnique.mockResolvedValue(null);
    await redeem();
    expect(JSON.stringify(mockRecordFailure.mock.calls)).not.toContain('DAVIN');
  });

  it('looks up the NORMALISED code (spaces, case, dashes undone)', async () => {
    mockDb.resellerCode.findUnique.mockResolvedValue(null);
    await redeem({ rawCode: ' davin \u2013 ton \u2013 abcde fghjk ' });
    expect(mockDb.resellerCode.findUnique).toHaveBeenCalledWith({
      where: { code: CODE },
      select: {
        id: true,
        status: true,
        resellerId: true,
        claimedByUserId: true,
        redeemedByUserId: true,
      },
    });
  });
});

describe('a clean redemption', () => {
  it('runs inside a 10 s transaction that first locks the User row (H-11)', async () => {
    const order: string[] = [];
    mockDb.$queryRaw.mockImplementation(
      async (strings: TemplateStringsArray) => {
        order.push(strings.join('?'));
        return [];
      }
    );
    mockDb.resellerCode.updateMany.mockImplementation(async () => {
      order.push('claim');
      return { count: 1 };
    });
    const result = await redeem();
    expect(result.ok).toBe(true);
    expect(mockDb.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      timeout: REDEEM_TRANSACTION_TIMEOUT_MS,
    });
    expect(REDEEM_TRANSACTION_TIMEOUT_MS).toBe(10_000);
    expect(order[0]).toBe('SELECT "id" FROM "User" WHERE "id" = ? FOR UPDATE');
    expect(order[1]).toBe('claim');
    expect(mockDb.$queryRaw.mock.calls[0]?.[1]).toBe('u1');
  });

  it('grants PRO for the code duration from now when nothing is running', async () => {
    const result = await redeem();
    expect(result).toEqual({
      ok: true,
      tier: 'PRO',
      expiresAt: new Date(NOW.getTime() + 30 * DAY),
      durationDays: 30,
      stacked: false,
      carriedDays: 0,
      resellerId: 'res-1',
    });
  });

  it('claims the code atomically: ACTIVE -> REDEEMED with the redeemer and country', async () => {
    await redeem();
    expect(mockDb.resellerCode.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'code-1',
        status: 'ACTIVE',
        OR: [{ claimedByUserId: null }, { claimedByUserId: 'u1' }],
      },
      data: {
        status: 'REDEEMED',
        redeemedByUserId: 'u1',
        redeemedAt: NOW,
        redeemerCountry: 'TH',
      },
    });
  });

  it('writes a RESELLER_CODE plan with amountUsd 0 and every card column cleared', async () => {
    await redeem();
    const call = mockDb.subscription.upsert.mock.calls[0]?.[0] as {
      where: unknown;
      update: Record<string, unknown>;
      create: Record<string, unknown>;
    };
    expect(call.where).toEqual({ userId: 'u1' });
    for (const side of [call.update, call.create]) {
      expect(side).toMatchObject({
        status: 'ACTIVE',
        planType: 'MONTHLY',
        amountUsd: 0,
        billingProvider: 'RESELLER_CODE',
        prepaidReference: CODE,
        expiresAt: new Date(NOW.getTime() + 30 * DAY),
        renewalReminderSent: false,
        stripeSubscriptionId: null,
        stripePriceId: null,
        stripeCurrentPeriodEnd: null,
        stripeScheduleId: null,
        cancelAtPeriodEnd: false,
        cancelRequestedAt: null,
        cancellationReason: null,
        pendingPlanType: null,
        pendingPlanEffectiveAt: null,
        dLocalPaymentId: null,
        dLocalPaymentMethod: null,
        dLocalCountry: null,
        dLocalCurrency: null,
      });
    }
    expect(call.create).toMatchObject({ userId: 'u1' });
  });

  it('stamps the subscription id back on the code and promotes the user', async () => {
    await redeem();
    expect(mockDb.resellerCode.update).toHaveBeenCalledWith({
      where: { id: 'code-1' },
      data: { subscriptionId: 'sub-1' },
    });
    expect(mockDb.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { tier: 'PRO', hasUsedFreeTrial: true },
    });
  });

  it('converts an active no-card trial', async () => {
    mockDb.user.findUnique.mockResolvedValue(user({ trialStatus: 'ACTIVE' }));
    await redeem();
    expect(mockDb.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: {
        tier: 'PRO',
        hasUsedFreeTrial: true,
        trialStatus: 'CONVERTED',
        trialConvertedAt: NOW,
      },
    });
  });

  it('does not spend the failure budget: the attempt is released, not recorded', async () => {
    await redeem();
    expect(mockRelease).toHaveBeenCalledWith(RESERVATION);
    expect(mockRecordFailure).not.toHaveBeenCalled();
  });

  it('emits one RESELLER_CODE_REDEEMED outbox event with the end, the days and the last 4 only (M2b)', async () => {
    await redeem();
    expect(mockDb.outboxEvent.create).toHaveBeenCalledTimes(1);
    expect(mockDb.outboxEvent.create).toHaveBeenCalledWith({
      data: {
        aggregateType: 'User',
        aggregateId: 'u1',
        eventType: 'RESELLER_CODE_REDEEMED',
        payload: {
          expiresAt: new Date(NOW.getTime() + 30 * DAY).toISOString(),
          durationDays: 30,
          codeLast4: 'GHJK',
        },
      },
    });
    expect(JSON.stringify(mockDb.outboxEvent.create.mock.calls)).not.toMatch(
      /DAVIN|price|usd|wholesale/i
    );
  });

  it('emits no event for a refusal', async () => {
    mockDb.resellerCode.updateMany.mockResolvedValue({ count: 0 });
    await redeem();
    expect(mockDb.outboxEvent.create).not.toHaveBeenCalled();
  });

  it('writes an English notice and an audit row that hold no price and no code', async () => {
    await redeem();
    const notice = mockDb.notification.create.mock.calls[0]?.[0] as {
      data: Record<string, string>;
    };
    expect(notice.data).toMatchObject({
      userId: 'u1',
      type: 'SUBSCRIPTION',
      priority: 'HIGH',
    });
    const audit = mockDb.resellerAuditLog.create.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(audit.data).toMatchObject({
      resellerId: 'res-1',
      actorId: 'u1',
      actorRole: 'USER',
      action: 'CODE_REDEEMED',
      entityType: 'ResellerCode',
      entityId: 'code-1',
      ipAddress: '203.0.113.9',
      metadata: { codeLast4: 'GHJK', redeemerCountry: 'TH' },
    });
    const written = JSON.stringify([notice, audit]);
    expect(written).not.toContain(CODE);
    expect(written).not.toMatch(/\$|price|usd|wholesale/i);
  });
});

describe('stacked expiry (D2, H-14)', () => {
  it('starts after a running RESELLER_CODE pass: 30 days left + 30', async () => {
    mockDb.subscription.findUnique.mockResolvedValue({
      id: 'sub-1',
      status: 'ACTIVE',
      billingProvider: 'RESELLER_CODE',
      stripeSubscriptionId: null,
      dLocalPaymentId: null,
      expiresAt: new Date(NOW.getTime() + 30 * DAY),
    });
    const result = await redeem();
    expect(result).toMatchObject({
      ok: true,
      stacked: true,
      expiresAt: new Date(NOW.getTime() + 60 * DAY),
    });
  });

  it('starts after a running no-card trial', async () => {
    mockDb.trialGrant.findUnique.mockResolvedValue({
      endsAt: new Date(NOW.getTime() + 5 * DAY),
    });
    expect(await redeem()).toMatchObject({
      ok: true,
      stacked: true,
      expiresAt: new Date(NOW.getTime() + 35 * DAY),
    });
  });

  it('ignores a trial that has ended and a lapsed pass', async () => {
    mockDb.trialGrant.findUnique.mockResolvedValue({
      endsAt: new Date(NOW.getTime() - 2 * DAY),
    });
    mockDb.subscription.findUnique.mockResolvedValue({
      id: 'sub-1',
      status: 'EXPIRED',
      billingProvider: 'RESELLER_CODE',
      stripeSubscriptionId: null,
      dLocalPaymentId: null,
      expiresAt: new Date(NOW.getTime() + 10 * DAY),
    });
    expect(await redeem()).toMatchObject({
      ok: true,
      stacked: false,
      expiresAt: new Date(NOW.getTime() + 30 * DAY),
    });
  });

  it('takes the later of the trial end and the pass end', async () => {
    mockDb.trialGrant.findUnique.mockResolvedValue({
      endsAt: new Date(NOW.getTime() + 5 * DAY),
    });
    mockDb.subscription.findUnique.mockResolvedValue({
      id: 'sub-1',
      status: 'ACTIVE',
      billingProvider: 'RESELLER_CODE',
      stripeSubscriptionId: null,
      dLocalPaymentId: null,
      expiresAt: new Date(NOW.getTime() + 20 * DAY),
    });
    expect(await redeem()).toMatchObject({
      expiresAt: new Date(NOW.getTime() + 50 * DAY),
    });
  });

  describe('days carried over (D-5)', () => {
    const notice = (): string =>
      mockDb.notification.create.mock.calls[0]?.[0]?.data?.body as string;

    it('is 0, and the notice unchanged, when nothing was running', async () => {
      expect(await redeem()).toMatchObject({ carriedDays: 0, stacked: false });
      expect(notice()).toBe(
        `Your PRO pass is active until ${new Date(NOW.getTime() + 30 * DAY).toISOString().slice(0, 10)}.`
      );
    });

    it('counts the days left of a sample trial, rounded up', async () => {
      mockDb.trialGrant.findUnique.mockResolvedValue({
        endsAt: new Date(NOW.getTime() + 4 * DAY + 3_600_000),
      });
      expect(await redeem()).toMatchObject({ carriedDays: 5, stacked: true });
      const end = new Date(NOW.getTime() + 34 * DAY + 3_600_000)
        .toISOString()
        .slice(0, 16)
        .replace('T', ' ');
      expect(notice()).toBe(
        `Your PRO pass is active until ${end} UTC. The days you still had were kept: 5. Your new pass starts after them.`
      );
    });

    it('counts the days left of a running pass', async () => {
      mockDb.subscription.findUnique.mockResolvedValue({
        id: 'sub-1',
        status: 'ACTIVE',
        billingProvider: 'RESELLER_CODE',
        stripeSubscriptionId: null,
        dLocalPaymentId: null,
        expiresAt: new Date(NOW.getTime() + 30 * DAY),
      });
      expect(await redeem()).toMatchObject({ carriedDays: 30 });
      expect(notice()).toContain('were kept: 30.');
    });
  });

  describe('the 365-day cap', () => {
    it('allows exactly 365 days ahead', async () => {
      mockDb.subscription.findUnique.mockResolvedValue({
        id: 'sub-1',
        status: 'ACTIVE',
        billingProvider: 'RESELLER_CODE',
        stripeSubscriptionId: null,
        dLocalPaymentId: null,
        expiresAt: new Date(NOW.getTime() + 335 * DAY),
      });
      expect(await redeem()).toMatchObject({
        ok: true,
        expiresAt: new Date(NOW.getTime() + MAX_STACK_DAYS * DAY),
      });
    });

    it('refuses beyond it with 409 MAX_STACK_EXCEEDED and the first moment that fits', async () => {
      mockDb.subscription.findUnique.mockResolvedValue({
        id: 'sub-1',
        status: 'ACTIVE',
        billingProvider: 'RESELLER_CODE',
        stripeSubscriptionId: null,
        dLocalPaymentId: null,
        expiresAt: new Date(NOW.getTime() + 340 * DAY),
      });
      const result = await redeem();
      expect(result).toMatchObject({
        ok: false,
        code: 'MAX_STACK_EXCEEDED',
        status: 409,
        // the pass would end at +370 days; the code fits from 5 days from now
        earliestRedeemAt: new Date(NOW.getTime() + 5 * DAY),
      });
      expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
      expect(mockDb.subscription.upsert).not.toHaveBeenCalled();
    });

    it('is not a guess: the attempt is released, not recorded', async () => {
      mockDb.subscription.findUnique.mockResolvedValue({
        id: 'sub-1',
        status: 'ACTIVE',
        billingProvider: 'RESELLER_CODE',
        stripeSubscriptionId: null,
        dLocalPaymentId: null,
        expiresAt: new Date(NOW.getTime() + 340 * DAY),
      });
      await redeem();
      expect(mockRelease).toHaveBeenCalledWith(RESERVATION);
      expect(mockRecordFailure).not.toHaveBeenCalled();
    });
  });
});

describe('conflict guards (H-12, H-14)', () => {
  const sub = (over: Record<string, unknown>) => ({
    id: 'sub-1',
    status: 'ACTIVE',
    billingProvider: null,
    stripeSubscriptionId: null,
    dLocalPaymentId: null,
    expiresAt: new Date(NOW.getTime() + 10 * DAY),
    ...over,
  });

  it('refuses the creator redeeming their own code with 403', async () => {
    mockDb.resellerCode.findUnique.mockImplementation(
      async (args: { where: { code?: string } }) =>
        args.where.code !== undefined
          ? { id: 'code-1', status: 'ACTIVE' }
          : codeRow({ reseller: { userId: 'u1' } })
    );
    expect(await redeem()).toMatchObject({
      code: 'SELF_REDEMPTION_FORBIDDEN',
      status: 403,
    });
    expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
  });

  it.each(['ACTIVE', 'TRIALING', 'PAST_DUE', 'UNPAID'])(
    'refuses a %s card subscription with 409 LIVE_CARD_SUBSCRIPTION',
    async (status) => {
      mockDb.subscription.findUnique.mockResolvedValue(
        sub({ status, stripeSubscriptionId: 'sub_live' })
      );
      expect(await redeem()).toMatchObject({
        code: 'LIVE_CARD_SUBSCRIPTION',
        status: 409,
      });
      expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
    }
  );

  it('refuses a cancelled card plan whose paid period is still running', async () => {
    mockDb.subscription.findUnique.mockResolvedValue(
      sub({ status: 'CANCELED', stripeSubscriptionId: 'sub_live' })
    );
    expect(await redeem()).toMatchObject({ code: 'LIVE_CARD_SUBSCRIPTION' });
  });

  it('allows a dead card subscription (cancelled, period over)', async () => {
    mockDb.subscription.findUnique.mockResolvedValue(
      sub({
        status: 'CANCELED',
        stripeSubscriptionId: 'sub_dead',
        expiresAt: new Date(NOW.getTime() - DAY),
      })
    );
    expect(await redeem()).toMatchObject({ ok: true });
  });

  it('refuses an active partner comp plan with 409 COMP_ACCOUNT_BLOCKED', async () => {
    mockDb.subscription.findUnique.mockResolvedValue(
      sub({ billingProvider: 'RESELLER_COMP' })
    );
    expect(await redeem()).toMatchObject({
      code: 'COMP_ACCOUNT_BLOCKED',
      status: 409,
    });
  });

  it('allows a partner comp plan that has ended', async () => {
    mockDb.subscription.findUnique.mockResolvedValue(
      sub({ billingProvider: 'RESELLER_COMP', status: 'CANCELED' })
    );
    expect(await redeem()).toMatchObject({ ok: true });
  });

  it.each([
    ['BANK_TRANSFER', {}],
    ['SKRILL', {}],
    ['DLOCAL', {}],
    ['REMITTANCE_AGENT', {}],
    ['a dLocal payment id', { billingProvider: null, dLocalPaymentId: 'dl_1' }],
  ])(
    'refuses an active %s plan with 409 OTHER_PREPAID_PLAN_ACTIVE',
    async (provider, extra) => {
      mockDb.subscription.findUnique.mockResolvedValue(
        sub({ billingProvider: provider, ...extra })
      );
      expect(await redeem()).toMatchObject({
        code: 'OTHER_PREPAID_PLAN_ACTIVE',
        status: 409,
      });
      expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
    }
  );

  it('allows an other-prepaid plan that ran out and was not downgraded yet', async () => {
    mockDb.subscription.findUnique.mockResolvedValue(
      sub({
        billingProvider: 'BANK_TRANSFER',
        expiresAt: new Date(NOW.getTime() - 1000),
      })
    );
    expect(await redeem()).toMatchObject({ ok: true });
  });

  it('none of these refusals is a guess: each releases the attempt', async () => {
    mockDb.subscription.findUnique.mockResolvedValue(
      sub({ billingProvider: 'SKRILL' })
    );
    await redeem();
    expect(mockRelease).toHaveBeenCalledWith(RESERVATION);
    expect(mockRecordFailure).not.toHaveBeenCalled();
  });
});

describe('races under the lock', () => {
  it('a code taken between the look-up and the lock is ALREADY_REDEEMED (a counted failure)', async () => {
    mockDb.resellerCode.findUnique.mockImplementation(
      async (args: { where: { code?: string } }) =>
        args.where.code !== undefined
          ? { id: 'code-1', status: 'ACTIVE' }
          : codeRow({ status: 'REDEEMED' })
    );
    expect(await redeem()).toMatchObject({ code: 'CODE_ALREADY_REDEEMED' });
    expect(mockRecordFailure).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'ALREADY_REDEEMED' })
    );
    expect(mockDb.subscription.upsert).not.toHaveBeenCalled();
  });

  it('a lost claim (count 0) writes nothing else', async () => {
    mockDb.resellerCode.updateMany.mockResolvedValue({ count: 0 });
    expect(await redeem()).toMatchObject({
      code: 'CODE_ALREADY_REDEEMED',
      status: 409,
    });
    expect(mockDb.subscription.upsert).not.toHaveBeenCalled();
    expect(mockDb.user.update).not.toHaveBeenCalled();
    expect(mockDb.notification.create).not.toHaveBeenCalled();
  });

  it('an account deactivated before the lock is refused inside the transaction', async () => {
    mockDb.user.findUnique
      .mockResolvedValueOnce(user())
      .mockResolvedValueOnce(user({ isActive: false }));
    expect(await redeem()).toMatchObject({ code: 'ACCOUNT_INACTIVE' });
    expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
  });
});

describe('failures of ours', () => {
  it('releases the attempt and rethrows when the transaction fails', async () => {
    mockDb.$transaction.mockRejectedValue(new Error('deadlock'));
    await expect(redeem()).rejects.toThrow('deadlock');
    expect(mockRelease).toHaveBeenCalledWith(RESERVATION);
    expect(mockRecordFailure).not.toHaveBeenCalled();
  });

  it('releases the attempt and rethrows when the look-up fails', async () => {
    mockDb.resellerCode.findUnique.mockRejectedValue(new Error('mockDb down'));
    await expect(redeem()).rejects.toThrow('mockDb down');
    expect(mockRelease).toHaveBeenCalledWith(RESERVATION);
  });
});

describe('claim on redeem (an unfunded code)', () => {
  const claimSettings = (over: Record<string, unknown> = {}) => ({
    effectiveEnabled: true,
    settings: {
      claimEnabled: { value: true },
      buyerMaxWaitingClaims: { value: 3 },
    },
    ...over,
  });
  const claimingOff = () =>
    claimSettings({
      settings: {
        claimEnabled: { value: false },
        buyerMaxWaitingClaims: { value: 3 },
      },
    });
  const unfunded = (over: Record<string, unknown> = {}) =>
    codeRow({
      status: 'PENDING_PAYMENT',
      sequenceLabel: 'TON-001',
      claimedByUserId: null,
      redeemedByUserId: null,
      reseller: { userId: 'creator-1', status: 'ACTIVE' },
      contract: { status: 'ACTIVE', endDate: new Date(NOW.getTime() + DAY) },
      settlementId: null,
      pendingExpiresAt: new Date(NOW.getTime() + DAY),
      ...over,
    });
  /** The look-up and the read under the lock see the same row. */
  const rowIs = (row: Record<string, unknown>) =>
    mockDb.resellerCode.findUnique.mockResolvedValue(row);

  beforeEach(() => {
    mockGetSettings.mockResolvedValue(claimSettings());
    mockDb.resellerCode.count.mockResolvedValue(0);
    rowIs(unfunded());
  });

  it('registers the code to the buyer and does not count a guess', async () => {
    expect(await redeem()).toEqual({
      ok: true,
      waiting: true,
      codeId: 'code-1',
      resellerId: 'res-1',
    });
    expect(mockDb.resellerCode.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'code-1',
        status: 'PENDING_PAYMENT',
        claimedByUserId: null,
      },
      data: { claimedByUserId: 'u1', claimedAt: NOW, claimedCountry: 'TH' },
    });
    expect(mockRelease).toHaveBeenCalledWith(RESERVATION);
    expect(mockRecordFailure).not.toHaveBeenCalled();
    expect(mockDb.subscription.upsert).not.toHaveBeenCalled();
    expect(mockDb.user.update).not.toHaveBeenCalled();
  });

  it('starts the remittance window, audits and tells the reseller', async () => {
    await redeem();
    expect(mockDb.resellerCode.updateMany).toHaveBeenCalledWith({
      where: { id: 'code-1', soldReportedAt: null },
      data: { soldReportedAt: NOW },
    });
    const audit = mockDb.resellerAuditLog.create.mock.calls[0][0].data;
    expect(audit).toMatchObject({
      action: 'CODE_CLAIMED',
      actorRole: 'USER',
      entityId: 'code-1',
    });
    expect(JSON.stringify(audit)).not.toContain(CODE);
    expect(mockDb.outboxEvent.create).toHaveBeenCalledWith({
      data: {
        aggregateType: 'User',
        aggregateId: 'creator-1',
        eventType: 'RESELLER_CUSTOMER_WAITING',
        payload: { sequenceLabel: 'TON-001' },
      },
    });
  });

  it('opens a problem case for the buyer in the same transaction', async () => {
    rowIs(
      unfunded({
        reseller: {
          userId: 'creator-1',
          status: 'ACTIVE',
          partnerHandle: 'TON',
        },
        contract: {
          status: 'ACTIVE',
          endDate: new Date(NOW.getTime() + DAY),
          remittanceSlaHours: 48,
        },
      })
    );
    await redeem();
    expect(mockOpenCase).toHaveBeenCalledWith(mockDb, {
      buyerUserId: 'u1',
      resellerId: 'res-1',
      kind: 'LOCKED',
      codeId: 'code-1',
      codeLast4: 'GHJK',
      handle: 'TON',
      remittanceSlaHours: 48,
      now: NOW,
    });
  });

  it('opens a case again for a locked code the buyer already holds', async () => {
    rowIs(unfunded({ claimedByUserId: 'u1' }));
    await expect(redeem()).resolves.toMatchObject({ ok: true, waiting: true });
    expect(mockHeldCase).toHaveBeenCalledWith(mockDb, {
      buyerUserId: 'u1',
      codeId: 'code-1',
      now: NOW,
    });
  });

  it('answers the same when that case cannot be opened', async () => {
    rowIs(unfunded({ claimedByUserId: 'u1' }));
    mockHeldCase.mockRejectedValue(new Error('db'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(redeem()).resolves.toMatchObject({ ok: true, waiting: true });
  });

  it('opens no case for a held code while claiming is off', async () => {
    mockGetSettings.mockResolvedValue(claimingOff());
    rowIs(unfunded({ claimedByUserId: 'u1' }));
    await redeem();
    expect(mockHeldCase).not.toHaveBeenCalled();
  });

  it('claims from a lower-case code with spaces and a right-to-left mark', async () => {
    expect(
      await redeem({ rawCode: '\u200F davin-ton-abcde fghjk \u200F' })
    ).toMatchObject({ ok: true, waiting: true });
    expect(mockDb.resellerCode.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { code: CODE } })
    );
  });

  it('answers waiting again to the same buyer without a second write', async () => {
    rowIs(unfunded({ claimedByUserId: 'u1' }));
    mockGetSettings.mockResolvedValue(claimingOff());
    expect(await redeem()).toEqual({
      ok: true,
      waiting: true,
      codeId: 'code-1',
      resellerId: 'res-1',
    });
    expect(mockDb.$transaction).not.toHaveBeenCalled();
    expect(mockRecordFailure).not.toHaveBeenCalled();
  });

  it.each(['PENDING_PAYMENT', 'ACTIVE'])(
    'refuses a %s code another account registered, as a counted failure',
    async (status) => {
      rowIs(unfunded({ status, claimedByUserId: 'someone-else' }));
      expect(await redeem()).toMatchObject({
        ok: false,
        code: 'CODE_CLAIMED_BY_ANOTHER',
        status: 409,
        resellerId: 'res-1',
      });
      expect(mockRecordFailure).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'ALREADY_REDEEMED' })
      );
      expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
    }
  );

  it('stops at the waiting limit without counting a guess', async () => {
    mockDb.resellerCode.count.mockResolvedValue(3);
    expect(await redeem()).toMatchObject({
      code: 'TOO_MANY_WAITING',
      status: 409,
    });
    expect(mockDb.resellerCode.count).toHaveBeenCalledWith({
      where: {
        claimedByUserId: 'u1',
        status: { in: ['PENDING_PAYMENT', 'ACTIVE'] },
      },
    });
    expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
    expect(mockRecordFailure).not.toHaveBeenCalled();
  });

  it.each([
    [
      'the reseller himself',
      { reseller: { userId: 'u1', status: 'ACTIVE' } },
      'SELF_REDEMPTION_FORBIDDEN',
    ],
    [
      'a suspended reseller',
      { reseller: { userId: 'creator-1', status: 'SUSPENDED' } },
      'CODE_UNAVAILABLE',
    ],
    [
      'an ended contract',
      { contract: { status: 'ACTIVE', endDate: new Date(NOW.getTime() - 1) } },
      'CODE_UNAVAILABLE',
    ],
  ])('does not register a code for %s', async (_l, over, code) => {
    rowIs(unfunded(over));
    expect(await redeem()).toMatchObject({ ok: false, code });
    expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
  });

  it('does not register a code whose payment deadline passed', async () => {
    rowIs(unfunded({ pendingExpiresAt: new Date(NOW.getTime() - 1) }));
    expect(await redeem()).toMatchObject({
      ok: false,
      code: 'CODE_UNAVAILABLE',
    });
    expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
  });

  it('still registers a code already on a payment past that deadline', async () => {
    rowIs(
      unfunded({
        settlementId: 'stl-1',
        pendingExpiresAt: new Date(NOW.getTime() - 1),
      })
    );
    expect(await redeem()).toMatchObject({ ok: true, waiting: true });
  });

  it('does not register a code a live card plan could never use', async () => {
    mockDb.subscription.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      stripeSubscriptionId: 'sub_x',
      expiresAt: null,
      billingProvider: 'STRIPE',
      dLocalPaymentId: null,
    });
    expect(await redeem()).toMatchObject({ code: 'LIVE_CARD_SUBSCRIPTION' });
    expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
  });

  it('gives a claim lost to another buyer CODE_CLAIMED_BY_ANOTHER', async () => {
    mockDb.resellerCode.findUnique
      .mockResolvedValueOnce(unfunded())
      .mockResolvedValueOnce(unfunded())
      .mockResolvedValueOnce(unfunded({ claimedByUserId: 'someone-else' }));
    mockDb.resellerCode.updateMany.mockResolvedValue({ count: 0 });
    expect(await redeem()).toMatchObject({ code: 'CODE_CLAIMED_BY_ANOTHER' });
    expect(mockDb.resellerAuditLog.create).not.toHaveBeenCalled();
    expect(mockDb.outboxEvent.create).not.toHaveBeenCalled();
  });

  it('keeps CODE_NOT_ACTIVATED while claiming is switched off', async () => {
    mockGetSettings.mockResolvedValue(claimingOff());
    expect(await redeem()).toMatchObject({ code: 'CODE_NOT_ACTIVATED' });
    expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
  });

  it('marks a code this account already redeemed with mine', async () => {
    rowIs(unfunded({ status: 'REDEEMED', redeemedByUserId: 'u1' }));
    expect(await redeem()).toMatchObject({
      code: 'CODE_ALREADY_REDEEMED',
      mine: true,
    });
  });
});

/** For the review record: the route needs to know which genuine code was tried. Server only. */
describe('a refusal about a genuine code names the code and its reseller', () => {
  const found = (over: Record<string, unknown>) =>
    mockDb.resellerCode.findUnique.mockResolvedValue({
      id: 'code-1',
      resellerId: 'res-1',
      ...over,
    });
  const genuine = { codeId: 'code-1', resellerId: 'res-1' };

  it.each([
    [{ status: 'REDEEMED' }, 'CODE_ALREADY_REDEEMED'],
    [{ status: 'REVOKED' }, 'CODE_UNAVAILABLE'],
    [{ status: 'EXPIRED' }, 'CODE_UNAVAILABLE'],
    [
      { status: 'ACTIVE', claimedByUserId: 'someone-else' },
      'CODE_CLAIMED_BY_ANOTHER',
    ],
  ])('%o', async (row, code) => {
    found(row);
    expect(await redeem()).toMatchObject({ ok: false, code, ...genuine });
  });

  it('also when the code is taken between the look-up and the lock', async () => {
    mockDb.resellerCode.findUnique
      .mockResolvedValueOnce({
        id: 'code-1',
        status: 'ACTIVE',
        resellerId: 'res-1',
      })
      .mockResolvedValue(codeRow({ status: 'REDEEMED' }));
    expect(await redeem()).toMatchObject({
      ok: false,
      code: 'CODE_ALREADY_REDEEMED',
      ...genuine,
    });
  });

  it('names nothing for an unknown code', async () => {
    mockDb.resellerCode.findUnique.mockResolvedValue(null);
    const result = await redeem();
    expect(result).not.toHaveProperty('codeId');
    expect(result).not.toHaveProperty('resellerId');
  });
});

describe('a working code closes the problem case', () => {
  it('closes it in the same transaction as the redemption', async () => {
    await redeem();
    expect(mockResolveCases).toHaveBeenCalledWith(mockDb, {
      buyerUserId: 'u1',
      resellerId: 'res-1',
      codeId: 'code-1',
      now: NOW,
    });
  });

  it('closes nothing when the redemption is refused', async () => {
    mockDb.resellerCode.updateMany.mockResolvedValue({ count: 0 });
    await redeem();
    expect(mockResolveCases).not.toHaveBeenCalled();
  });
});
