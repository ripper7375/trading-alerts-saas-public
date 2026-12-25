/**
 * @jest-environment node
 */

/**
 * Claim on redeem: the notice to a buyer whose registered code was cancelled or expired, and the
 * admin's daily digest. Prisma is a small in-memory stand-in.
 */

type Code = {
  id: string;
  code: string;
  status: string;
  claimedByUserId: string | null;
  claimClosedNotifiedAt: Date | null;
  reseller: { partnerHandle: string };
};

let codes: Code[] = [];
let events: Array<Record<string, unknown>> = [];
let settlements: Array<{ status: string; cutoffBatchDate: Date | null }> = [];

const mockSettings = jest.fn();

const matches = (row: Code, where: Record<string, unknown>): boolean => {
  if (where['id'] !== undefined && row.id !== where['id']) return false;
  const status = (where['status'] as { in: string[] } | undefined)?.in;
  if (status && !status.includes(row.status)) return false;
  if (where['claimedByUserId'] && row.claimedByUserId === null) return false;
  if (
    where['claimClosedNotifiedAt'] === null &&
    row.claimClosedNotifiedAt !== null
  ) {
    return false;
  }
  return true;
};

const resellerCode = {
  findMany: jest.fn(async ({ where }: { where: Record<string, unknown> }) =>
    codes.filter((c) => matches(c, where))
  ),
  count: jest.fn(
    async ({ where }: { where: Record<string, unknown> }) =>
      codes.filter((c) => matches(c, where)).length
  ),
  updateMany: jest.fn(
    async ({
      where,
      data,
    }: {
      where: Record<string, unknown>;
      data: Partial<Code>;
    }) => {
      const found = codes.filter((c) => matches(c, where));
      found.forEach((c) => Object.assign(c, data));
      return { count: found.length };
    }
  ),
};
const outboxEvent = {
  create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
    events.push(data);
  }),
};

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    // getters: the mock is built while the imports run, before the consts exist
    get resellerCode() {
      return resellerCode;
    },
    get outboxEvent() {
      return outboxEvent;
    },
    resellerSettlement: {
      // understands the OR of { status, cutoffBatchDate: { not: null } }
      count: jest.fn(
        async ({ where }: { where: { OR: Array<Record<string, unknown>> } }) =>
          settlements.filter((s) =>
            where.OR.some(
              (w) =>
                w['status'] === s.status &&
                (w['cutoffBatchDate'] === undefined ||
                  s.cutoffBatchDate !== null)
            )
          ).length
      ),
    },
    user: {
      findMany: jest.fn(async () => [{ id: 'admin-1' }, { id: 'admin-2' }]),
    },
    $transaction: jest.fn(async (run: (tx: unknown) => Promise<unknown>) =>
      run({ resellerCode, outboxEvent })
    ),
  },
}));
jest.mock('@/lib/reseller/config', () => ({
  getResellerSettings: () => mockSettings(),
}));

import {
  notifyClosedClaims,
  queueAdminDigest,
} from '@/lib/reseller/claim-jobs';

const code = (over: Partial<Code> = {}): Code => ({
  id: 'code-1',
  code: 'DAVIN-TON-ABCDEFGHJK',
  status: 'EXPIRED',
  claimedByUserId: 'buyer-1',
  claimClosedNotifiedAt: null,
  reseller: { partnerHandle: 'TON' },
  ...over,
});

const settings = (claim: boolean, enabled = true) => ({
  effectiveEnabled: enabled,
  settings: { claimEnabled: { value: claim } },
});

beforeEach(() => {
  jest.clearAllMocks();
  codes = [];
  events = [];
  settlements = [];
  mockSettings.mockResolvedValue(settings(true));
});

describe('notifyClosedClaims', () => {
  it('tells the buyer of a cancelled or expired registered code once', async () => {
    codes = [
      code(),
      code({ id: 'code-2', status: 'REVOKED', claimedByUserId: 'buyer-2' }),
      code({ id: 'code-3', status: 'PENDING_PAYMENT' }),
      code({ id: 'code-4', claimedByUserId: null }),
    ];

    expect(await notifyClosedClaims()).toEqual({ notified: 2 });
    expect(await notifyClosedClaims()).toEqual({ notified: 0 });

    expect(events).toHaveLength(2);
    expect(events[0]).toEqual({
      aggregateType: 'User',
      aggregateId: 'buyer-1',
      eventType: 'RESELLER_CLAIM_CLOSED',
      payload: { codeLast4: 'GHJK', partnerHandle: 'TON' },
    });
    expect(JSON.stringify(events)).not.toContain('DAVIN-');
  });

  it('queues nothing when another run marked the code first', async () => {
    codes = [code()];
    resellerCode.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await notifyClosedClaims()).toEqual({ notified: 0 });
    expect(events).toHaveLength(0);
  });
});

describe('queueAdminDigest', () => {
  const submitted = (status: string, batch: Date | null = new Date()) => ({
    status,
    cutoffBatchDate: batch,
  });

  it('sends each admin the two counts', async () => {
    settlements = [
      submitted('PENDING_VERIFICATION'),
      submitted('PENDING_VERIFICATION'),
      submitted('NEEDS_REVIEW', null),
      // a card checkout opened and not paid: nothing to verify
      submitted('PENDING_VERIFICATION', null),
      submitted('CONFIRMED'),
    ];
    codes = [
      code({ status: 'PENDING_PAYMENT' }),
      code({ id: 'code-2', status: 'ACTIVE' }),
      code({ id: 'code-3', status: 'REDEEMED' }),
    ];

    expect(await queueAdminDigest()).toEqual({ queued: 2 });
    expect(events.map((e) => e['aggregateId'])).toEqual(['admin-1', 'admin-2']);
    expect(events[0]).toMatchObject({
      eventType: 'RESELLER_ADMIN_QUEUE',
      payload: { pendingPayments: 3, waitingBuyers: 2 },
    });
  });

  it('queues nothing when both counts are 0', async () => {
    expect(await queueAdminDigest()).toEqual({ queued: 0 });
    expect(events).toHaveLength(0);
  });

  it.each([
    ['the claim switch is off', settings(false)],
    ['the program is off', settings(true, false)],
  ])('queues nothing while %s', async (_label, value) => {
    settlements = [
      { status: 'PENDING_VERIFICATION', cutoffBatchDate: new Date() },
    ];
    mockSettings.mockResolvedValue(value);
    expect(await queueAdminDigest()).toEqual({ queued: 0 });
    expect(events).toHaveLength(0);
  });
});
