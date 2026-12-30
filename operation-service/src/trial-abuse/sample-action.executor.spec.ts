/**
 * Order T2c: the writes of an automatic action, through the real hourly worker and the real ban
 * service. The database and Redis are in-memory fakes that really write and roll back.
 * `sample-actions.spec.ts` covers which accounts; `trial-abuse.pg.spec.ts` a real PostgreSQL.
 */

import {
  createFakeRedis,
  createFakeResellerStore,
  createUserBanDbFake,
  type Row,
} from '../../test/user-ban-db-fake';
import { clearUserActiveCache } from '../auth/user-active.util';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';
import { BanBillingService } from '../user-ban/ban-billing.service';
import type { BanBillingStripe } from '../user-ban/ban-billing.stripe';
import { BanGateService } from '../user-ban/ban-gate.service';
import type { ResellerProfileStore } from '../user-ban/reseller-profile.store';
import { UserBanConfigService } from '../user-ban/user-ban-config.service';
import { UserBanService } from '../user-ban/user-ban.service';

import { SampleActionExecutor } from './sample-action.executor';
import type { SampleActionStore } from './sample-action.store';
import { TrialAbuseWorker } from './trial-abuse.worker';

const DAY_MS = 86_400_000;
const NOW = new Date('2027-03-10T12:00:00Z');
const inDays = (n: number): Date => new Date(NOW.getTime() + n * DAY_MS);

const account = (id: string, over: Row = {}): Row => ({
  id,
  email: `${id}@example.com`,
  role: 'USER',
  isAffiliate: false,
  tier: 'PRO',
  trialStatus: 'ACTIVE',
  trialEndDate: inDays(4),
  accountStatus: 'ACTIVE',
  isActive: true,
  deletedAt: null,
  sessionVersion: 1,
  ...over,
});

/** A redemption `ago` days ago. */
const code = (userId: string, ago: number, values: Row = {}): Row => ({
  id: `code-${userId}`,
  redeemedByUserId: userId,
  redeemedAt: inDays(-ago),
  redeemerDeviceHash: 'secret-device',
  redeemerFpHash: `secret-traits-${userId}`,
  redeemerOsFamily: 'windows',
  redeemerIpHash: `secret-ip-${userId}`,
  redeemerIpPrefixHash: `secret-net-${userId}`,
  ...values,
});

/** Values that join accounts under the looser rule only. */
const TRAITS = (userId: string): Row => ({
  redeemerDeviceHash: `secret-device-${userId}`,
  redeemerFpHash: 'secret-traits',
  redeemerIpHash: 'secret-ip',
});

const config = (key: string, value: string): Row => ({
  id: `cfg-${key}`,
  key,
  value,
});
const ENFORCE = config('trial_abuse.mode', 'enforce');

interface World {
  codes?: Row[];
  users?: Row[];
  grants?: Row[];
  settings?: Row[];
  subscriptions?: Row[];
  alerts?: Row[];
  cases?: Row[];
  slips?: Row[];
  /** Accounts an Admin has ended or restored a sample of. */
  adminIds?: string[];
  missing?: string[];
}

function harness(world: World = {}) {
  const codes = world.codes ?? [code('u1', 3), code('u2', 2), code('u3', 1)];
  const ids = codes.map((row) => row['redeemedByUserId'] as string);
  const db = createUserBanDbFake({
    sampleCode: codes,
    user: world.users ?? ids.map((id) => account(id)),
    trialGrant:
      world.grants ??
      ids.map((id) => ({
        id: `grant-${id}`,
        userId: id,
        path: 'sample_code',
        endsAt: inDays(4),
        excluded: null,
      })),
    systemConfig: world.settings ?? [ENFORCE],
    subscription: world.subscriptions ?? [],
    fraudAlert: world.alerts ?? [],
    userBanCase: world.cases ?? [],
    transferOrder: world.slips ?? [],
  });
  const redis = createFakeRedis();
  const prisma = db.prisma as unknown as PrismaService;
  const redisService = redis.service as unknown as RedisService;
  const banConfig = new UserBanConfigService(prisma);
  const resellerStore = {
    ...createFakeResellerStore(db),
    userIdsAmong: async () => new Set<string>(),
  } as unknown as ResellerProfileStore;
  const bans = new UserBanService(
    prisma,
    banConfig,
    new BanGateService(prisma, redisService),
    resellerStore,
    new BanBillingService(
      prisma,
      redisService,
      {} as unknown as BanBillingStripe,
      banConfig
    )
  );
  const store = {
    adminSampleIds: async (_client: unknown, asked: string[]) =>
      new Set(asked.filter((id) => world.adminIds?.includes(id))),
    missingGrants: async () => world.missing ?? [],
  } as unknown as SampleActionStore;
  const executor = new SampleActionExecutor(prisma, redisService, bans, store);
  const worker = new TrialAbuseWorker(
    prisma,
    banConfig,
    resellerStore,
    executor
  );
  const logger = (
    executor as unknown as {
      logger: Record<'log' | 'warn' | 'error', (message: string) => void>;
    }
  ).logger;
  const logs: string[] = [];
  for (const level of ['log', 'warn', 'error'] as const) {
    jest
      .spyOn(logger, level)
      .mockImplementation((...args: unknown[]) =>
        logs.push(JSON.stringify(args))
      );
  }
  return { db, redis: redis.client, worker, logs };
}

type Harness = ReturnType<typeof harness>;

const user = (h: Harness, id: string): Row =>
  h.db.rows('user').find((row) => row['id'] === id) as Row;
const grant = (h: Harness, id: string): Row =>
  h.db.rows('trialGrant').find((row) => row['userId'] === id) as Row;
const cases = (h: Harness): Row[] => h.db.rows('userBanCase');
const notices = (h: Harness): string[] =>
  h.db.rows('notification').map((row) => row['userId'] as string);
const finding = (h: Harness): Row => h.db.rows('fraudAlert').at(-1) as Row;
const record = (h: Harness): Row[] =>
  ((finding(h)['additionalData'] as Row)['automatic'] ?? []) as Row[];
const banned = (h: Harness): string[] =>
  h.db
    .rows('user')
    .filter((row) => row['accountStatus'] === 'BANNED')
    .map((row) => row['id'] as string);
const freed = (h: Harness): string[] =>
  h.db
    .rows('user')
    .filter((row) => row['tier'] === 'FREE')
    .map((row) => row['id'] as string);

/** Nothing but the finding itself was written. */
function expectNoAction(h: Harness): void {
  expect(freed(h)).toEqual([]);
  expect(banned(h)).toEqual([]);
  expect(cases(h).filter((row) => row['mode'] === 'enforce')).toEqual([]);
  expect(notices(h)).toEqual([]);
  expect(h.db.rows('outboxEvent')).toEqual([]);
}

beforeEach(() => {
  clearUserActiveCache();
  jest.useFakeTimers({ now: NOW });
});
afterEach(() => {
  jest.useRealTimers();
});

describe('automatic actions: three accounts on one device', () => {
  it('ends the samples of accounts 2 and 3 and bans them, keeping the first', async () => {
    const h = harness();

    await expect(h.worker.run(NOW)).resolves.toEqual({
      mode: 'enforce',
      clusters: 1,
      recorded: 1,
      ended: 2,
      banned: 2,
    });

    expect(freed(h)).toEqual(['u2', 'u3']);
    expect(banned(h)).toEqual(['u2', 'u3']);
    expect(user(h, 'u2')).toMatchObject({ trialStatus: 'EXPIRED' });
    expect(user(h, 'u1')).toMatchObject({
      tier: 'PRO',
      trialStatus: 'ACTIVE',
      accountStatus: 'ACTIVE',
    });
    expect(grant(h, 'u2')['excluded']).toBe('duplicate');
    expect(grant(h, 'u1')['excluded']).toBeNull();
  });

  it('opens a normal case with the rule, to be appealed', async () => {
    const h = harness();

    await h.worker.run(NOW);

    expect(cases(h)).toHaveLength(2);
    for (const banCase of cases(h)) {
      expect(banCase).toMatchObject({
        status: 'OPEN',
        trigger: 'AUTO_CRITICAL',
        mode: 'enforce',
        ruleIds: ['UB-TRIAL-003'],
        bannedBy: null,
      });
      expect(banCase['summary']).toContain(finding(h)['id'] as string);
    }
    expect(h.db.rows('outboxEvent').map((row) => row['eventType'])).toEqual([
      'USER_BANNED',
      'USER_BANNED',
    ]);
    expect(h.db.rows('userBanAuditLog').map((row) => row['actorType'])).toEqual(
      ['SYSTEM', 'SYSTEM']
    );
  });

  it('sends the in-app notice for each ended sample, and no other message', async () => {
    const h = harness();

    await h.worker.run(NOW);

    expect(h.db.rows('notification')).toEqual([
      expect.objectContaining({
        userId: 'u2',
        type: 'SUBSCRIPTION',
        priority: 'HIGH',
        title: 'Free PRO sample ended',
        link: '/settings/help',
      }),
      expect.objectContaining({ userId: 'u3' }),
    ]);
  });

  it('records what it did on the finding, in words too', async () => {
    const h = harness();

    await h.worker.run(NOW);

    const at = NOW.toISOString();
    expect(record(h)).toEqual([
      { userId: 'u2', action: 'BANNED', at },
      { userId: 'u2', action: 'ENDED', at, marked: true },
      { userId: 'u3', action: 'BANNED', at },
      { userId: 'u3', action: 'ENDED', at, marked: true },
    ]);
    const description = finding(h)['description'] as string;
    expect(description).not.toContain('record only');
    expect(description).toContain(
      'Done automatically on 10 March 2027: ended the sample of u2; suspended u2.'
    );
    expect(description).toContain(
      'Done automatically on 10 March 2027: ended the sample of u3; suspended u3.'
    );
    expect(JSON.stringify(finding(h))).not.toContain('secret');
  });

  it('does nothing more on the next run', async () => {
    const h = harness();
    await h.worker.run(NOW);
    const after = JSON.stringify([
      h.db.rows('user'),
      h.db.rows('notification'),
      h.db.rows('userBanCase'),
      h.db.rows('fraudAlert'),
    ]);

    await expect(h.worker.run(NOW)).resolves.toMatchObject({
      ended: 0,
      banned: 0,
    });

    expect(
      JSON.stringify([
        h.db.rows('user'),
        h.db.rows('notification'),
        h.db.rows('userBanCase'),
        h.db.rows('fraudAlert'),
      ])
    ).toBe(after);
  });
});

describe('automatic actions: the other cells', () => {
  it('2 accounts on one device: ends the newer sample only', async () => {
    const h = harness({ codes: [code('u1', 2), code('u2', 1)] });

    await h.worker.run(NOW);

    expect(freed(h)).toEqual(['u2']);
    expect(banned(h)).toEqual([]);
    expect(cases(h)).toEqual([]);
    expect(record(h)).toEqual([
      { userId: 'u2', action: 'ENDED', at: NOW.toISOString(), marked: true },
    ]);
  });

  it('3 accounts alike but not one device: ends, and leaves the ban', async () => {
    const h = harness({
      codes: ['u1', 'u2', 'u3'].map((id, i) => code(id, 3 - i, TRAITS(id))),
    });

    await h.worker.run(NOW);

    expect(freed(h)).toEqual(['u2', 'u3']);
    expect(banned(h)).toEqual([]);
  });

  it('keeps a mark the grant already had', async () => {
    const h = harness({ codes: [code('u1', 2), code('u2', 1)] });
    grant(h, 'u2')['excluded'] = 'tester';

    await h.worker.run(NOW);

    expect(grant(h, 'u2')['excluded']).toBe('tester');
    expect(record(h)[0]).toMatchObject({ marked: false });
  });

  it('writes the notice in the saved language of the account', async () => {
    const h = harness({ codes: [code('u1', 2), code('u2', 1)] });
    h.db
      .rows('userPreferences')
      .push({ userId: 'u2', preferences: { language: 'th' } });

    await h.worker.run(NOW);

    expect(h.db.rows('notification')[0]!['title']).toBe(
      'สิทธิ์ทดลอง PRO ฟรีสิ้นสุดแล้ว'
    );
  });
});

describe('automatic actions: the switches', () => {
  it('off reads nothing and shadow changes no account', async () => {
    const off = harness({ settings: [] });
    await off.worker.run(NOW);
    expect(off.db.log).toEqual(['systemConfig.findUnique']);

    const shadow = harness({
      settings: [config('trial_abuse.mode', 'shadow')],
    });
    await shadow.worker.run(NOW);
    expectNoAction(shadow);
    expect(record(shadow)).toEqual([]);
    expect(finding(shadow)['description']).toContain('record only');
  });

  it('does nothing while the kill switch is set', async () => {
    const h = harness();
    h.redis.keys.set('ub:kill', '1');

    await expect(h.worker.run(NOW)).resolves.toMatchObject({
      ended: 0,
      banned: 0,
    });

    expectNoAction(h);
  });

  it('does nothing when the kill switch cannot be read', async () => {
    const h = harness();
    h.redis.exists = async () => {
      throw new Error('redis down');
    };

    await h.worker.run(NOW);

    expectNoAction(h);
  });

  it('does nothing when Redis does not answer', async () => {
    const h = harness();
    h.redis.exists = () => new Promise<number>(() => {});

    const running = h.worker.run(NOW);
    await jest.advanceTimersByTimeAsync(3_000);
    await running;

    expectNoAction(h);
  });

  it('stops as soon as the switch is set during a run', async () => {
    const h = harness();
    h.db.beforeNext('outboxEvent.create', () =>
      h.redis.keys.set('ub:kill', '1')
    );

    await h.worker.run(NOW);

    expect(banned(h)).toEqual(['u2']);
    expect(freed(h)).toEqual(['u2']);
  });

  it('does nothing when a database grant is missing, and says which', async () => {
    const h = harness({ missing: ['UPDATE on TrialGrant'] });

    await h.worker.run(NOW);

    expectNoAction(h);
    expect(h.logs.join()).toContain('UPDATE on TrialGrant');
  });
});

describe('automatic actions: left to Admin', () => {
  it('acts on nobody when one account pays', async () => {
    const h = harness({ subscriptions: [{ userId: 'u1' }] });

    await h.worker.run(NOW);

    expectNoAction(h);
  });

  it('acts on nobody while one account has a slip in review', async () => {
    const h = harness({
      slips: [{ userId: 'u1', status: 'PENDING_REVIEW' }],
    });

    await h.worker.run(NOW);

    expectNoAction(h);
  });

  it('reads the exemptions again before it acts', async () => {
    const h = harness();
    // after the cluster was judged, one account starts to pay
    h.db.beforeNext('userBanCase.findMany', () =>
      h.db.rows('subscription').push({ userId: 'u1' })
    );

    await h.worker.run(NOW);

    expectNoAction(h);
  });

  it('keeps a finding that was recorded as exempt exempt', async () => {
    const h = harness({
      alerts: [
        {
          id: 'old',
          pattern: 'SAMPLE_CODE_CLUSTER',
          status: 'PENDING',
          createdAt: inDays(-0.1),
          description: 'earlier',
          additionalData: {
            memberIds: ['u1', 'u2', 'u3'],
            exemptReasons: ['on an exempt list'],
          },
        },
      ],
    });

    await h.worker.run(NOW);

    expectNoAction(h);
  });

  it('never acts on an account in a dismissed finding', async () => {
    const h = harness({
      codes: [code('u1', 2), code('u2', 1)],
      alerts: [
        {
          id: 'old',
          pattern: 'SAMPLE_CODE_CLUSTER',
          status: 'DISMISSED',
          createdAt: inDays(-0.1),
          description: 'earlier',
          additionalData: { memberIds: ['u1', 'u2'], exemptReasons: [] },
        },
      ],
    });

    await h.worker.run(NOW);

    expectNoAction(h);
  });

  it('never acts on an account an Admin has ended or restored', async () => {
    const h = harness({
      codes: [code('u1', 2), code('u2', 1)],
      adminIds: ['u2'],
    });

    await h.worker.run(NOW);

    expectNoAction(h);
  });

  it('never acts on an account that was banned before', async () => {
    const h = harness({
      cases: [
        {
          id: 'case-old',
          userId: 'u2',
          status: 'UNBANNED',
          trigger: 'MANUAL_ADMIN',
          ruleIds: [],
          bannedAt: inDays(-30),
        },
      ],
    });

    await h.worker.run(NOW);

    expect(banned(h)).toEqual(['u3']);
    expect(freed(h)).toEqual(['u3']);
  });

  it('does not touch an account again after an Admin restores it', async () => {
    const codes = [code('u1', 2), code('u2', 1)];
    const h = harness({ codes });
    await h.worker.run(NOW);
    // the Admin restores the sample
    Object.assign(user(h, 'u2'), { tier: 'PRO', trialStatus: 'ACTIVE' });

    await h.worker.run(NOW);

    expect(freed(h)).toEqual([]);
    expect(notices(h)).toEqual(['u2']);
  });
});

describe('automatic actions: the daily limit', () => {
  const cap = (value: string): Row[] => [
    ENFORCE,
    config('trial_abuse.max_actions_per_day', value),
  ];
  const doneEarlier = (hoursAgo: number): Row => ({
    id: 'other',
    pattern: 'SAMPLE_CODE_CLUSTER',
    status: 'PENDING',
    createdAt: inDays(-2),
    description: 'another cluster',
    additionalData: {
      memberIds: ['a', 'b', 'c', 'd', 'e', 'f'],
      exemptReasons: [],
      automatic: ['b', 'c', 'd', 'e', 'f'].map((userId) => ({
        userId,
        action: 'ENDED',
        at: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString(),
      })),
    },
  });

  it('acts on as many as the limit and leaves the rest to Admin for good', async () => {
    const h = harness({ settings: cap('1') });

    await h.worker.run(NOW);

    expect(banned(h)).toEqual(['u2']);
    expect(record(h)).toContainEqual({
      userId: 'u3',
      action: 'LEFT',
      at: NOW.toISOString(),
    });
    expect(finding(h)['description']).toContain(
      'Left to Admin, daily limit reached: u3.'
    );

    const tomorrow = inDays(1.5);
    jest.setSystemTime(tomorrow);
    await h.worker.run(tomorrow);

    expect(banned(h)).toEqual(['u2']);
    expect(freed(h)).toEqual(['u2']);
  });

  it('counts what was done in the last 24 hours', async () => {
    const h = harness({ alerts: [doneEarlier(1)] });

    await h.worker.run(NOW);

    expect(banned(h)).toEqual([]);
    expect(freed(h)).toEqual([]);
  });

  it('forgets what was done before that', async () => {
    const h = harness({ alerts: [doneEarlier(25)] });

    await h.worker.run(NOW);

    expect(banned(h)).toEqual(['u2', 'u3']);
  });

  it('counts the cases of this rule even without a record', async () => {
    const h = harness({
      cases: ['b', 'c', 'd', 'e', 'f'].map((userId) => ({
        id: `case-${userId}`,
        userId,
        status: 'OPEN',
        trigger: 'AUTO_CRITICAL',
        ruleIds: ['UB-TRIAL-003'],
        bannedAt: inDays(-0.1),
      })),
    });

    await h.worker.run(NOW);

    expect(banned(h)).toEqual([]);
    expect(freed(h)).toEqual([]);
  });

  it('does not let the setting raise the limit above five', async () => {
    const h = harness({
      settings: cap('50'),
      alerts: [doneEarlier(1)],
    });

    await h.worker.run(NOW);

    expect(banned(h)).toEqual([]);
  });
});

describe('automatic actions: when a write does not go through', () => {
  it('keeps every condition in the write', async () => {
    const h = harness({ codes: [code('u1', 2), code('u2', 1)] });
    h.db.beforeNext('user.updateMany', () => {
      user(h, 'u2')['role'] = 'SUPPORT';
    });

    await h.worker.run(NOW);

    expect(freed(h)).toEqual([]);
    expect(grant(h, 'u2')['excluded']).toBeNull();
    expect(notices(h)).toEqual([]);
    expect(record(h)).toEqual([]);
  });

  it('leaves no one over the limit for good when an action failed', async () => {
    const h = harness({
      settings: [ENFORCE, config('trial_abuse.max_actions_per_day', '1')],
    });
    h.db.failNext('userBanCase.create');

    await h.worker.run(NOW);

    expect(banned(h)).toEqual([]);
    expect(record(h)).toEqual([]);
  });

  it('leaves the account whole when its ban fails, and tries again', async () => {
    const h = harness();
    // the first ban goes through; the second, of the newest account, does not
    h.db.beforeNext('outboxEvent.create', () =>
      h.db.failNext('userBanCase.create')
    );

    await h.worker.run(NOW);

    expect(banned(h)).toEqual(['u2']);
    expect(freed(h)).toEqual(['u2']);
    expect(user(h, 'u3')).toMatchObject({ tier: 'PRO' });

    await h.worker.run(NOW);

    expect(banned(h)).toEqual(['u2', 'u3']);
    expect(freed(h)).toEqual(['u2', 'u3']);
  });
});
