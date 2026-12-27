/**
 * Cancelling a reseller payout batch at Wise. No database: a one-batch stand-in for Prisma and for
 * the Wise batch-group endpoint.
 *
 * Wise's API reference (batch group update / get, 2026Q4): a PATCH accepts `status` `COMPLETED` or
 * `CANCELLED` only; `MARKED_FOR_CANCELLATION` and `PROCESSING_CANCEL` are states a group reports
 * while its transfers are still being cancelled.
 */

import type { PrismaService } from '../../prisma/prisma.service';
import { WiseApiError, type WiseApiClient } from '../../wise/wise-api.client';
import type { WiseQuoteService } from '../../wise/services/wise-quote.service';
import type { WiseConfig } from '../../wise/wise.config';

import { ResellerWiseBatchService } from './reseller-wise-batch.service';
import type { ResellerWiseTransferService } from './reseller-wise-transfer.service';

const ACCEPTED_REQUEST_STATUSES = ['COMPLETED', 'CANCELLED'];

function setup(wiseStateAfterCancel: string | undefined) {
  const batch = {
    id: 'batch-1',
    batchNumber: 'RSL-2026-12',
    periodKey: '2026-12',
    method: 'WISE',
    status: 'AWAITING_MANUAL_FUNDING',
    wiseBatchGroupId: 'group-1',
    wiseVersion: 3,
    payInDetails: null,
    totalUsd: '20.00',
    itemCount: 1,
    fundedAt: null,
    completedAt: new Date(),
    cancelledAt: null as Date | null,
    createdAt: new Date(),
  };
  const item = {
    id: 'item-1',
    resellerId: 'reseller-1',
    amountUsd: '20.00',
    claimIds: ['claim-1'],
    status: 'PENDING',
    failureReason: null as string | null,
    payoutReference: null,
    paidAt: null,
    transfer: {
      wiseTransferId: '1001',
      customerTransactionId: 'uuid-1',
      currentState: 'incoming_payment_waiting',
      paidAppliedAt: null,
      targetCurrency: 'THB',
      targetValue: '720',
      feeAmount: '0.5',
      hasActiveIssues: false,
      payoutFailureCode: null,
    },
  };
  const claim = { payoutItemId: 'item-1' as string | null };

  const db = {
    resellerPayoutBatch: {
      findUnique: async () => ({ ...batch, items: [{ ...item }] }),
      updateMany: async ({
        where,
        data,
      }: {
        where: { cancelledAt?: null };
        data: Partial<typeof batch>;
      }) => {
        if (where.cancelledAt === null && batch.cancelledAt !== null) {
          return { count: 0 };
        }
        Object.assign(batch, data);
        return { count: 1 };
      },
    },
    resellerPayoutItem: {
      update: async ({ data }: { data: Partial<typeof item> }) => {
        Object.assign(item, data);
        return item;
      },
      updateMany: async ({ data }: { data: Partial<typeof item> }) => {
        Object.assign(item, data);
        return { count: 1 };
      },
    },
    resellerViewBonusClaim: {
      updateMany: async () => {
        claim.payoutItemId = null;
        return { count: 1 };
      },
    },
    resellerAuditLog: { create: async () => ({}) },
    resellerProfile: { findMany: async () => [] },
    $transaction: async (run: (tx: unknown) => Promise<void>) => run(db),
  };

  const wise = {
    status: 'COMPLETED' as string | undefined,
    patched: [] as string[],
    request: async (
      _path: string,
      options: { method?: string; body?: { status: string } } = {}
    ) => {
      if (options.method !== 'PATCH') {
        return { id: 'group-1', version: 3, status: wise.status };
      }
      const requested = options.body!.status;
      wise.patched.push(requested);
      if (!ACCEPTED_REQUEST_STATUSES.includes(requested)) {
        throw new WiseApiError('Wise API request failed: 400', 400);
      }
      wise.status = wiseStateAfterCancel;
      return { id: 'group-1', version: 4, status: wise.status };
    },
  };

  const service = new ResellerWiseBatchService(
    db as unknown as PrismaService,
    wise as unknown as WiseApiClient,
    { profileId: '1' } as WiseConfig,
    {} as WiseQuoteService,
    {} as ResellerWiseTransferService
  );
  return { service, batch, item, claim, wise };
}

const code = (value: string) => ({
  response: expect.objectContaining({ code: value }),
});
const PENDING_CANCEL = code('PAYOUT_BATCH_CANCEL_PENDING');

const cancel = (service: ResellerWiseBatchService) =>
  service.cancel('batch-1', 'admin-1');

describe('cancelling a reseller payout batch at Wise', () => {
  it('asks Wise with a status it accepts, and releases when the group is CANCELLED', async () => {
    const { service, batch, item, claim, wise } = setup('CANCELLED');

    await cancel(service);

    expect(wise.patched).toEqual(['CANCELLED']);
    expect(batch.status).toBe('CANCELLED');
    expect(item.status).toBe('CANCELLED');
    expect(claim.payoutItemId).toBeNull();
  });

  it.each(['MARKED_FOR_CANCELLATION', 'PROCESSING_CANCEL', undefined])(
    'releases nothing while the group only reports %s',
    async (state) => {
      const { service, batch, item, claim } = setup(state);

      await expect(cancel(service)).rejects.toMatchObject(PENDING_CANCEL);

      expect(claim.payoutItemId).toBe('item-1');
      expect(item.status).toBe('PENDING');
      expect(batch.status).toBe('AWAITING_MANUAL_FUNDING');
      expect(batch.cancelledAt).toBeInstanceOf(Date);
    }
  );

  it('does not ask Wise twice: it releases on a later press, once Wise reports CANCELLED', async () => {
    const { service, batch, claim, wise } = setup('PROCESSING_CANCEL');
    await expect(cancel(service)).rejects.toMatchObject(PENDING_CANCEL);
    const requestedAt = batch.cancelledAt;

    await expect(cancel(service)).rejects.toMatchObject(PENDING_CANCEL);
    expect(batch.cancelledAt).toBe(requestedAt);
    expect(claim.payoutItemId).toBe('item-1');

    wise.status = 'CANCELLED';
    await cancel(service);

    expect(wise.patched).toEqual(['CANCELLED']);
    expect(batch.status).toBe('CANCELLED');
    expect(claim.payoutItemId).toBeNull();
  });

  it('records a request whose answer was lost, from what Wise reports', async () => {
    const { service, batch, claim, wise } = setup('PROCESSING_CANCEL');
    wise.status = 'MARKED_FOR_CANCELLATION';

    await expect(cancel(service)).rejects.toMatchObject(PENDING_CANCEL);

    expect(wise.patched).toEqual([]);
    expect(batch.cancelledAt).toBeInstanceOf(Date);
    expect(claim.payoutItemId).toBe('item-1');
  });

  it('releases without asking when the group was already cancelled at Wise', async () => {
    const { service, claim, wise } = setup('CANCELLED');
    wise.status = 'CANCELLED';

    await cancel(service);

    expect(wise.patched).toEqual([]);
    expect(claim.payoutItemId).toBeNull();
  });

  it('refuses every other step while the cancellation is pending', async () => {
    const { service, batch } = setup('PROCESSING_CANCEL');
    await expect(cancel(service)).rejects.toMatchObject(PENDING_CANCEL);

    await expect(
      service.markFunded('batch-1', {
        fundedAt: new Date(),
        adminId: 'admin-1',
      })
    ).rejects.toMatchObject(PENDING_CANCEL);
    await expect(service.complete('batch-1', 'admin-1')).rejects.toMatchObject(
      PENDING_CANCEL
    );
    batch.status = 'NEW';
    await expect(service.prepare('batch-1')).rejects.toMatchObject(
      PENDING_CANCEL
    );
    await expect(service.complete('batch-1', 'admin-1')).rejects.toMatchObject(
      PENDING_CANCEL
    );
    expect(batch.status).toBe('NEW');
  });
});
