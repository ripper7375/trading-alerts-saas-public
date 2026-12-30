/**
 * Order T2a: the hourly review of free samples. It only records: a `FraudAlert` per cluster, again
 * only when the cluster gains a member. With the mode off it reads and writes nothing.
 */

import { createUserBanDbFake, type Row } from '../../test/user-ban-db-fake';
import type { PrismaService } from '../prisma/prisma.service';
import type { ResellerProfileStore } from '../user-ban/reseller-profile.store';
import { UserBanConfigService } from '../user-ban/user-ban-config.service';

import type { SampleActionExecutor } from './sample-action.executor';
import { TrialAbuseScheduler } from './trial-abuse.scheduler';
import { TrialAbuseWorker } from './trial-abuse.worker';

const DAY_MS = 86_400_000;
const NOW = new Date('2027-03-10T12:00:00Z');
const daysAgo = (n: number): Date => new Date(NOW.getTime() - n * DAY_MS);

/** A redemption `n` days ago. Two of them share nothing unless a value says so. */
function code(userId: string, n: number, values: Row = {}): Row {
  return {
    id: `code-${userId}`,
    status: 'REDEEMED',
    redeemedByUserId: userId,
    redeemedAt: daysAgo(n),
    redeemerDeviceHash: `secret-device-${userId}`,
    redeemerFpHash: `secret-traits-${userId}`,
    redeemerOsFamily: 'windows',
    redeemerIpHash: `secret-ip-${userId}`,
    redeemerIpPrefixHash: `secret-net-${userId}`,
    ...values,
  };
}

/** Values two accounts on one computer and network would share. */
const SHARED = {
  redeemerFpHash: 'secret-traits-shared',
  redeemerIpHash: 'secret-ip-shared',
  redeemerIpPrefixHash: 'secret-net-shared',
};

const account = (id: string, values: Row = {}): Row => ({
  id,
  email: `${id}@example.com`,
  role: 'USER',
  isAffiliate: false,
  ...values,
});

const config = (key: string, value: string): Row => ({
  id: `cfg-${key}`,
  key,
  value,
});

const SHADOW = config('trial_abuse.mode', 'shadow');

interface Tables {
  codes?: Row[];
  users?: Row[];
  grants?: Row[];
  settings?: Row[];
  subscriptions?: Row[];
  payments?: Row[];
  affiliates?: Row[];
  resellers?: Row[];
  alerts?: Row[];
}

function harness(tables: Tables = {}) {
  const codes = tables.codes ?? [
    code('u1', 20, SHARED),
    code('u2', 18, SHARED),
  ];
  const db = createUserBanDbFake({
    sampleCode: codes,
    user:
      tables.users ??
      codes.map((row) => account(row['redeemedByUserId'] as string)),
    trialGrant:
      tables.grants ??
      codes.map((row) => ({
        userId: row['redeemedByUserId'],
        path: 'sample_code',
        endsAt: new Date((row['redeemedAt'] as Date).getTime() + 7 * DAY_MS),
      })),
    systemConfig: tables.settings ?? [SHADOW],
    subscription: tables.subscriptions ?? [],
    payment: tables.payments ?? [],
    affiliateProfile: tables.affiliates ?? [],
    resellerProfile: tables.resellers ?? [],
    fraudAlert: tables.alerts ?? [],
  });
  const prisma = db.prisma as unknown as PrismaService;
  const resellers = {
    userIdsAmong: async (_client: unknown, ids: string[]) =>
      new Set(
        db
          .rows('resellerProfile')
          .map((row) => row['userId'] as string)
          .filter((id) => ids.includes(id))
      ),
  } as unknown as ResellerProfileStore;
  // shadow and off never reach it: a call here fails the test
  const worker = new TrialAbuseWorker(
    prisma,
    new UserBanConfigService(prisma),
    resellers,
    {} as unknown as SampleActionExecutor
  );
  return { db, worker };
}

type Harness = ReturnType<typeof harness>;
const alerts = (h: Harness): Row[] => h.db.rows('fraudAlert');
const data = (alert: Row): Row => alert['additionalData'] as Row;
const writes = (h: Harness): string[] =>
  h.db.log.filter((entry) =>
    /\.(create|update|updateMany|deleteMany)$/.test(entry)
  );

describe('TrialAbuseWorker: the mode', () => {
  it.each<[string, Row[]]>([
    ['there is no row', []],
    ['it says off', [config('trial_abuse.mode', 'off')]],
    ['it says on', [config('trial_abuse.mode', 'on')]],
    ['it holds nonsense', [config('trial_abuse.mode', 'yes')]],
  ])('reads and writes nothing when %s', async (_label, settings) => {
    const h = harness({ settings });

    await expect(h.worker.run(NOW)).resolves.toEqual({
      mode: 'off',
      clusters: 0,
      recorded: 0,
    });

    expect(h.db.log).toEqual(['systemConfig.findUnique']);
    expect(alerts(h)).toEqual([]);
  });

  it('is off when the mode cannot be read', async () => {
    const h = harness();
    h.db.failNext('systemConfig.findUnique');

    await expect(h.worker.run(NOW)).resolves.toMatchObject({ mode: 'off' });

    expect(h.db.log).toEqual(['systemConfig.findUnique']);
  });
});

describe('TrialAbuseWorker: a finding', () => {
  it('records one alert on the newer account, in words', async () => {
    const h = harness();

    await expect(h.worker.run(NOW)).resolves.toEqual({
      mode: 'shadow',
      clusters: 1,
      recorded: 1,
    });

    expect(alerts(h)).toEqual([
      expect.objectContaining({
        userId: 'u2',
        pattern: 'SAMPLE_CODE_CLUSTER',
        severity: 'MEDIUM',
      }),
    ]);
    expect(alerts(h)[0]!['description']).toBe(
      'Linked free samples, record only. Rule UB-TRIAL-002: would end the newer sample (account u2). ' +
        'Accounts: u1 (sample 18 February 2027), u2 (sample 20 February 2027). ' +
        'Links: u1 and u2: strong, same device characteristics and network.'
    );
    expect(data(alerts(h)[0]!)).toEqual({
      rule: 'UB-TRIAL-002',
      wouldDo: 'end the newer sample (account u2)',
      memberIds: ['u1', 'u2'],
      links: [
        {
          userIds: ['u1', 'u2'],
          strength: 'strong',
          reason: 'same device characteristics and network',
        },
      ],
      notCounted: [],
      exemptReasons: [],
    });
  });

  it('rates three accounts higher', async () => {
    const h = harness({
      codes: [
        code('u1', 20, SHARED),
        code('u2', 18, SHARED),
        code('u3', 16, SHARED),
      ],
    });

    await h.worker.run(NOW);

    expect(alerts(h)[0]).toMatchObject({ userId: 'u3', severity: 'HIGH' });
    // no rule bans this group
    expect(data(alerts(h)[0]!)['rule']).toBeNull();
    expect(alerts(h)[0]!['description']).toContain(
      'No rule: would end the newer samples (accounts u2, u3); Admin decides a ban.'
    );
  });

  it('puts no hash, address or e-mail in the alert', async () => {
    const h = harness({
      codes: [
        code('u1', 20, { ...SHARED, redeemerDeviceHash: 'secret-d' }),
        code('u2', 18, { ...SHARED, redeemerDeviceHash: 'secret-d' }),
        code('u3', 16, { redeemerIpHash: 'secret-ip-shared' }),
      ],
    });

    await h.worker.run(NOW);

    const text = JSON.stringify(alerts(h));
    expect(text).not.toContain('secret');
    expect(text).not.toContain('@');
    expect(data(alerts(h)[0]!)['notCounted']).not.toEqual([]);
  });

  it('changes no user, grant, subscription or ban', async () => {
    const h = harness();

    await h.worker.run(NOW);

    expect(writes(h)).toEqual(['fraudAlert.create']);
  });

  it('looks back 90 days, no further', async () => {
    const h = harness({
      codes: [code('u1', 91, SHARED), code('u2', 5, SHARED)],
    });

    await expect(h.worker.run(NOW)).resolves.toMatchObject({ clusters: 0 });

    expect(alerts(h)).toEqual([]);
  });
});

describe('TrialAbuseWorker: again only when members change', () => {
  it('writes nothing on the next run', async () => {
    const h = harness();

    await h.worker.run(NOW);
    await expect(h.worker.run(NOW)).resolves.toMatchObject({
      clusters: 1,
      recorded: 0,
    });

    expect(alerts(h)).toHaveLength(1);
  });

  it('writes again when an account joins', async () => {
    const h = harness();
    await h.worker.run(NOW);
    h.db.rows('sampleCode').push(code('u3', 1, SHARED));
    h.db.rows('user').push(account('u3'));

    await expect(h.worker.run(NOW)).resolves.toMatchObject({ recorded: 1 });

    expect(data(alerts(h)[1]!)['memberIds']).toEqual(['u1', 'u2', 'u3']);
  });

  it('writes nothing when an account only ages out', async () => {
    const h = harness({
      codes: [
        code('u1', 89, SHARED),
        code('u2', 18, SHARED),
        code('u3', 16, SHARED),
      ],
    });
    await h.worker.run(NOW);

    const later = new Date(NOW.getTime() + 2 * DAY_MS);
    await expect(h.worker.run(later)).resolves.toMatchObject({
      clusters: 1,
      recorded: 0,
    });
  });
});

describe('TrialAbuseWorker: left to Admin', () => {
  const reasonOf = async (tables: Tables): Promise<unknown> => {
    const h = harness(tables);
    await h.worker.run(NOW);
    return data(alerts(h)[0]!)['exemptReasons'];
  };
  const withUser = (values: Row): Tables => ({
    users: [account('u1', values), account('u2')],
  });

  it.each<[string, Tables, string]>([
    ['a subscription', { subscriptions: [{ userId: 'u1' }] }, 'paying account'],
    [
      'a completed payment',
      { payments: [{ userId: 'u1', status: 'COMPLETED' }] },
      'paying account',
    ],
    [
      'a refunded payment',
      { payments: [{ userId: 'u1', status: 'REFUNDED' }] },
      'paying account',
    ],
    ['the admin role', withUser({ role: 'ADMIN' }), 'admin account'],
    [
      'the affiliate flag',
      withUser({ isAffiliate: true }),
      'affiliate account',
    ],
    [
      'an affiliate profile',
      { affiliates: [{ userId: 'u1' }] },
      'affiliate account',
    ],
    [
      'a reseller profile',
      { resellers: [{ userId: 'u1' }] },
      'reseller account',
    ],
    [
      'the link check exempt list',
      {
        settings: [
          SHADOW,
          config('sample_code_link_check_exempt_user_ids', 'u9, u1'),
        ],
      },
      'on an exempt list',
    ],
    [
      'the user-ban allow list',
      {
        settings: [
          SHADOW,
          config(
            'user_ban.allowlist',
            JSON.stringify([
              {
                kind: 'user',
                value: 'u1',
                reason: 'support',
                expiresAt: '2027-03-20T00:00:00Z',
              },
            ])
          ),
        ],
      },
      'on an exempt list',
    ],
  ])('%s', async (_label, tables, reason) => {
    await expect(reasonOf(tables)).resolves.toEqual([reason]);
  });

  it('does not count a payment that never completed', async () => {
    await expect(
      reasonOf({ payments: [{ userId: 'u1', status: 'PENDING' }] })
    ).resolves.toEqual([]);
  });

  it('says in the description that nothing would be done', async () => {
    const h = harness({ subscriptions: [{ userId: 'u1' }] });

    await h.worker.run(NOW);

    expect(alerts(h)[0]!['description']).toContain(
      'Rule UB-TRIAL-002: nothing would be done, Admin review only (paying account).'
    );
  });
});

describe('TrialAbuseWorker: the numbers come from the settings', () => {
  it('uses the window of the succession setting', async () => {
    const codes = [
      code('u1', 60, { redeemerFpHash: 'secret-t' }),
      code('u2', 23, { redeemerFpHash: 'secret-t' }),
    ];

    const narrow = harness({ codes });
    await expect(narrow.worker.run(NOW)).resolves.toMatchObject({
      clusters: 0,
    });

    const wide = harness({
      codes,
      settings: [SHADOW, config('trial_abuse.succession_days', '40')],
    });
    await expect(wide.worker.run(NOW)).resolves.toMatchObject({ clusters: 1 });
  });

  it('uses the cap of the cluster setting', async () => {
    const h = harness({
      codes: [
        code('u1', 20, SHARED),
        code('u2', 18, SHARED),
        code('u3', 16, SHARED),
      ],
      settings: [SHADOW, config('trial_abuse.max_cluster_size', '2')],
    });

    await h.worker.run(NOW);

    expect(data(alerts(h)[0]!)['exemptReasons']).toEqual([
      'more accounts than the limit',
    ]);
  });

  it('falls back to the defaults on a value out of bounds', async () => {
    const h = harness({
      settings: [SHADOW, config('trial_abuse.max_cluster_size', '1')],
    });

    await h.worker.run(NOW);

    expect(data(alerts(h)[0]!)['exemptReasons']).toEqual([]);
  });
});

describe('TrialAbuseScheduler', () => {
  function scheduled(options: { lock?: boolean; fails?: boolean } = {}) {
    const run = jest.fn(async () => {
      if (options.fails) {
        throw Object.assign(new Error('query failed: secret-ip-u1'), {
          name: 'PrismaClientKnownRequestError',
        });
      }
    });
    const acquire = jest.fn(async () => options.lock ?? true);
    const scheduler = new TrialAbuseScheduler(
      { run } as unknown as TrialAbuseWorker,
      { acquire } as unknown as ConstructorParameters<
        typeof TrialAbuseScheduler
      >[1]
    );
    return { scheduler, run, acquire };
  }

  it('does nothing until main-worker.ts enables it', async () => {
    const s = scheduled();

    await s.scheduler.tick();

    expect(s.run).not.toHaveBeenCalled();
  });

  it('runs once an hour under its own lock', async () => {
    const s = scheduled();
    s.scheduler.enable();

    await s.scheduler.tick();

    expect(s.acquire).toHaveBeenCalledWith('sample-review', 3_590_000);
    expect(s.run).toHaveBeenCalledTimes(1);
  });

  it('skips the hour another process has taken', async () => {
    const s = scheduled({ lock: false });
    s.scheduler.enable();

    await s.scheduler.tick();

    expect(s.run).not.toHaveBeenCalled();
  });

  it('survives a failing run and logs the kind of error only', async () => {
    const s = scheduled({ fails: true });
    const logger = (
      s.scheduler as unknown as { logger: { error: (...a: unknown[]) => void } }
    ).logger;
    const error = jest.spyOn(logger, 'error').mockImplementation(() => {});
    s.scheduler.enable();

    await expect(s.scheduler.tick()).resolves.toBeUndefined();
    await s.scheduler.tick();

    expect(s.run).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(error.mock.calls)).toContain(
      'PrismaClientKnownRequestError'
    );
    expect(JSON.stringify(error.mock.calls)).not.toContain('secret');
  });
});
