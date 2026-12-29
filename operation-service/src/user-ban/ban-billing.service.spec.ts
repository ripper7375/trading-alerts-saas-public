/**
 * UB-3e: what the ban system does to a Stripe subscription (order UB-3e §7, §8).
 *
 * Stripe, the database and Redis are in-memory fakes that really change, so a test reads what was
 * left behind.
 */

import { HttpException } from '@nestjs/common';

import { createFakeStripe } from '../../test/ban-billing-stripe-fake';
import {
  createFakeRedis,
  createUserBanDbFake,
  type Row,
} from '../../test/user-ban-db-fake';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';

import { BanBillingService } from './ban-billing.service';
import type { BanBillingStripe } from './ban-billing.stripe';
import { UserBanConfigService } from './user-ban-config.service';

const REF = 'BC-7K2Q9M';
const HOUR_MS = 3_600_000;
const PAUSE = { behavior: 'keep_as_draft' };

interface Options {
  caseRow?: Row;
  subscriptionRow?: Row | null;
  stripe?: Parameters<typeof createFakeStripe>[0];
  config?: Row[];
}

function harness(options: Options = {}) {
  const db = createUserBanDbFake({
    user: [{ id: 'u1', role: 'USER', accountStatus: 'BANNED' }],
    userBanCase: [
      {
        id: 'case1',
        ref: REF,
        userId: 'u1',
        status: 'OPEN',
        version: 0,
        undoUntil: null,
        priorStatuses: { affiliate: null, reseller: null },
        ...options.caseRow,
      },
    ],
    subscription:
      options.subscriptionRow === null
        ? []
        : [
            {
              id: 'row1',
              userId: 'u1',
              status: 'ACTIVE',
              stripeSubscriptionId: 'sub_1',
              ...options.subscriptionRow,
            },
          ],
    systemConfig: options.config ?? [],
  });
  const redis = createFakeRedis();
  const stripe = createFakeStripe(options.stripe ?? [{}]);
  const prisma = db.prisma as unknown as PrismaService;
  const service = new BanBillingService(
    prisma,
    redis.service as unknown as RedisService,
    { client: () => stripe.client } as unknown as BanBillingStripe,
    new UserBanConfigService(prisma)
  );
  const banCase = (): Row => db.rows('userBanCase')[0];
  const billing = (): Row =>
    (banCase()['priorStatuses'] as Row)['billing'] as Row;
  const audit = (): unknown[] =>
    db.rows('userBanAuditLog').map((row) => row['action']);
  /** What terminate, its undo or an unban leave on the case, without running them. */
  const moveCase = (changes: Row, billingChanges: Row): void => {
    const row = banCase();
    const prior = row['priorStatuses'] as Row;
    Object.assign(row, changes, {
      version: Number(row['version']) + 1,
      priorStatuses: {
        ...prior,
        billing: {
          subscriptionId: 'sub_1',
          pauseWanted: false,
          priorCancelAtPeriodEnd: null,
          status: 'pending',
          note: null,
          failures: 0,
          ...(prior['billing'] as Row | undefined),
          ...billingChanges,
        },
      },
    });
  };
  const terminated = (undoInHours = 24): void =>
    moveCase(
      {
        status: 'TERMINATED',
        undoUntil: new Date(Date.now() + undoInHours * HOUR_MS),
      },
      { status: 'pending' }
    );
  return {
    db,
    redis: redis.client,
    stripe,
    service,
    banCase,
    billing,
    audit,
    moveCase,
    terminated,
  };
}

const button = (expectedVersion = 0) => ({
  caseRef: REF,
  adminId: 'admin1',
  reason: 'unresolved ban, renewal soon',
  expectedVersion,
});

async function refusal(
  work: Promise<unknown>
): Promise<{ status: number; error: unknown }> {
  const caught = await work.then(
    () => null,
    (error: unknown) => error
  );
  expect(caught).toBeInstanceOf(HttpException);
  const exception = caught as HttpException;
  return {
    status: exception.getStatus(),
    error: (exception.getResponse() as Row)['error'],
  };
}

describe('pause billing', () => {
  it('pauses with drafts kept, marks the subscription as this case’s and records it', async () => {
    const h = harness();

    await expect(h.service.pause(button())).resolves.toEqual({
      caseRef: REF,
      outcome: 'paused',
    });

    expect(h.stripe.get().pause_collection).toEqual(PAUSE);
    expect(h.stripe.get().metadata).toEqual({ ub_pause: REF });
    expect(h.billing()).toMatchObject({
      subscriptionId: 'sub_1',
      pauseWanted: true,
      status: 'synced',
    });
    expect(h.banCase()['version']).toBe(1);
    expect(h.audit()).toEqual(['BILLING_PAUSE']);
    expect(h.db.rows('userBanAuditLog')[0]).toMatchObject({
      actorId: 'admin1',
      detail: { reason: 'unresolved ban, renewal soon' },
    });
  });

  it('a second press changes nothing', async () => {
    const h = harness();
    await h.service.pause(button());

    await expect(h.service.pause(button(1))).resolves.toEqual({
      caseRef: REF,
      outcome: 'already_paused',
    });

    expect(h.stripe.writes()).toHaveLength(1);
    expect(h.banCase()['version']).toBe(1);
  });

  it('does not take over a pause made outside the ban system', async () => {
    const h = harness({ stripe: [{ pause_collection: { behavior: 'void' } }] });

    await expect(refusal(h.service.pause(button()))).resolves.toEqual({
      status: 409,
      error: 'BILLING_PAUSED_ELSEWHERE',
    });

    expect(h.stripe.writes()).toEqual([]);
    expect(h.billing()['pauseWanted']).toBe(false);
  });

  it('a Stripe failure leaves only an audit row', async () => {
    const h = harness();
    h.stripe.failNext('update');

    await expect(refusal(h.service.pause(button()))).resolves.toEqual({
      status: 502,
      error: 'BILLING_UNAVAILABLE',
    });

    expect(h.billing()['pauseWanted']).toBe(false);
    expect(h.banCase()['version']).toBe(0);
    expect(h.audit()).toEqual(['BILLING_FAILED']);
  });

  it.each([
    ['a schedule', { schedule: 'sub_sched_1' }, 'SCHEDULE'],
    ['a custom cancel date', { cancel_at: 1_900_000_000 }, 'CUSTOM_CANCEL'],
    ['an ended subscription', { status: 'canceled' }, 'ENDED'],
  ])('refuses %s: that is done by hand', async (_name, stripe, why) => {
    const h = harness({ stripe: [stripe] });

    const caught = await h.service.pause(button()).catch((error) => error);

    expect(caught.getStatus()).toBe(409);
    expect(caught.getResponse()).toMatchObject({ error: 'BILLING_BY_HAND' });
    expect(caught.getResponse().message).toContain(why);
    expect(h.stripe.writes()).toEqual([]);
  });

  it.each([
    ['no subscription', null],
    ['a prepaid plan', { stripeSubscriptionId: null }],
  ])('refuses %s: nothing renews', async (_name, subscriptionRow) => {
    const h = harness({ subscriptionRow });

    await expect(refusal(h.service.pause(button()))).resolves.toEqual({
      status: 409,
      error: 'NO_RECURRING_BILLING',
    });
    expect(h.stripe.calls).toEqual([]);
  });

  it('refuses a stale page and a closed case before asking Stripe', async () => {
    const stale = harness({ caseRow: { version: 3 } });
    await expect(refusal(stale.service.pause(button(2)))).resolves.toEqual({
      status: 409,
      error: 'CASE_VERSION_CONFLICT',
    });

    const closed = harness({ caseRow: { status: 'UNBANNED' } });
    await expect(refusal(closed.service.pause(button()))).resolves.toEqual({
      status: 409,
      error: 'CASE_NOT_OPEN',
    });
    expect([...stale.stripe.calls, ...closed.stripe.calls]).toEqual([]);
  });
});

describe('resume billing', () => {
  it('removes the pause and the mark', async () => {
    const h = harness();
    await h.service.pause(button());

    await expect(h.service.resume(button(1))).resolves.toEqual({
      caseRef: REF,
      outcome: 'resumed',
    });

    expect(h.stripe.get().pause_collection).toBeNull();
    expect(h.stripe.get().metadata).toEqual({});
    expect(h.billing()['pauseWanted']).toBe(false);
    expect(h.banCase()['version']).toBe(2);
    expect(h.audit()).toEqual(['BILLING_PAUSE', 'BILLING_RESUME']);
  });

  it('leaves a pause made outside the ban system alone', async () => {
    const h = harness({ stripe: [{ pause_collection: { behavior: 'void' } }] });

    await expect(refusal(h.service.resume(button()))).resolves.toEqual({
      status: 409,
      error: 'BILLING_PAUSED_ELSEWHERE',
    });
    expect(h.stripe.get().pause_collection).toEqual({ behavior: 'void' });
  });

  it('billing that was never paused is already running', async () => {
    const h = harness();

    await expect(h.service.resume(button())).resolves.toEqual({
      caseRef: REF,
      outcome: 'already_running',
    });
    expect(h.stripe.writes()).toEqual([]);
  });
});

describe('reconcile: the side effects of terminate, undo and unban', () => {
  it('a case that never touched billing makes no Stripe call', async () => {
    const h = harness();

    await expect(h.service.reconcile(REF)).resolves.toBe('none');
    expect(h.stripe.calls).toEqual([]);
  });

  it('terminate stops the renewal and keeps what it was before', async () => {
    const h = harness();
    h.terminated();

    await expect(h.service.reconcile(REF)).resolves.toBe('scheduled');

    expect(h.stripe.get().cancel_at_period_end).toBe(true);
    expect(h.stripe.get().metadata).toEqual({ ub_stop: REF });
    expect(h.billing()).toMatchObject({
      priorCancelAtPeriodEnd: false,
      status: 'scheduled',
    });
    expect(h.audit()).toEqual(['BILLING_RENEWAL_STOPPED']);
  });

  it('saves the earlier value before the change, and a retry keeps it', async () => {
    const h = harness();
    h.terminated();
    // Stripe takes the change, then the answer is lost.
    const update = h.stripe.client.subscriptions.update;
    h.stripe.client.subscriptions.update = async (id, params) => {
      await update(id, params);
      h.stripe.client.subscriptions.update = update;
      throw new Error('connection reset');
    };

    await expect(h.service.reconcile(REF)).resolves.toBe('pending');
    expect(h.billing()).toMatchObject({
      priorCancelAtPeriodEnd: false,
      status: 'pending',
      failures: 1,
      note: 'STRIPE_ERROR',
    });

    await expect(h.service.reconcile(REF)).resolves.toBe('scheduled');
    expect(h.billing()).toMatchObject({
      priorCancelAtPeriodEnd: false,
      failures: 0,
      note: null,
    });
  });

  it('undo restores the earlier value only where this case set it', async () => {
    const h = harness();
    h.terminated();
    await h.service.reconcile(REF);
    h.moveCase({ status: 'OPEN', undoUntil: null }, { status: 'pending' });

    await expect(h.service.reconcile(REF)).resolves.toBe('synced');

    expect(h.stripe.get().cancel_at_period_end).toBe(false);
    expect(h.stripe.get().metadata).toEqual({});
    expect(h.billing()['priorCancelAtPeriodEnd']).toBeNull();
    expect(h.audit()).toEqual([
      'BILLING_RENEWAL_STOPPED',
      'BILLING_RENEWAL_RESTORED',
    ]);
  });

  it('a subscription the customer had already cancelled stays cancelled after undo', async () => {
    const h = harness({ stripe: [{ cancel_at_period_end: true }] });
    h.terminated();
    await h.service.reconcile(REF);
    h.moveCase({ status: 'OPEN', undoUntil: null }, { status: 'pending' });
    await h.service.reconcile(REF);

    expect(h.stripe.writes()).toEqual([]);
    expect(h.stripe.get().cancel_at_period_end).toBe(true);
  });

  it('undo goes back to the value saved first, not to what a later run saw', async () => {
    const h = harness({ stripe: [{ cancel_at_period_end: true }] });
    h.terminated();
    await h.service.reconcile(REF);
    // Renewed by hand while terminated: the next run stops it again.
    h.stripe.get().cancel_at_period_end = false;
    await h.service.reconcile(REF);
    h.moveCase({ status: 'OPEN', undoUntil: null }, { status: 'pending' });

    await h.service.reconcile(REF);

    expect(h.stripe.get().cancel_at_period_end).toBe(true);
  });

  it('cancels only after the undo window and five minutes more', async () => {
    const h = harness();
    h.terminated(1);
    await h.service.reconcile(REF);
    const end = (h.banCase()['undoUntil'] as Date).getTime();

    await expect(
      h.service.reconcile(REF, new Date(end + 4 * 60_000))
    ).resolves.toBe('scheduled');
    expect(h.stripe.get().status).toBe('active');

    await expect(
      h.service.reconcile(REF, new Date(end + 6 * 60_000))
    ).resolves.toBe('synced');
    expect(h.stripe.get().status).toBe('canceled');
    expect(h.audit()).toContain('BILLING_CANCELLED');
  });

  it('treats a cancelled or missing subscription as done', async () => {
    const ended = harness({ stripe: [{ status: 'canceled' }] });
    ended.terminated(-1);
    await expect(ended.service.reconcile(REF)).resolves.toBe('synced');
    expect(ended.stripe.writes()).toEqual([]);

    const gone = harness({ stripe: [] });
    gone.terminated(-1);
    await expect(gone.service.reconcile(REF)).resolves.toBe('synced');
    expect(gone.stripe.writes()).toEqual([]);
  });

  it.each([
    ['a schedule', { schedule: 'sub_sched_1' }, 'SCHEDULE'],
    ['a custom cancel date', { cancel_at: 1_900_000_000 }, 'CUSTOM_CANCEL'],
  ])('leaves %s to a person', async (_name, stripe, note) => {
    const h = harness({ stripe: [stripe] });
    h.terminated(-1);

    await expect(h.service.reconcile(REF)).resolves.toBe('by_hand');

    expect(h.billing()['note']).toBe(note);
    expect(h.stripe.writes()).toEqual([]);
  });

  it('switched off by the setting, it changes nothing', async () => {
    const h = harness({
      config: [
        { key: 'user_ban.money.billing_on_terminate', value: 'flag_only' },
      ],
    });
    h.terminated(-1);

    await expect(h.service.reconcile(REF)).resolves.toBe('by_hand');

    expect(h.billing()['note']).toBe('AUTOMATION_OFF');
    expect(h.stripe.writes()).toEqual([]);
  });

  it('terminate keeps a pause in place; unban removes it', async () => {
    const h = harness();
    await h.service.pause(button());
    h.terminated();
    await h.service.reconcile(REF);
    expect(h.stripe.get().pause_collection).toEqual(PAUSE);

    h.moveCase({ status: 'UNBANNED', undoUntil: null }, { status: 'pending' });
    await h.service.reconcile(REF);

    expect(h.stripe.get().pause_collection).toBeNull();
    expect(h.stripe.get().cancel_at_period_end).toBe(false);
    expect(h.billing()).toMatchObject({ pauseWanted: false, status: 'synced' });
  });

  it('does nothing while another run holds the case, and says it is pending', async () => {
    const h = harness();
    h.terminated();
    h.redis.keys.set(`userban:billing:${REF}`, '1');

    await expect(h.service.reconcile(REF)).resolves.toBe('pending');
    expect(h.stripe.calls).toEqual([]);
  });

  it('a case that moved during the call stays pending', async () => {
    const h = harness();
    h.terminated();
    const update = h.stripe.client.subscriptions.update;
    h.stripe.client.subscriptions.update = async (id, params) => {
      const result = await update(id, params);
      // Another admin undoes the termination while Stripe is answering.
      h.moveCase({ status: 'OPEN', undoUntil: null }, { status: 'pending' });
      h.stripe.client.subscriptions.update = update;
      return result;
    };

    await h.service.reconcile(REF);

    expect(h.billing()['status']).toBe('pending');
    await expect(h.service.reconcile(REF)).resolves.toBe('synced');
    expect(h.stripe.get().cancel_at_period_end).toBe(false);
  });

  it('never creates a charge, a refund or a price change', async () => {
    const h = harness();
    await h.service.pause(button());
    await h.service.resume(button(1));
    h.terminated();
    await h.service.reconcile(REF);
    h.moveCase({ status: 'OPEN', undoUntil: null }, { status: 'pending' });
    await h.service.reconcile(REF);
    h.terminated(-1);
    await h.service.reconcile(REF);

    for (const call of h.stripe.writes()) {
      if (call.method === 'cancel') expect(call.params).toBeUndefined();
      else {
        for (const key of Object.keys(call.params ?? {})) {
          expect([
            'pause_collection',
            'cancel_at_period_end',
            'metadata',
          ]).toContain(key);
        }
      }
    }
    expect(h.stripe.get().status).toBe('canceled');
  });
});
