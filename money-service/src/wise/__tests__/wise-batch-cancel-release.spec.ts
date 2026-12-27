/**
 * Cancelling a Wise batch group must leave its commissions payable again, and
 * must never release a transfer Wise may still pay.
 *
 * Runs the real `cancelBatch` and the real payout selection query against a
 * small in-memory store, so the main assertion is on behaviour (is the
 * commission selected for the next batch?).
 */
import { CommissionAggregatorService } from '../../disbursement/commission-aggregator.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { WiseBatchGroupService } from '../services/wise-batch-group.service';
import type { WiseApiClient } from '../wise-api.client';
import type { WiseConfig } from '../wise.config';

type Row = Record<string, unknown>;

interface Store {
  group: Row;
  batch: Row;
  transactions: Row[];
  transfers: Row[];
  auditLogs: Row[];
}

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([field, expected]) => {
    if (typeof expected !== 'object' || expected === null) {
      return row[field] === expected;
    }
    const filter = expected as { not?: unknown; notIn?: unknown[] };
    if ('notIn' in filter) return !filter.notIn?.includes(row[field]);
    return row[field] !== filter.not;
  });
}

function buildStore(groupStatus: string): Store {
  return {
    group: {
      id: 'wbg-1',
      paymentBatchId: 'batch-1',
      wiseBatchGroupId: 'wise-group-1',
      wiseVersion: 1,
      status: groupStatus,
      cancelledAt: null,
    },
    batch: { id: 'batch-1', status: 'PROCESSING' },
    transactions: [
      {
        id: 'txn-1',
        batchId: 'batch-1',
        commissionId: 'com-1',
        releasedCommissionId: null,
        status: 'PENDING',
      },
    ],
    transfers: [
      {
        id: 'wt-1',
        wiseBatchGroupId: 'wbg-1',
        disbursementTransactionId: 'txn-1',
        currentState: 'incoming_payment_waiting',
        balanceAppliedAt: null,
      },
    ],
    auditLogs: [],
  };
}

function buildPrisma(store: Store): PrismaService {
  const commission = {
    id: 'com-1',
    affiliateProfileId: 'aff-1',
    status: 'APPROVED',
    commissionAmount: 100,
    createdAt: new Date('2026-12-01T00:00:00Z'),
  };
  const patch = (rows: Row[], where: Row, data: Row) => {
    const hit = rows.filter((row) => matches(row, where));
    hit.forEach((row) => Object.assign(row, data));
    return hit;
  };
  const select = (rows: Row[], where: Row) =>
    rows.filter((row) => matches(row, where)).map((row) => ({ ...row }));

  const client = {
    wiseBatchGroup: {
      findUniqueOrThrow: async () => ({ ...store.group }),
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const [row] = patch([store.group], where, data);
        if (!row) throw new Error('no WiseBatchGroup row matches');
        return { ...row };
      },
    },
    wiseTransfer: {
      findMany: async ({ where }: { where: Row }) =>
        select(store.transfers, where),
    },
    disbursementTransaction: {
      findMany: async ({ where }: { where: Row }) =>
        select(store.transactions, where),
      updateMany: async ({ where, data }: { where: Row; data: Row }) => ({
        count: patch(store.transactions, where, data).length,
      }),
    },
    paymentBatch: {
      update: async ({ where, data }: { where: Row; data: Row }) =>
        patch([store.batch], where, data)[0],
    },
    disbursementAuditLog: {
      create: async ({ data }: { data: Row }) => {
        store.auditLogs.push(data);
        return data;
      },
    },
    commission: {
      // `disbursementTransaction: null` = no transaction row points at it
      findMany: async () =>
        store.transactions.some((t) => t['commissionId'] === commission.id)
          ? []
          : [commission],
    },
    $transaction: async <T>(run: (tx: unknown) => Promise<T>) => run(client),
  };

  return client as unknown as PrismaService;
}

/**
 * Wise as documented: the PATCH accepts only COMPLETED or CANCELLED, and the
 * group may still report a cancellation in progress afterwards.
 */
function buildWise(afterCancel: string) {
  const wise = { sent: [] as string[], status: 'COMPLETED', version: 7 };
  const client = {
    request: async (
      _path: string,
      options: {
        method?: string;
        body?: { status?: string; version?: number };
      } = {}
    ) => {
      if (options.method === 'PATCH') {
        const requested = options.body?.status ?? '';
        wise.sent.push(requested);
        if (requested !== 'COMPLETED' && requested !== 'CANCELLED') {
          throw new Error(`Wise rejects status ${requested}`);
        }
        if (options.body?.version !== wise.version) {
          throw new Error('Wise rejects a stale version');
        }
        wise.status = requested === 'CANCELLED' ? afterCancel : requested;
      }
      return {
        id: 'wise-group-1',
        version: wise.version,
        status: wise.status,
      };
    },
  } as unknown as WiseApiClient;

  return { client, wise };
}

function build(groupStatus: string, afterCancel = 'CANCELLED') {
  const store = buildStore(groupStatus);
  const prisma = buildPrisma(store);
  const { client, wise } = buildWise(afterCancel);
  const service = new WiseBatchGroupService(prisma, client, {
    profileId: '1',
  } as WiseConfig);
  const aggregator = new CommissionAggregatorService(prisma, {} as never);
  const payableIds = async () =>
    (await aggregator.getAllPayableAffiliates(50)).flatMap(
      (p) => p.commissionIds
    );
  return { store, wise, service, payableIds };
}

describe('cancelling a Wise batch group', () => {
  it('asks Wise for CANCELLED with the current version', async () => {
    // the stored version (1) is stale: Wise is at 7
    const { service, wise } = build('NEW');

    await service.cancelBatch('wbg-1');

    expect(wise.sent).toEqual(['CANCELLED']);
  });

  it('makes the commissions payable again', async () => {
    const { service, store, payableIds } = build('AWAITING_MANUAL_FUNDING');

    await service.cancelBatch('wbg-1');

    expect(await payableIds()).toEqual(['com-1']);
    expect(store.group['status']).toBe('CANCELLED');
    expect(store.batch['status']).toBe('CANCELLED');
  });

  it('keeps the payout row as history and writes an audit entry', async () => {
    const { service, store } = build('AWAITING_MANUAL_FUNDING');

    await service.cancelBatch('wbg-1');

    expect(store.transactions).toHaveLength(1);
    expect(store.transactions[0]).toMatchObject({
      releasedCommissionId: 'com-1',
      status: 'CANCELLED',
    });
    expect(store.transfers).toHaveLength(1);
    expect(store.auditLogs).toMatchObject([
      { batchId: 'batch-1', action: 'batch.cancelled_released' },
    ]);
  });

  it('keeps commissions locked until Wise confirms, then releases them', async () => {
    const { service, store, wise, payableIds } = build(
      'AWAITING_MANUAL_FUNDING',
      'PROCESSING_CANCEL'
    );

    await service.cancelBatch('wbg-1');

    expect(store.group['status']).toBe('PROCESSING_CANCEL');
    expect(await payableIds()).toEqual([]);

    wise.status = 'CANCELLED';
    await service.cancelBatch('wbg-1');

    expect(await payableIds()).toEqual(['com-1']);
    expect(wise.sent).toEqual(['CANCELLED']);
  });

  it('refuses a funded group and keeps its commissions locked', async () => {
    const { service, wise, payableIds } = build('FUNDED');

    await expect(service.cancelBatch('wbg-1')).rejects.toMatchObject({
      status: 409,
    });

    expect(wise.sent).toEqual([]);
    expect(await payableIds()).toEqual([]);
  });

  it.each([
    'incoming_payment_initiated',
    'processing',
    'outgoing_payment_sent',
    'bounced_back',
    'unknown',
  ])('refuses a group with a transfer in state %s', async (state) => {
    const { service, store, wise, payableIds } = build(
      'AWAITING_MANUAL_FUNDING'
    );
    store.transfers[0]!['currentState'] = state;

    await expect(service.cancelBatch('wbg-1')).rejects.toMatchObject({
      status: 409,
    });

    expect(wise.sent).toEqual([]);
    expect(await payableIds()).toEqual([]);
  });

  it('never releases a transfer that moved while Wise was cancelling', async () => {
    const { service, store, wise, payableIds } = build(
      'AWAITING_MANUAL_FUNDING',
      'PROCESSING_CANCEL'
    );
    await service.cancelBatch('wbg-1');
    store.transfers[0]!['currentState'] = 'processing';
    wise.status = 'CANCELLED';

    await service.cancelBatch('wbg-1');

    expect(await payableIds()).toEqual([]);
    expect(store.batch['status']).toBe('PROCESSING');
  });

  it('refuses to mark a cancelled group as funded', async () => {
    const { service, store } = build('CANCELLED');

    await expect(
      service.markFunded('wbg-1', { fundedAt: new Date() })
    ).rejects.toMatchObject({ status: 409 });

    expect(store.group['status']).toBe('CANCELLED');
  });
});
