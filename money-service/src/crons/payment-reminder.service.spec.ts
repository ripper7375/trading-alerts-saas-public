/**
 * Who gets which reminder (WP-B4). The clock is fixed, so every window edge is
 * stated in hours before the trial end or the prepaid expiry.
 */

import type { OutboxService } from '../outbox/outbox.service';
import type { PrismaService } from '../prisma/prisma.service';
import { RemittanceConfigService } from '../remittance/remittance-config.service';

import { PaymentReminderService } from './payment-reminder.service';

const NOW = new Date('2026-12-15T10:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const inHours = (hours: number): Date => new Date(NOW.getTime() + hours * HOUR);

interface Sent {
  userId: string;
  kind: string;
  periodEndsAt: Date;
}

function setup(options: {
  trialists?: Array<{ id: string; trialEndDate: Date }>;
  prepaid?: Array<{ userId: string; expiresAt: Date }>;
  /** Remittance Agent passes (the dedicated query) */
  remittance?: Array<{ userId: string; expiresAt: Date }>;
  /** userIds with a remittance order whose proof is being checked */
  remittanceInReview?: string[];
  /** `remittance_program_enabled` as stored; `null`: no row. */
  program?: string | null;
  /** SystemConfig rows; the price and the length of a pass when not given */
  settings?: Array<{ key: string; value: string }>;
  /** userIds with a Subscription row */
  subscribed?: string[];
  /** userIds with a slip waiting for review */
  inReview?: string[];
  alreadySent?: Sent[];
  /** TrialGrant.path by userId; a user without one has no grant */
  trialPaths?: Record<string, string>;
  /** TrialGrant.startedAt by userId; five days ago when not given */
  trialStarts?: Record<string, Date>;
  /** slips waiting for review */
  slips?: Array<{
    id: string;
    reference: string;
    userId: string;
    submittedAt: Date;
  }>;
  env?: Record<string, string | undefined>;
}) {
  const sent: Sent[] = [...(options.alreadySent ?? [])];
  const events: Array<{
    aggregateId: string;
    eventType: string;
    payload: unknown;
  }> = [];

  const tx = {
    reminderSend: {
      create: jest.fn(async ({ data }: { data: Sent }) => {
        const duplicate = sent.some(
          (s) =>
            s.userId === data.userId &&
            s.kind === data.kind &&
            s.periodEndsAt.getTime() === data.periodEndsAt.getTime()
        );
        if (duplicate) {
          throw Object.assign(new Error('Unique constraint failed'), {
            code: 'P2002',
          });
        }
        sent.push(data);
        return data;
      }),
    },
  };

  const prisma = {
    trialGrant: {
      findUnique: jest.fn(async ({ where }: { where: { userId: string } }) => {
        const path = options.trialPaths?.[where.userId];
        const startedAt = options.trialStarts?.[where.userId] ?? inHours(-120);
        return path === undefined ? null : { path, startedAt };
      }),
    },
    user: {
      findMany: jest.fn().mockResolvedValue(options.trialists ?? []),
    },
    systemConfig: {
      findMany: jest.fn().mockResolvedValue([
        ...(options.program === null
          ? []
          : [
              {
                key: 'remittance_program_enabled',
                value: options.program ?? 'true',
              },
            ]),
        ...(options.settings ?? [
          { key: 'remittance_monthly_retail_price_usd', value: '23.50' },
          { key: 'remittance_plan_duration_days', value: '30' },
        ]),
      ]),
    },
    subscription: {
      findMany: jest.fn(
        async ({ where }: { where: { billingProvider: string } }) =>
          (where.billingProvider === 'REMITTANCE_AGENT'
            ? options.remittance
            : options.prepaid) ?? []
      ),
      findUnique: jest.fn(async ({ where }: { where: { userId: string } }) =>
        (options.subscribed ?? []).includes(where.userId) ? { id: 'sub' } : null
      ),
    },
    remittanceOrder: {
      findMany: jest
        .fn()
        .mockResolvedValue(
          (options.remittanceInReview ?? []).map((userId) => ({ userId }))
        ),
    },
    transferOrder: {
      findMany: jest.fn().mockResolvedValue(options.slips ?? []),
      findFirst: jest.fn(async ({ where }: { where: { userId: string } }) =>
        (options.inReview ?? []).includes(where.userId) ? { id: 'ord' } : null
      ),
    },
    $transaction: jest.fn(async (work: (client: typeof tx) => unknown) =>
      work(tx)
    ),
  };

  const outbox = {
    recordInTransaction: jest.fn(
      async (
        _tx: unknown,
        event: { aggregateId: string; eventType: string; payload: unknown }
      ) => {
        events.push(event);
      }
    ),
  };

  const service = new PaymentReminderService(
    prisma as unknown as PrismaService,
    outbox as unknown as OutboxService,
    new RemittanceConfigService(prisma as unknown as PrismaService)
  );
  const run = () =>
    service.sendPaymentReminders({
      now: NOW,
      env: options.env ?? { TH_TRANSFER_ENABLED: 'true' },
    });

  return { run, sent, events, prisma };
}

describe('PaymentReminderService', () => {
  describe('trial reminders', () => {
    it.each([
      [72, 'TRIAL_DAY5'],
      [48, 'TRIAL_DAY5'],
      [25, 'TRIAL_DAY5'],
      [24, 'TRIAL_DAY7'],
      [12, 'TRIAL_DAY7'],
      [6, 'TRIAL_DAY7'],
    ])('with %s hours left sends %s', async (hours, kind) => {
      const trialEndDate = inHours(hours);
      const { run, sent, events } = setup({
        trialists: [{ id: 'u1', trialEndDate }],
      });

      await expect(run()).resolves.toMatchObject({ sent: 1 });

      expect(sent).toEqual([
        { userId: 'u1', kind, periodEndsAt: trialEndDate },
      ]);
      expect(events).toEqual([
        {
          aggregateType: 'User',
          aggregateId: 'u1',
          eventType: 'TRIAL_ENDING_REMINDER',
          payload: { endsAt: trialEndDate.toISOString() },
        },
      ]);
    });

    it.each([73, 120, 5.9, 1, -2])(
      'sends nothing with %s hours left',
      async (hours) => {
        const { run, events } = setup({
          trialists: [{ id: 'u1', trialEndDate: inHours(hours) }],
        });
        await run();
        expect(events).toEqual([]);
      }
    );

    it('sends each of Day 5 and Day 7 once, however often the job runs', async () => {
      const trialEndDate = inHours(48);
      const day5 = setup({ trialists: [{ id: 'u1', trialEndDate }] });
      await day5.run();
      await expect(day5.run()).resolves.toMatchObject({ sent: 0, errors: [] });
      expect(day5.events).toHaveLength(1);

      const day7 = setup({
        trialists: [{ id: 'u1', trialEndDate: inHours(20) }],
        alreadySent: [
          { userId: 'u1', kind: 'TRIAL_DAY5', periodEndsAt: inHours(20) },
        ],
      });
      await day7.run();
      await day7.run();
      expect(day7.sent.map((s) => s.kind)).toEqual([
        'TRIAL_DAY5',
        'TRIAL_DAY7',
      ]);
      expect(day7.events).toHaveLength(1);
    });

    it('selects only unpaid no-card trialists: PRO, trial running, account live', async () => {
      const { run, prisma } = setup({});
      await run();
      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: {
          tier: 'PRO',
          trialStatus: 'ACTIVE',
          trialEndDate: { gte: inHours(6), lte: inHours(72) },
          isActive: true,
          deletedAt: null,
        },
        select: { id: true, trialEndDate: true },
      });
    });

    it('leaves out a card trial: a Subscription row means it will be charged', async () => {
      const { run, events } = setup({
        trialists: [{ id: 'u1', trialEndDate: inHours(48) }],
        subscribed: ['u1'],
      });
      await run();
      expect(events).toEqual([]);
    });

    it('leaves out someone whose slip is already waiting for review', async () => {
      const { run, events } = setup({
        trialists: [{ id: 'u1', trialEndDate: inHours(48) }],
        inReview: ['u1'],
      });
      await run();
      expect(events).toEqual([]);
    });
  });

  describe('renewal reminders', () => {
    it.each([
      [168, 'RENEWAL_7'],
      [100, 'RENEWAL_7'],
      [73, 'RENEWAL_7'],
      [72, 'RENEWAL_3'],
      [2, 'RENEWAL_3'],
    ])('with %s hours left sends %s', async (hours, kind) => {
      const expiresAt = inHours(hours);
      const { run, sent, events } = setup({
        prepaid: [{ userId: 'u2', expiresAt }],
        subscribed: ['u2'],
      });

      await run();

      expect(sent).toEqual([{ userId: 'u2', kind, periodEndsAt: expiresAt }]);
      expect(events).toEqual([
        {
          aggregateType: 'User',
          aggregateId: 'u2',
          eventType: 'PREPAID_EXPIRING_REMINDER',
          payload: { expiresAt: expiresAt.toISOString() },
        },
      ]);
    });

    it('asks only for live bank-transfer periods expiring within 7 days', async () => {
      const { run, prisma } = setup({});
      await run();
      expect(prisma.subscription.findMany).toHaveBeenCalledWith({
        where: {
          status: 'ACTIVE',
          billingProvider: 'BANK_TRANSFER',
          stripeSubscriptionId: null,
          expiresAt: { gt: NOW, lte: inHours(168) },
        },
        select: { userId: true, expiresAt: true },
      });
    });

    it('reminds again about the next period after an early renewal', async () => {
      const { run, sent } = setup({
        prepaid: [{ userId: 'u2', expiresAt: inHours(60) }],
        alreadySent: [
          { userId: 'u2', kind: 'RENEWAL_3', periodEndsAt: inHours(-2000) },
        ],
      });
      await run();
      expect(sent).toHaveLength(2);
    });

    it('says nothing while a renewal slip is waiting for review', async () => {
      const { run, events } = setup({
        prepaid: [{ userId: 'u2', expiresAt: inHours(60) }],
        inReview: ['u2'],
      });
      await run();
      expect(events).toEqual([]);
    });
  });

  it.each([{}, { TH_TRANSFER_ENABLED: 'false' }])(
    'sends no transfer-page reminder while the transfer flag is off (%o)',
    async (env) => {
      const { run, events, sent, prisma } = setup({
        trialists: [
          { id: 'u1', trialEndDate: inHours(48) },
          { id: 'u3', trialEndDate: inHours(48) },
        ],
        prepaid: [{ userId: 'u2', expiresAt: inHours(48) }],
        trialPaths: { u1: 'no_card' },
        env,
      });
      await expect(run()).resolves.toEqual({ sent: 0, errors: [] });
      expect(events).toEqual([]);
      // Nothing is recorded either, so it can still go out once the flag is on.
      expect(sent).toEqual([]);
      expect(prisma.subscription.findMany).not.toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            billingProvider: 'BANK_TRANSFER',
          }),
        })
      );
    }
  );

  describe('remittance agent passes (Remittance M2b)', () => {
    const remittance = (hours: number) => [
      { userId: 'u9', expiresAt: inHours(hours) },
    ];

    it.each([
      [168, 'RENEWAL_7'],
      [73, 'RENEWAL_7'],
      [72, 'RENEWAL_3'],
      [2, 'RENEWAL_3'],
    ])('with %s hours left sends %s', async (hours, kind) => {
      const { run, sent, events } = setup({ remittance: remittance(hours) });

      await expect(run()).resolves.toEqual({ sent: 1, errors: [] });

      expect(sent).toEqual([
        { userId: 'u9', kind, periodEndsAt: inHours(hours) },
      ]);
      expect(events).toEqual([
        {
          aggregateType: 'User',
          aggregateId: 'u9',
          eventType: 'REMITTANCE_RENEWAL_REMINDER',
          // The contract with operation-service: numbers and an ISO date, and
          // nothing about the fee or the settlement.
          payload: {
            priceUsd: 23.5,
            durationDays: 30,
            expiresAt: inHours(hours).toISOString(),
          },
        },
      ]);
    });

    it('says nothing while the customer has a remittance order being checked', async () => {
      const { run, events, prisma } = setup({
        remittance: remittance(48),
        remittanceInReview: ['u9'],
      });

      await expect(run()).resolves.toEqual({ sent: 0, errors: [] });

      expect(events).toEqual([]);
      expect(prisma.remittanceOrder.findMany).toHaveBeenCalledWith({
        where: {
          userId: { in: ['u9'] },
          status: {
            in: [
              'UNDER_REVIEW',
              'PENDING_CLEARING',
              'DISPUTED',
              'URGENT_DISPUTE',
            ],
          },
        },
        select: { userId: true },
      });
    });

    it.each([
      ['off', 'false'],
      ['never set', null],
      ['unreadable', 'yes please'],
    ])(
      'says and records nothing while the program is %s',
      async (_l, program) => {
        const { run, sent, events } = setup({
          remittance: remittance(48),
          program,
        });

        await expect(run()).resolves.toEqual({ sent: 0, errors: [] });

        expect(sent).toEqual([]);
        expect(events).toEqual([]);
      }
    );

    it('asks only for live remittance periods expiring within 7 days', async () => {
      const { run, prisma } = setup({});
      await run();
      expect(prisma.subscription.findMany).toHaveBeenCalledWith({
        where: {
          status: 'ACTIVE',
          billingProvider: 'REMITTANCE_AGENT',
          stripeSubscriptionId: null,
          expiresAt: { gt: NOW, lte: inHours(168) },
        },
        select: { userId: true, expiresAt: true },
      });
    });

    it.each([{}, { TH_TRANSFER_ENABLED: 'false' }])(
      'is sent with the transfer flag off (%o): it does not link that page',
      async (env) => {
        const { run, events } = setup({ remittance: remittance(48), env });
        await run();
        expect(events).toHaveLength(1);
      }
    );

    it('reads no setting when no pass is about to end', async () => {
      const { run, prisma } = setup({ settings: [] });
      await expect(run()).resolves.toEqual({ sent: 0, errors: [] });
      expect(prisma.systemConfig.findMany).not.toHaveBeenCalled();
    });

    it.each([
      ['no price', [{ key: 'remittance_plan_duration_days', value: '30' }]],
      [
        'no duration',
        [{ key: 'remittance_monthly_retail_price_usd', value: '23.50' }],
      ],
      [
        'a duration out of bounds',
        [
          { key: 'remittance_monthly_retail_price_usd', value: '23.50' },
          { key: 'remittance_plan_duration_days', value: '90' },
        ],
      ],
    ])('sends and records nothing with %s', async (_label, settings) => {
      const { run, sent, events } = setup({
        remittance: remittance(48),
        settings,
      });

      const result = await run();

      expect(result.sent).toBe(0);
      expect(result.errors).toEqual([
        expect.stringContaining('Remittance renewal reminders skipped'),
      ]);
      // Nothing is recorded, so a later run still sends it.
      expect(sent).toEqual([]);
      expect(events).toEqual([]);
    });

    it('still sends the other reminders when the settings are missing', async () => {
      const { run, events } = setup({
        prepaid: [{ userId: 'u2', expiresAt: inHours(48) }],
        remittance: remittance(48),
        settings: [],
      });
      await run();
      expect(events.map((event) => event.aggregateId)).toEqual(['u2']);
    });

    it('is sent once per period, however often the job runs', async () => {
      const { run, events } = setup({ remittance: remittance(48) });
      await run();
      await run();
      expect(events).toHaveLength(1);
    });

    it('says nothing while a transfer slip of that user waits for review', async () => {
      const { run, events } = setup({
        remittance: remittance(48),
        inReview: ['u9'],
      });
      await run();
      expect(events).toEqual([]);
    });
  });

  describe('free sample trials (M3)', () => {
    const trialEndDate = inHours(48);
    const sample = {
      trialists: [{ id: 'u1', trialEndDate }],
      trialPaths: { u1: 'sample_code' },
    };

    it.each([
      ['on', { TH_TRANSFER_ENABLED: 'true' }],
      ['off', { TH_TRANSFER_ENABLED: 'false' }],
      ['unset', {}],
    ])(
      'sends the sample reminder with the transfer flag %s',
      async (_label, env) => {
        const { run, events, sent, prisma } = setup({ ...sample, env });

        await expect(run()).resolves.toEqual({ sent: 1, errors: [] });

        expect(events).toEqual([
          {
            aggregateType: 'User',
            aggregateId: 'u1',
            eventType: 'SAMPLE_TRIAL_ENDING_REMINDER',
            payload: { endsAt: trialEndDate.toISOString() },
          },
        ]);
        expect(sent).toEqual([
          { userId: 'u1', kind: 'TRIAL_DAY5', periodEndsAt: trialEndDate },
        ]);
        expect(prisma.trialGrant.findUnique).toHaveBeenCalledWith({
          where: { userId: 'u1' },
          select: { path: true, startedAt: true },
        });
      }
    );

    it.each([0, 1, 23.9])(
      'says nothing %s hours after a short sample began',
      async (age) => {
        const { run, events, sent } = setup({
          ...sample,
          trialStarts: { u1: inHours(-age) },
        });
        await run();
        expect(events).toEqual([]);
        // Not recorded either, so a later run can still send it.
        expect(sent).toEqual([]);
      }
    );

    it.each([
      [24, 48, 'TRIAL_DAY5'],
      [25, 23, 'TRIAL_DAY7'],
    ])(
      'reminds a sample that began %s hours ago with %s hours left (%s)',
      async (age, left, kind) => {
        const { run, sent, events } = setup({
          trialists: [{ id: 'u1', trialEndDate: inHours(left) }],
          trialPaths: { u1: 'sample_code' },
          trialStarts: { u1: inHours(-age) },
        });
        await run();
        expect(sent.map((s) => s.kind)).toEqual([kind]);
        expect(events.map((e) => e.eventType)).toEqual([
          'SAMPLE_TRIAL_ENDING_REMINDER',
        ]);
      }
    );

    it('does not hold a LINE trial back in its first day', async () => {
      const { run, events } = setup({
        trialists: [{ id: 'u1', trialEndDate }],
        trialPaths: { u1: 'no_card' },
        trialStarts: { u1: inHours(-1) },
      });
      await run();
      expect(events).toHaveLength(1);
    });

    it('uses the Day 5 and Day 7 kinds, once each', async () => {
      const day7 = setup({
        trialists: [{ id: 'u1', trialEndDate: inHours(20) }],
        trialPaths: { u1: 'sample_code' },
        alreadySent: [
          { userId: 'u1', kind: 'TRIAL_DAY5', periodEndsAt: inHours(20) },
        ],
      });
      await day7.run();
      await expect(day7.run()).resolves.toEqual({ sent: 0, errors: [] });
      expect(day7.sent.map((s) => s.kind)).toEqual([
        'TRIAL_DAY5',
        'TRIAL_DAY7',
      ]);
      expect(day7.events).toHaveLength(1);
    });

    it.each([
      ['a LINE trial', { u1: 'no_card' }],
      ['a card grant', { u1: 'card' }],
      ['a path this service does not know', { u1: 'something_new' }],
      ['no grant at all', {}],
    ])(
      'keeps the earlier reminder for %s',
      async (_label, trialPaths: Record<string, string>) => {
        const { run, events } = setup({
          trialists: [{ id: 'u1', trialEndDate }],
          trialPaths,
        });
        await run();
        expect(events.map((e) => e.eventType)).toEqual([
          'TRIAL_ENDING_REMINDER',
        ]);
      }
    );

    it('says nothing to a sample user who already subscribed', async () => {
      const { run, events } = setup({ ...sample, subscribed: ['u1'] });
      await run();
      expect(events).toEqual([]);
    });

    it('says nothing while their slip is waiting for review', async () => {
      const { run, events } = setup({ ...sample, inReview: ['u1'] });
      await run();
      expect(events).toEqual([]);
    });
  });

  it('carries on past one user that fails, and reports it', async () => {
    const { run, events, prisma } = setup({
      trialists: [
        { id: 'broken', trialEndDate: inHours(48) },
        { id: 'u1', trialEndDate: inHours(48) },
      ],
    });
    prisma.subscription.findUnique.mockImplementation(
      async ({ where }: { where: { userId: string } }) => {
        if (where.userId === 'broken') throw new Error('database is away');
        return null;
      }
    );

    const result = await run();

    expect(result.sent).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(events.map((e) => e.aggregateId)).toEqual(['u1']);
  });

  describe('slips waiting too long (the customer has paid)', () => {
    const slip = {
      id: 'ord_1',
      reference: 'DT23456789AB',
      userId: 'u3',
      submittedAt: inHours(-13),
    };

    it('asks for slips submitted 12 hours ago or earlier', async () => {
      const { run, prisma } = setup({});
      await run();
      expect(prisma.transferOrder.findMany).toHaveBeenCalledWith({
        where: { status: 'PENDING_REVIEW', submittedAt: { lte: inHours(-12) } },
        select: { id: true, reference: true, userId: true, submittedAt: true },
      });
    });

    it('queues one alert per slip, with the reference and nothing personal', async () => {
      const { run, events, sent } = setup({ slips: [slip] });
      await run();
      await run();

      expect(sent).toEqual([
        {
          userId: 'u3',
          kind: 'SLIP_OVERDUE',
          periodEndsAt: slip.submittedAt,
        },
      ]);
      expect(events).toEqual([
        {
          aggregateType: 'TransferOrder',
          aggregateId: 'ord_1',
          eventType: 'TRANSFER_REVIEW_OVERDUE',
          payload: {
            reference: 'DT23456789AB',
            submittedAt: slip.submittedAt.toISOString(),
          },
        },
      ]);
    });

    it('still alerts with the flag off: the slip was sent while it was on', async () => {
      const { run, events } = setup({ slips: [slip], env: {} });
      await expect(run()).resolves.toEqual({ sent: 1, errors: [] });
      expect(events).toHaveLength(1);
    });
  });
});
