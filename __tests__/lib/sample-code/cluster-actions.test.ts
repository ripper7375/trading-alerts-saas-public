/**
 * @jest-environment node
 */

/**
 * Admin ends or restores one free sample from a cluster finding (order T2b). The database is an
 * in-memory fake that really applies the `where` of every write and rolls a transaction back, so
 * a refusal is checked by what the rows hold afterwards.
 */

import { readFileSync } from 'fs';
import { join } from 'path';

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

interface Tables {
  user: Row[];
  trialGrant: Row[];
  subscription: Row[];
  payment: Row[];
  affiliateProfile: Row[];
  resellerProfile: Row[];
  systemConfig: Row[];
  transferOrder: Row[];
  userPreferences: Row[];
  sampleCode: Row[];
  fraudAlert: Row[];
  notification: Row[];
  resellerAuditLog: Row[];
}

function matches(row: Row, where: Where = {}): boolean {
  return Object.entries(where).every(([key, condition]) => {
    const value = row[key] ?? null;
    if (condition === null) return value === null;
    if (typeof condition !== 'object' || condition instanceof Date) {
      return value === condition;
    }
    const c = condition as { in?: unknown[]; gt?: Date };
    if (c.in) return c.in.includes(value);
    if (c.gt) return value instanceof Date && value > c.gt;
    throw new Error(`unsupported condition on ${key}`);
  });
}

let tables: Tables;
/** Runs just before the next write to `User`, to change a row behind the reader's back. */
let beforeUserWrite: (() => void) | null = null;
let auditFails = false;

function delegate(name: keyof Tables) {
  const rows = (): Row[] => tables[name];
  return {
    findUnique: async ({ where }: { where: Where }) => {
      const row = rows().find((r) => matches(r, where));
      return row ? { ...row } : null;
    },
    findFirst: async ({
      where,
      orderBy,
    }: {
      where?: Where;
      orderBy?: Record<string, 'asc' | 'desc'>;
    }) => {
      const found = rows().filter((r) => matches(r, where));
      if (orderBy) {
        const [[column, direction]] = Object.entries(orderBy) as [
          [string, 'asc' | 'desc'],
        ];
        found.sort(
          (a, b) =>
            (Number(a[column]) - Number(b[column])) *
            (direction === 'asc' ? 1 : -1)
        );
      }
      return found[0] ? { ...found[0] } : null;
    },
    findMany: async ({ where }: { where?: Where } = {}) =>
      rows()
        .filter((r) => matches(r, where))
        .map((r) => ({ ...r })),
    updateMany: async ({ where, data }: { where: Where; data: Row }) => {
      if (name === 'user' && beforeUserWrite) {
        beforeUserWrite();
        beforeUserWrite = null;
      }
      const found = rows().filter((r) => matches(r, where));
      found.forEach((r) => Object.assign(r, data));
      return { count: found.length };
    },
    create: async ({ data }: { data: Row }) => {
      if (name === 'resellerAuditLog' && auditFails) throw new Error('down');
      const row = { createdAt: new Date(Date.now() + rows().length), ...data };
      rows().push(row);
      return row;
    },
  };
}

const client = () => ({
  $queryRaw: jest.fn(async () => []),
  user: delegate('user'),
  trialGrant: delegate('trialGrant'),
  subscription: delegate('subscription'),
  payment: delegate('payment'),
  affiliateProfile: delegate('affiliateProfile'),
  resellerProfile: delegate('resellerProfile'),
  systemConfig: delegate('systemConfig'),
  transferOrder: delegate('transferOrder'),
  userPreferences: delegate('userPreferences'),
  sampleCode: delegate('sampleCode'),
  fraudAlert: delegate('fraudAlert'),
  notification: delegate('notification'),
  resellerAuditLog: delegate('resellerAuditLog'),
});

const mockPrisma = {
  ...client(),
  $transaction: async <T>(work: (tx: unknown) => Promise<T>): Promise<T> => {
    const before = structuredClone(tables);
    try {
      return await work(client());
    } catch (error) {
      tables = before;
      throw error;
    }
  },
};

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  get prisma() {
    return mockPrisma;
  },
}));
// the shared admin helpers import the session, which builds the auth adapter on load
jest.mock('@/lib/auth/session', () => ({
  __esModule: true,
  requireAdmin: jest.fn(),
}));

import {
  SAMPLE_PAID_STATUSES,
  endMemberSample,
  readSampleCluster,
  restoreMemberSample,
} from '@/lib/sample-code/cluster-actions';
import { END_SCENARIOS } from '../../../operation-service/test/end-refusal-scenarios';

const DAY = 86_400_000;
const NOW = new Date('2026-12-30T12:00:00.000Z');
const ENDS = new Date('2027-01-03T08:00:00.000Z');
const REASON = 'second free period for one person';

const user = (id: string, over: Row = {}): Row => ({
  id,
  email: `${id}@example.com`,
  name: id,
  role: 'USER',
  isAffiliate: false,
  deletedAt: null,
  tier: 'PRO',
  trialStatus: 'ACTIVE',
  trialEndDate: ENDS,
  ...over,
});

const grant = (userId: string, over: Row = {}): Row => ({
  userId,
  path: 'sample_code',
  startedAt: new Date(ENDS.getTime() - 7 * DAY),
  endsAt: ENDS,
  excluded: null,
  ...over,
});

const code = (userId: string, daysAgo: number): Row => ({
  redeemedByUserId: userId,
  redeemedAt: new Date(NOW.getTime() - daysAgo * DAY),
  redeemerIpHash: 'IPHASH-SECRET',
  redeemerDeviceHash: 'DEVICEHASH-SECRET',
  redeemerFpHash: 'FPHASH-SECRET',
});

beforeEach(() => {
  beforeUserWrite = null;
  auditFails = false;
  tables = {
    user: [user('first'), user('second'), user('third'), user('outsider')],
    trialGrant: [
      grant('first'),
      grant('second'),
      grant('third'),
      grant('outsider'),
    ],
    subscription: [],
    payment: [],
    affiliateProfile: [],
    resellerProfile: [],
    systemConfig: [],
    transferOrder: [],
    userPreferences: [],
    sampleCode: [code('first', 5), code('second', 4), code('third', 3)],
    fraudAlert: [
      {
        id: 'alert-1',
        pattern: 'SAMPLE_CODE_CLUSTER',
        additionalData: {
          memberIds: ['first', 'second', 'third'],
          exemptReasons: [],
        },
      },
      { id: 'alert-2', pattern: 'SAMPLE_CODE_IP_VELOCITY', additionalData: {} },
    ],
    notification: [],
    resellerAuditLog: [],
  };
});

const act = (userId = 'second', alertId = 'alert-1') => ({
  alertId,
  userId,
  reason: REASON,
  adminId: 'admin-1',
  ipAddress: '203.0.113.9',
});

const end = (userId?: string, alertId?: string) =>
  endMemberSample(act(userId, alertId), NOW);
const restore = (userId?: string, at = NOW) =>
  restoreMemberSample(act(userId), at);

const rowOf = (table: keyof Tables, id: string, column = 'id'): Row =>
  tables[table].find((r) => r[column] === id) as Row;
const userRow = (id = 'second') => rowOf('user', id);
const grantRow = (id = 'second') => rowOf('trialGrant', id, 'userId');

/** The refusal came back and no row changed. */
async function refused(
  action: () => Promise<unknown>,
  refusal: string
): Promise<void> {
  const before = structuredClone(tables);
  await expect(action()).rejects.toMatchObject({ code: refusal });
  expect(tables).toEqual(before);
}

describe('endMemberSample', () => {
  it('puts the account on Free, marks the grant and leaves its dates', async () => {
    await end();

    expect(userRow()).toMatchObject({
      tier: 'FREE',
      trialStatus: 'EXPIRED',
      trialEndDate: ENDS,
    });
    expect(grantRow()).toEqual(grant('second', { excluded: 'duplicate' }));
    expect(userRow('first').tier).toBe('PRO');
    expect(userRow('third').tier).toBe('PRO');
  });

  it('writes one in-app notice and one audit row', async () => {
    await end();

    expect(tables.notification).toEqual([
      expect.objectContaining({
        userId: 'second',
        type: 'SUBSCRIPTION',
        title: 'Free PRO sample ended',
        body: 'One free PRO period is available per person, so this additional sample has ended and your account is on the Free plan. If you think this is a mistake, contact support.',
        link: '/settings/help',
      }),
    ]);
    expect(tables.resellerAuditLog).toEqual([
      expect.objectContaining({
        resellerId: null,
        actorId: 'admin-1',
        actorRole: 'ADMIN',
        action: 'SAMPLE_TRIAL_ENDED',
        entityType: 'User',
        entityId: 'second',
        ipAddress: '203.0.113.9',
        metadata: { alertId: 'alert-1', reason: REASON, marked: true },
      }),
    ]);
  });

  it('keeps a code out of the stored reason', async () => {
    await endMemberSample(
      { ...act(), reason: 'used FREE-TON-ABCDEFGHJK twice' },
      NOW
    );

    expect(JSON.stringify(tables.resellerAuditLog)).not.toContain('ABCDEFGHJK');
  });

  it("writes the notice in the account's saved language", async () => {
    tables.userPreferences.push({
      userId: 'second',
      preferences: { language: 'th' },
    });

    await end();

    expect(tables.notification[0]?.['title']).toBe(
      'สิทธิ์ทดลอง PRO ฟรีสิ้นสุดแล้ว'
    );
  });

  it('keeps a mark the grant already had', async () => {
    grantRow()['excluded'] = 'tester';

    await end();

    expect(grantRow()['excluded']).toBe('tester');
    expect(tables.resellerAuditLog[0]?.['metadata']).toMatchObject({
      marked: false,
    });
  });

  it('changes nothing on a second press', async () => {
    await end();

    await refused(() => end(), 'SAMPLE_NOT_RUNNING');
    expect(tables.notification).toHaveLength(1);
  });

  it('commits nothing when the audit row cannot be written', async () => {
    auditFails = true;
    const before = structuredClone(tables);

    await expect(end()).rejects.toThrow('down');

    expect(tables).toEqual(before);
  });

  it('keeps every condition in the write', async () => {
    // the account changes after it was read
    beforeUserWrite = () => {
      userRow()['role'] = 'ADMIN';
    };

    await expect(end()).rejects.toMatchObject({ code: 'SAMPLE_NOT_RUNNING' });
    expect(tables.notification).toEqual([]);
    expect(grantRow()['excluded']).toBeNull();
  });

  it.each([
    ['an alert that does not exist', 'ALERT_NOT_FOUND', 'second', 'nope'],
    ['another kind of alert', 'NOT_A_SAMPLE_CLUSTER', 'second', 'alert-2'],
    ['an account outside the cluster', 'NOT_A_MEMBER', 'outsider', 'alert-1'],
    ['the first redeemer', 'FIRST_MEMBER', 'first', 'alert-1'],
  ])('refuses %s', async (_case, refusal, userId, alertId) => {
    await refused(() => end(userId, alertId), refusal);
  });

  const future = new Date(NOW.getTime() + DAY).toISOString();

  it.each<[string, () => void]>([
    [
      'a member has a subscription since the finding',
      () => tables.subscription.push({ userId: 'third' }),
    ],
    [
      'a member has a completed payment',
      () => tables.payment.push({ userId: 'first', status: 'COMPLETED' }),
    ],
    [
      'a member was refunded',
      () => tables.payment.push({ userId: 'second', status: 'REFUNDED' }),
    ],
    [
      'a member is an admin',
      () => {
        userRow('third')['role'] = 'ADMIN';
      },
    ],
    [
      'a member is flagged affiliate',
      () => {
        userRow('third')['isAffiliate'] = true;
      },
    ],
    [
      'a member has an affiliate profile',
      () => tables.affiliateProfile.push({ userId: 'first' }),
    ],
    [
      'a member is a reseller',
      () => tables.resellerProfile.push({ userId: 'third' }),
    ],
    [
      'a member is on the link check exempt list',
      () =>
        tables.systemConfig.push({
          key: 'sample_code_link_check_exempt_user_ids',
          value: 'someone, third',
        }),
    ],
    [
      'a member is on the ban allow-list',
      () =>
        tables.systemConfig.push({
          key: 'user_ban.allowlist',
          value: JSON.stringify([
            { kind: 'user', value: 'third', reason: 'qa', expiresAt: future },
          ]),
        }),
    ],
    [
      'the cluster is over the limit',
      () =>
        tables.systemConfig.push({
          key: 'trial_abuse.max_cluster_size',
          value: '2',
        }),
    ],
    [
      'a member account is gone',
      () => {
        tables.user = tables.user.filter((u) => u['id'] !== 'third');
      },
    ],
    [
      'the finding itself was exempt',
      () => {
        (rowOf('fraudAlert', 'alert-1')['additionalData'] as Row)[
          'exemptReasons'
        ] = ['on an exempt list'];
      },
    ],
  ])('refuses the whole cluster when %s', async (_case, arrange) => {
    arrange();

    await refused(() => end(), 'CLUSTER_EXEMPT');
  });

  it('ignores an allow-list entry that has run out and a failed payment', async () => {
    tables.payment.push({ userId: 'first', status: 'FAILED' });
    tables.systemConfig.push({
      key: 'user_ban.allowlist',
      value: JSON.stringify([
        {
          kind: 'user',
          value: 'second',
          reason: 'qa',
          expiresAt: new Date(NOW.getTime() - DAY).toISOString(),
        },
      ]),
    });

    await end();

    expect(userRow().tier).toBe('FREE');
  });

  it('refuses a staff account', async () => {
    userRow()['role'] = 'SUPPORT';

    await refused(() => end(), 'STAFF_ACCOUNT');
  });

  it('refuses while a transfer slip is in review', async () => {
    tables.transferOrder.push({ userId: 'second', status: 'PENDING_REVIEW' });

    await refused(() => end(), 'SLIP_IN_REVIEW');
  });

  it.each<[string, () => void]>([
    [
      'ran out',
      () => {
        grantRow()['endsAt'] = new Date(NOW.getTime() - DAY);
      },
    ],
    [
      'already expired',
      () => Object.assign(userRow(), { tier: 'FREE', trialStatus: 'EXPIRED' }),
    ],
    [
      'is a card trial',
      () => {
        grantRow()['path'] = 'card';
      },
    ],
    [
      'does not exist',
      () => {
        tables.trialGrant = [];
      },
    ],
  ])('refuses a sample that %s', async (_case, arrange) => {
    arrange();

    await refused(() => end(), 'SAMPLE_NOT_RUNNING');
  });
});

describe('restoreMemberSample', () => {
  it('gives back the rest of the same period', async () => {
    await end();

    await restore();

    expect(userRow()).toMatchObject({
      tier: 'PRO',
      trialStatus: 'ACTIVE',
      trialEndDate: ENDS,
    });
    expect(grantRow()).toEqual(grant('second'));
    expect(tables.notification[1]).toMatchObject({
      title: 'Free PRO sample restored',
      body: expect.stringMatching(
        /^Your free PRO sample is active again until .*2027\.$/
      ),
      link: '/settings/billing',
    });
    expect(tables.resellerAuditLog[1]).toMatchObject({
      action: 'SAMPLE_TRIAL_RESTORED',
      actorId: 'admin-1',
      entityId: 'second',
      metadata: { alertId: 'alert-1', reason: REASON },
    });
  });

  it('keeps a mark that ending did not set', async () => {
    grantRow()['excluded'] = 'duplicate';
    await end();

    await restore();

    expect(grantRow()['excluded']).toBe('duplicate');
  });

  it('can end and restore again', async () => {
    await end();
    await restore();
    await end();

    await restore();

    expect(userRow().tier).toBe('PRO');
  });

  it('refuses a sample that expired by itself', async () => {
    Object.assign(userRow(), { tier: 'FREE', trialStatus: 'EXPIRED' });

    await refused(() => restore(), 'NOT_ENDED_HERE');
  });

  it('refuses a second press', async () => {
    await end();
    await restore();

    await refused(() => restore(), 'NOT_ENDED_HERE');
  });

  it('refuses after the original end date', async () => {
    await end();

    await refused(
      () => restore('second', new Date(ENDS.getTime() + 1)),
      'SAMPLE_PERIOD_OVER'
    );
  });

  it('refuses an account that pays now', async () => {
    await end();
    tables.subscription.push({ userId: 'second' });

    await refused(() => restore(), 'PAYING_ACCOUNT');
  });

  it('refuses an account that is staff now', async () => {
    await end();
    userRow()['role'] = 'ADMIN';

    await refused(() => restore(), 'STAFF_ACCOUNT');
  });

  it('still restores when another member started paying', async () => {
    await end();
    tables.subscription.push({ userId: 'third' });

    await restore();

    expect(userRow().tier).toBe('PRO');
  });

  it('refuses an account outside the cluster', async () => {
    await refused(() => restore('outsider'), 'NOT_A_MEMBER');
  });
});

describe('readSampleCluster', () => {
  it('lists the members, oldest first, with what may be done', async () => {
    await end('third');

    const cluster = await readSampleCluster('alert-1', NOW);

    expect(cluster.exemptReasons).toEqual([]);
    expect(cluster.members).toEqual([
      expect.objectContaining({
        userId: 'first',
        email: 'first@example.com',
        state: 'RUNNING',
        first: true,
        canEnd: false,
        canRestore: false,
      }),
      expect.objectContaining({
        userId: 'second',
        redeemedAt: new Date(NOW.getTime() - 4 * DAY).toISOString(),
        endsAt: ENDS.toISOString(),
        state: 'RUNNING',
        first: false,
        canEnd: true,
        canRestore: false,
      }),
      expect.objectContaining({
        userId: 'third',
        state: 'ENDED',
        canEnd: false,
        canRestore: true,
      }),
    ]);
  });

  it('offers no end in an exempt cluster and says why', async () => {
    tables.subscription.push({ userId: 'first' });

    const cluster = await readSampleCluster('alert-1', NOW);

    expect(cluster.exemptReasons).toEqual(['paying account']);
    expect(cluster.members.map((m) => m.canEnd)).toEqual([false, false, false]);
  });

  it('offers no end while a slip is in review', async () => {
    tables.transferOrder.push({ userId: 'second', status: 'PENDING_REVIEW' });

    const cluster = await readSampleCluster('alert-1', NOW);

    expect(cluster.members[1]).toMatchObject({
      canEnd: false,
      blocker: 'slip in review',
    });
  });

  it('carries no hash and no address', async () => {
    const cluster = await readSampleCluster('alert-1', NOW);

    expect(JSON.stringify(cluster)).not.toMatch(/SECRET|Hash/);
  });

  it('refuses another kind of alert', async () => {
    await expect(readSampleCluster('alert-2', NOW)).rejects.toMatchObject({
      code: 'NOT_A_SAMPLE_CLUSTER',
    });
  });
});

describe('agreement with the finding', () => {
  const source = (file: string) =>
    readFileSync(
      join(process.cwd(), 'operation-service/src/trial-abuse', file),
      'utf8'
    );

  it('counts the same payments as paying', () => {
    const list = SAMPLE_PAID_STATUSES.map((s) => `'${s}'`).join(', ');

    expect(source('trial-abuse.worker.ts')).toContain(
      `const PAID_STATUSES = [${list}];`
    );
  });
});

describe('the refusals shared with the review job (order T2c)', () => {
  it.each(END_SCENARIOS.map((s) => [s.name, s] as const))(
    '%s',
    async (_name, scenario) => {
      const id = scenario.first ? 'first' : 'second';
      const inDays = (n: number): Date => new Date(NOW.getTime() + n * DAY);
      if (scenario.exempt) tables.subscription.push({ userId: 'third' });
      if (scenario.slip) {
        tables.transferOrder.push({ userId: id, status: 'PENDING_REVIEW' });
      }
      Object.assign(userRow(id), {
        ...(scenario.role && { role: scenario.role }),
        ...(scenario.tier && { tier: scenario.tier }),
        ...(scenario.trialStatus && { trialStatus: scenario.trialStatus }),
        ...(scenario.trialEndsInDays !== undefined && {
          trialEndDate:
            scenario.trialEndsInDays === null
              ? null
              : inDays(scenario.trialEndsInDays),
        }),
      });
      if (scenario.grant === null) {
        tables.trialGrant = tables.trialGrant.filter((g) => g['userId'] !== id);
      } else if (scenario.grant) {
        const { path, endsInDays } = scenario.grant;
        Object.assign(grantRow(id), {
          ...(path && { path }),
          ...(endsInDays !== undefined && { endsAt: inDays(endsInDays) }),
        });
      }

      if (scenario.refusal) {
        await refused(() => end(id), scenario.refusal);
      } else {
        await end(id);
        expect(userRow(id).tier).toBe('FREE');
      }
    }
  );
});

describe('a sample the review job ended (order T2c)', () => {
  const at = new Date(NOW.getTime() - 3_600_000).toISOString();
  const data = (id = 'alert-1'): Row =>
    rowOf('fraudAlert', id)['additionalData'] as Row;

  /** What the job leaves behind: the account, the grant and its record. */
  function endedByTheJob(marked = true): void {
    Object.assign(userRow(), { tier: 'FREE', trialStatus: 'EXPIRED' });
    grantRow()['excluded'] = 'duplicate';
    data()['automatic'] = [{ userId: 'second', action: 'ENDED', at, marked }];
  }
  const member = async (userId = 'second') =>
    (await readSampleCluster('alert-1', NOW)).members.find(
      (m) => m.userId === userId
    );

  it('is listed as ended automatically, to be restored', async () => {
    endedByTheJob();

    await expect(member()).resolves.toMatchObject({
      state: 'ENDED',
      endedAutomatically: true,
      suspendedAutomatically: false,
      canRestore: true,
    });
  });

  it('is restored, and the mark the job set is cleared', async () => {
    endedByTheJob();

    await restore();

    expect(userRow()).toMatchObject({ tier: 'PRO', trialStatus: 'ACTIVE' });
    expect(grantRow()['excluded']).toBeNull();
  });

  it('keeps a mark the job did not set', async () => {
    endedByTheJob(false);

    await restore();

    expect(grantRow()['excluded']).toBe('duplicate');
  });

  it('is known from another finding of the same accounts', async () => {
    endedByTheJob();
    tables.fraudAlert.push({
      id: 'alert-3',
      pattern: 'SAMPLE_CODE_CLUSTER',
      additionalData: structuredClone(data()),
    });
    delete data()['automatic'];

    await restore();

    expect(userRow().tier).toBe('PRO');
  });

  it('is an ordinary Admin end after an Admin restores and ends it', async () => {
    endedByTheJob();
    await restore();

    await end();

    await expect(member()).resolves.toMatchObject({
      state: 'ENDED',
      endedAutomatically: false,
    });
  });

  it('is not restorable again once restored', async () => {
    endedByTheJob();
    await restore();
    // the sample later runs out by itself
    Object.assign(userRow(), { tier: 'FREE', trialStatus: 'EXPIRED' });

    await refused(() => restore(), 'NOT_ENDED_HERE');
  });

  it('says which accounts were suspended automatically', async () => {
    data()['automatic'] = [{ userId: 'third', action: 'BANNED', at }];

    await expect(member('third')).resolves.toMatchObject({
      state: 'RUNNING',
      suspendedAutomatically: true,
    });
  });

  it('takes an account left to Admin as not ended', async () => {
    Object.assign(userRow(), { tier: 'FREE', trialStatus: 'EXPIRED' });
    data()['automatic'] = [{ userId: 'second', action: 'LEFT', at }];

    await expect(member()).resolves.toMatchObject({
      state: 'OVER',
      endedAutomatically: false,
    });
  });
});
