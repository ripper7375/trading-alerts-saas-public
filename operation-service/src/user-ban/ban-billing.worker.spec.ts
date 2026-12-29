/**
 * UB-3e: what the billing worker does on its own (order UB-3e §6.5, §6.6): retry, cancel after the
 * undo window, and tell the administrators of a renewal or of a change that keeps failing.
 */

import { createFakeStripe } from '../../test/ban-billing-stripe-fake';
import {
  createFakeRedis,
  createUserBanDbFake,
  type Row,
} from '../../test/user-ban-db-fake';
import { sendEmail } from '../email/email.util';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';

import { BanBillingService } from './ban-billing.service';
import type { BanBillingStripe } from './ban-billing.stripe';
import { BanBillingWorker } from './ban-billing.worker';
import { UserBanConfigService } from './user-ban-config.service';

jest.mock('../email/email.util', () => ({
  sendEmail: jest.fn().mockResolvedValue({ success: true }),
}));

const HOUR_MS = 3_600_000;
const NOW = new Date('2027-03-01T00:00:00Z');
const inHours = (hours: number): Date =>
  new Date(NOW.getTime() + hours * HOUR_MS);

const billing = (changes: Row = {}): Row => ({
  subscriptionId: 'sub_1',
  pauseWanted: false,
  priorCancelAtPeriodEnd: null,
  status: 'synced',
  note: null,
  failures: 0,
  ...changes,
});

function harness(
  caseRow: Row,
  options: {
    renewsAt?: Date;
    stripe?: Parameters<typeof createFakeStripe>[0];
  } = {}
) {
  const db = createUserBanDbFake({
    user: [
      {
        id: 'admin1',
        email: 'one@example.test',
        role: 'ADMIN',
        isActive: true,
        deletedAt: null,
      },
      { id: 'u1', email: 'u1@example.test', role: 'USER' },
    ],
    userBanCase: [
      {
        id: 'case1',
        ref: 'BC-7K2Q9M',
        userId: 'u1',
        status: 'OPEN',
        version: 0,
        undoUntil: null,
        priorStatuses: {},
        ...caseRow,
      },
    ],
    subscription: [
      {
        id: 'row1',
        userId: 'u1',
        status: 'ACTIVE',
        stripeSubscriptionId: 'sub_1',
        stripeCurrentPeriodEnd: options.renewsAt ?? inHours(480),
      },
    ],
  });
  const prisma = db.prisma as unknown as PrismaService;
  const stripe = createFakeStripe(options.stripe ?? [{}]);
  const provider = {
    client: () => stripe.client,
  } as unknown as BanBillingStripe;
  const config = new UserBanConfigService(prisma);
  const worker = new BanBillingWorker(
    prisma,
    new BanBillingService(
      prisma,
      createFakeRedis().service as unknown as RedisService,
      provider,
      config
    ),
    provider,
    config
  );
  const notices = (): Row[] => db.rows('notification');
  return { db, stripe, worker, notices };
}

beforeEach(() => jest.clearAllMocks());

describe('BanBillingWorker: work left over', () => {
  it('retries a pending case', async () => {
    const h = harness({
      status: 'TERMINATED',
      undoUntil: inHours(20),
      priorStatuses: { billing: billing({ status: 'pending', failures: 2 }) },
    });

    await h.worker.run(NOW);

    expect(h.stripe.get().cancel_at_period_end).toBe(true);
  });

  it('cancels a terminated case once the undo window is over', async () => {
    const terminated = {
      status: 'TERMINATED',
      priorStatuses: {
        billing: billing({
          status: 'scheduled',
          priorCancelAtPeriodEnd: false,
        }),
      },
    };
    const early = harness({ ...terminated, undoUntil: inHours(1) });
    await early.worker.run(NOW);
    expect(early.stripe.calls).toEqual([]);

    const due = harness({ ...terminated, undoUntil: inHours(-1) });
    await due.worker.run(NOW);
    expect(due.stripe.get().status).toBe('canceled');
  });

  it('never touches a case closed before billing was recorded', async () => {
    const h = harness({
      status: 'TERMINATED',
      undoUntil: inHours(-100),
      priorStatuses: { affiliate: null },
    });

    await h.worker.run(NOW);

    expect(h.stripe.calls).toEqual([]);
  });

  it('tells the admins once when a change keeps failing', async () => {
    const h = harness({
      status: 'TERMINATED',
      undoUntil: inHours(20),
      priorStatuses: { billing: billing({ status: 'pending', failures: 4 }) },
    });
    h.stripe.failNext('retrieve');

    await h.worker.run(NOW);
    h.stripe.failNext('retrieve');
    await h.worker.run(NOW);

    expect(h.notices()).toHaveLength(1);
    expect(h.notices()[0]).toMatchObject({
      userId: 'admin1',
      title: 'Billing change failing',
      link: '/admin/user-ban/BC-7K2Q9M?billing=failed',
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
});

describe('BanBillingWorker: a renewal of an undecided case', () => {
  it('tells the admins once per renewal date', async () => {
    const h = harness({}, { renewsAt: inHours(48) });

    await h.worker.run(NOW);
    await h.worker.run(NOW);

    expect(h.notices()).toHaveLength(1);
    expect(h.notices()[0]).toMatchObject({
      type: 'SYSTEM',
      priority: 'HIGH',
      title: 'Banned account renews soon',
      link: '/admin/user-ban/BC-7K2Q9M?renewal=2027-03-03',
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(
      'one@example.test',
      expect.stringContaining('BC-7K2Q9M'),
      expect.not.stringContaining('u1@example.test')
    );
    // Asked once: the second run sees that everyone was told.
    expect(h.stripe.calls).toHaveLength(1);
  });

  it.each([
    ['the renewal is further away', {}, { renewsAt: inHours(100) }],
    ['the case is decided', { status: 'UNBANNED' }, { renewsAt: inHours(48) }],
    [
      'billing is paused by the case',
      { priorStatuses: { billing: billing({ pauseWanted: true }) } },
      { renewsAt: inHours(48) },
    ],
    [
      'it is paused in Stripe',
      {},
      {
        renewsAt: inHours(48),
        stripe: [{ pause_collection: { behavior: 'void' } }],
      },
    ],
    [
      'it is already ending',
      {},
      { renewsAt: inHours(48), stripe: [{ cancel_at_period_end: true }] },
    ],
  ])('says nothing when %s', async (_name, caseRow, options) => {
    const h = harness(caseRow, options);

    await h.worker.run(NOW);

    expect(h.notices()).toEqual([]);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
