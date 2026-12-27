/**
 * The reseller hold: while `ResellerProfile.status` is not ACTIVE, nothing is paid to the reseller
 * and nothing new is unlocked for them. Nothing is cancelled, so reactivating releases it. Unit
 * level; the same rules run against a real PostgreSQL in reseller-hold.pg.spec.ts.
 */
import { createPrismaMock } from '../test-utils/prisma-mock';

import { ResellerAdminService } from './reseller-admin.service';
import { ResellerBonusService } from './reseller-bonus.service';
import { ResellerCompService } from './reseller-comp.service';
import { ResellerCronService } from './reseller-cron.service';
import { ResellerPayoutPlannerService } from './wise-payout/reseller-payout-planner.service';
import { ResellerWiseBatchService } from './wise-payout/reseller-wise-batch.service';

type PrismaMock = ReturnType<typeof createPrismaMock>;

const HELD = ['SUSPENDED', 'TERMINATED', 'PENDING_ONBOARDING'];
const NOW = new Date('2026-12-20T00:30:00.000Z');
const PAST = new Date('2026-12-19T00:00:00.000Z');
const LATER = new Date('2027-06-01T00:00:00.000Z');
const DAY = 86_400_000;

const ON_HOLD = {
  status: 409,
  response: expect.objectContaining({ code: 'RESELLER_NOT_ACTIVE' }),
};

function database(): PrismaMock {
  const prisma = createPrismaMock();
  prisma.$transaction.mockImplementation((async (fn: unknown) =>
    (fn as (tx: unknown) => unknown)(prisma)) as never);
  return prisma;
}

describe('a manual View Bonus payment', () => {
  const claim = (over: Record<string, unknown> = {}) => ({
    id: 'claim-1',
    resellerId: 'res-1',
    contractId: 'con-1',
    status: 'APPROVED',
    verifiedOrganicViews: 5_000,
    targetGeoSharePct: { toString: () => '80.00' },
    geoVerified: true,
    botCheckPassed: true,
    ratePer1kUsd: { toString: () => '5.00' },
    capUsd: { toString: () => '50.00' },
    reviewedBy: 'admin-1',
    reviewedAt: PAST,
    payoutDueAt: LATER,
    payoutItemId: null,
    bonusGeoMode: 'VIEWS_AND_GEO',
    ...over,
  });

  function setup(status: string, claimOver: Record<string, unknown> = {}) {
    const prisma = database();
    prisma.resellerViewBonusClaim.findUnique.mockResolvedValue(
      claim(claimOver) as never
    );
    prisma.resellerContract.findUnique.mockResolvedValue({
      id: 'con-1',
      resellerId: 'res-1',
      minGeoSharePct: { toString: () => '60.00' },
      bonusPayoutTerms: 'PER_CLAIM_7BD',
    } as never);
    prisma.resellerProfile.findUnique.mockResolvedValue({
      id: 'res-1',
      status,
      taxDocStatus: 'VERIFIED',
      payoutWalletTrc20: null,
    } as never);
    prisma.resellerViewBonusClaim.updateMany.mockResolvedValue({ count: 1 });
    return { prisma, service: new ResellerBonusService(prisma as never) };
  }

  const pay = {
    claimId: 'claim-1',
    adminId: 'admin-1',
    action: 'PAY' as const,
    payoutMethod: 'SKRILL' as const,
    payoutReference: 'SK-1',
    paidAt: NOW,
  };

  it.each(HELD)('is refused while the reseller is %s', async (status) => {
    const { prisma, service } = setup(status);

    await expect(service.decideBonusClaim(pay)).rejects.toMatchObject(ON_HOLD);
    expect(prisma.resellerViewBonusClaim.updateMany).not.toHaveBeenCalled();
  });

  it('goes through for an ACTIVE reseller', async () => {
    const { service } = setup('ACTIVE');

    await expect(service.decideBonusClaim(pay)).resolves.toMatchObject({
      status: 'PAID',
    });
  });

  it.each([
    ['APPROVE', { status: 'SUBMITTED' }, 'APPROVED'],
    ['REJECT', {}, 'REJECTED'],
  ] as const)(
    'still lets an admin %s while the reseller is held: no money moves',
    async (action, over, expected) => {
      const { service } = setup('SUSPENDED', over);

      await expect(
        service.decideBonusClaim({
          claimId: 'claim-1',
          adminId: 'admin-1',
          action,
          verifiedOrganicViews: 5_000,
          targetGeoSharePct: 80,
          botCheckPassed: true,
          rejectReason: 'duplicate',
        })
      ).resolves.toMatchObject({ status: expected });
    }
  );
});

describe('the monthly Wise plan', () => {
  function setup(status: string) {
    const prisma = database();
    prisma.resellerViewBonusClaim.findMany.mockResolvedValue([
      {
        id: 'claim-1',
        resellerId: 'res-1',
        calculatedBonusUsd: '20.00',
        contract: { bonusMinPayoutUsd: '10.00' },
      },
    ] as never);
    prisma.resellerProfile.findUnique.mockResolvedValue({
      userId: 'user-1',
      status,
      taxDocStatus: 'VERIFIED',
    } as never);
    prisma.resellerWiseRecipient.findUnique.mockResolvedValue({
      id: 'rcp-1',
      status: 'ACTIVE',
      wiseRecipientId: 99,
      detailsChangedAt: null,
    } as never);
    prisma.resellerWiseTransfer.findFirst.mockResolvedValue(null);
    return {
      prisma,
      planner: new ResellerPayoutPlannerService(prisma as never),
    };
  }

  it.each(HELD)('holds the claims of a %s reseller', async (status) => {
    const { planner } = setup(status);

    const plan = await planner.plan(NOW);

    expect(plan.payouts).toEqual([]);
    expect(plan.held).toEqual([
      expect.objectContaining({
        resellerId: 'res-1',
        reason: 'HELD_NOT_ACTIVE',
        amountCents: 2_000,
        claimCount: 1,
      }),
    ]);
  });

  it('batches them once the reseller is ACTIVE again', async () => {
    const { planner } = setup('ACTIVE');

    const plan = await planner.plan(NOW);

    expect(plan.held).toEqual([]);
    expect(plan.payouts).toEqual([
      expect.objectContaining({ resellerId: 'res-1', amountCents: 2_000 }),
    ]);
  });

  describe('the final sweep below the minimum', () => {
    const ended = {
      status: 'EXPIRED',
      endDate: new Date(NOW.getTime() - 200 * DAY),
      viewBonusWindowDays: 30,
      viewBonusGraceDays: 7,
      bonusPayoutTerms: 'MONTHLY_5TH_BY_10TH',
    };
    const renewal = (endDate: Date) => ({
      ...ended,
      status: 'SCHEDULED',
      endDate,
    });

    function due(contracts: unknown[]) {
      const prisma = database();
      prisma.resellerContract.findMany.mockResolvedValue(contracts as never);
      prisma.resellerViewBonusClaim.findFirst.mockResolvedValue(null);
      return new ResellerPayoutPlannerService(prisma as never).isFinalPayoutDue(
        'res-1',
        NOW
      );
    }

    it('still waits for a renewal that can start', async () => {
      await expect(due([ended, renewal(LATER)])).resolves.toBe(false);
    });

    it('does not wait for a renewal whose term lapsed while it was held', async () => {
      await expect(due([ended, renewal(PAST)])).resolves.toBe(true);
    });
  });
});

describe('a Wise batch built before the hold', () => {
  const drafted = {
    wiseTransferId: '1001',
    customerTransactionId: 'uuid-1',
    currentState: 'incoming_payment_waiting',
    paidAppliedAt: null,
    targetCurrency: 'THB',
    targetValue: '720',
    feeAmount: '0.5',
    hasActiveIssues: false,
    payoutFailureCode: null,
  };

  function setup(
    status: string,
    transfer: typeof drafted | null,
    held: number
  ) {
    const prisma = database();
    const batch = {
      id: 'batch-1',
      batchNumber: 'RSL-WISE-2026-11',
      periodKey: '2026-11',
      method: 'WISE',
      status,
      wiseBatchGroupId: 'group-1' as string | null,
      wiseVersion: 3,
      payInDetails: null,
      totalUsd: '20.00',
      itemCount: 1,
      fundedAt: null,
      completedAt: null,
      cancelledAt: null,
      createdAt: NOW,
      items: [
        {
          id: 'item-1',
          resellerId: 'res-1',
          amountUsd: '20.00',
          claimIds: ['claim-1'],
          status: 'PENDING',
          failureReason: null,
          payoutReference: null,
          paidAt: null,
          transfer,
        },
      ],
    };
    prisma.resellerPayoutBatch.findUnique.mockResolvedValue(batch as never);
    prisma.resellerPayoutBatch.updateMany.mockResolvedValue({ count: 1 });
    prisma.resellerProfile.count.mockResolvedValue(held);
    prisma.resellerProfile.findMany.mockResolvedValue([]);
    prisma.resellerViewBonusClaim.updateMany.mockResolvedValue({ count: 1 });
    const wise = {
      request: jest.fn().mockResolvedValue({ id: 'group-1', version: 4 }),
    };
    const quotes = { createQuote: jest.fn() };
    const transfers = { createBatchGroupTransfer: jest.fn() };
    const service = new ResellerWiseBatchService(
      prisma as never,
      wise as never,
      { profileId: 1 } as never,
      quotes as never,
      transfers as never
    );
    return { prisma, service, wise, quotes, transfers, batch };
  }

  it('drafts no transfer for a held reseller', async () => {
    const { prisma, service, quotes, transfers } = setup('NEW', null, 1);
    prisma.resellerProfile.findUnique.mockResolvedValue({
      status: 'SUSPENDED',
      taxDocStatus: 'VERIFIED',
    } as never);
    prisma.resellerWiseRecipient.findUnique.mockResolvedValue({
      id: 'rcp-1',
      status: 'ACTIVE',
      wiseRecipientId: 99,
      targetCurrency: 'THB',
      detailsChangedAt: null,
    } as never);

    const { failures } = await service.prepare('batch-1');

    expect(failures).toEqual([
      { resellerId: 'res-1', reason: expect.stringMatching(/not active/i) },
    ]);
    expect(quotes.createQuote).not.toHaveBeenCalled();
    expect(transfers.createBatchGroupTransfer).not.toHaveBeenCalled();
  });

  it('refuses to complete a batch that holds a drafted transfer of a held reseller', async () => {
    const { prisma, service, wise } = setup('NEW', drafted, 1);

    await expect(service.complete('batch-1', 'admin-1')).rejects.toMatchObject(
      ON_HOLD
    );
    expect(wise.request).not.toHaveBeenCalled();
    expect(prisma.resellerProfile.count).toHaveBeenCalledWith({
      where: { id: { in: ['res-1'] }, status: { not: 'ACTIVE' } },
    });
  });

  it('completes it when every reseller in it is ACTIVE', async () => {
    const { service, wise } = setup('NEW', drafted, 0);

    await service.complete('batch-1', 'admin-1');

    expect(wise.request).toHaveBeenCalledWith(
      '/v3/profiles/1/batch-groups/group-1',
      expect.objectContaining({ method: 'PATCH' })
    );
  });

  it('refuses to mark it funded, so no money is recorded as sent', async () => {
    const { prisma, service } = setup('AWAITING_MANUAL_FUNDING', drafted, 1);

    await expect(
      service.markFunded('batch-1', { adminId: 'admin-1', fundedAt: NOW })
    ).rejects.toMatchObject(ON_HOLD);
    expect(prisma.resellerPayoutBatch.updateMany).not.toHaveBeenCalled();
    expect(prisma.resellerPayoutItem.updateMany).not.toHaveBeenCalled();
  });

  it('can still be cancelled, which frees the claims', async () => {
    const { prisma, service, batch } = setup(
      'AWAITING_MANUAL_FUNDING',
      drafted,
      1
    );
    batch.wiseBatchGroupId = null;

    await service.cancel('batch-1', 'admin-1');

    expect(prisma.resellerViewBonusClaim.updateMany).toHaveBeenCalledWith({
      where: { payoutItemId: 'item-1', status: 'APPROVED' },
      data: { payoutItemId: null },
    });
  });
});

describe('confirming a waiting settlement', () => {
  function setup(status: string) {
    const prisma = database();
    prisma.resellerSettlement.findUnique.mockResolvedValue({
      id: 'set-1',
      reference: 'RS1',
      resellerId: 'res-1',
      contractId: 'con-1',
      status: 'PENDING_VERIFICATION',
      codeCount: 1,
      unitWholesalePriceUsd: '8.00',
      totalAmountUsd: '8.00',
      externalTransactionRef: 'TX-1',
    } as never);
    prisma.resellerContract.findUnique.mockResolvedValue({
      id: 'con-1',
      resellerId: 'res-1',
      status: 'ACTIVE',
      endDate: new Date(Date.now() + 100 * DAY),
      wholesalePriceUsd: '8.00',
      retailPriceUsd: '12.00',
    } as never);
    prisma.resellerProfile.findUnique.mockResolvedValue({ status } as never);
    prisma.resellerSettlement.updateMany.mockResolvedValue({ count: 1 });
    prisma.resellerCode.updateMany.mockResolvedValue({ count: 1 });
    const service = new ResellerAdminService(prisma as never, {} as never);
    const confirm = () =>
      service.confirmSettlement({
        settlementId: 'set-1',
        adminId: 'admin-1',
        expectedUnitPriceUsd: 8,
        amountReceivedUsd: 8,
        paidAt: NOW,
        receivedCurrency: 'USD',
      });
    return { prisma, confirm };
  }

  it.each(HELD)(
    'is refused while the reseller is %s and unlocks nothing',
    async (status) => {
      const { prisma, confirm } = setup(status);

      await expect(confirm()).rejects.toMatchObject(ON_HOLD);
      expect(prisma.resellerSettlement.updateMany).not.toHaveBeenCalled();
      expect(prisma.resellerCode.updateMany).not.toHaveBeenCalled();
    }
  );

  it('unlocks for an ACTIVE reseller', async () => {
    const { confirm } = setup('ACTIVE');

    await expect(confirm()).resolves.toMatchObject({ unlockedCodes: 1 });
  });
});

describe('contract renewals', () => {
  const ended = {
    id: 'con-1',
    resellerId: 'res-1',
    endDate: PAST,
    terminationEffectiveAt: null,
    reseller: { userId: 'user-1' },
  };
  const renewal = {
    id: 'con-2',
    resellerId: 'res-1',
    endDate: LATER,
    renewedFromContractId: 'con-1',
    reseller: { userId: 'user-1' },
  };

  function setup(opts: {
    profile: string;
    due?: unknown[];
    waiting?: unknown[];
    predecessor?: string;
    running?: number;
    subscription?: Record<string, unknown> | null;
  }) {
    const prisma = database();
    const outbox = { recordInTransaction: jest.fn() };
    prisma.resellerContract.findMany.mockImplementation((async (args: {
      where: { status?: string; OR?: unknown };
    }) => {
      if (args.where.status === 'SCHEDULED') return opts.waiting ?? [];
      return args.where.OR ? (opts.due ?? []) : [];
    }) as never);
    prisma.resellerProfile.findUnique.mockResolvedValue({
      status: opts.profile,
    } as never);
    prisma.resellerContract.findFirst.mockResolvedValue({
      id: 'con-2',
      endDate: LATER,
    } as never);
    prisma.resellerContract.findUnique.mockResolvedValue({
      status: opts.predecessor ?? 'EXPIRED',
    } as never);
    prisma.resellerContract.count.mockResolvedValue(opts.running ?? 0);
    prisma.resellerContract.updateMany.mockResolvedValue({ count: 1 });
    prisma.resellerCode.updateMany.mockResolvedValue({ count: 0 });
    prisma.resellerSettlement.updateMany.mockResolvedValue({ count: 0 });
    prisma.subscription.findFirst.mockResolvedValue({ id: 'sub-1' } as never);
    prisma.subscription.findUnique.mockResolvedValue(
      (opts.subscription === undefined
        ? {
            stripeSubscriptionId: null,
            status: 'CANCELED',
            expiresAt: PAST,
            billingProvider: 'RESELLER_COMP',
          }
        : opts.subscription) as never
    );
    prisma.subscription.updateMany.mockResolvedValue({ count: 1 });
    const cron = new ResellerCronService(
      prisma as never,
      new ResellerCompService(outbox as never)
    );
    const activations = () =>
      prisma.resellerContract.updateMany.mock.calls.filter(
        ([args]) => args.data.status === 'ACTIVE'
      );
    return { prisma, cron, activations };
  }

  it('does not start a renewal while the reseller is held, and ends the comp plan', async () => {
    const { prisma, cron, activations } = setup({
      profile: 'SUSPENDED',
      due: [ended],
    });

    const result = await cron.expireResellerContracts(NOW);

    expect(result).toMatchObject({
      expired: 1,
      renewalsActivated: 0,
      compRevoked: 1,
      errors: [],
    });
    expect(activations()).toEqual([]);
    expect(prisma.subscription.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'CANCELED' } })
    );
  });

  it('looks only for renewals that are due, not over, and of an ACTIVE reseller', async () => {
    const { prisma, cron } = setup({ profile: 'ACTIVE' });

    await cron.expireResellerContracts(NOW);

    expect(prisma.resellerContract.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'SCHEDULED',
          startDate: { lte: NOW },
          endDate: { gt: NOW },
          reseller: { status: 'ACTIVE' },
        },
      })
    );
  });

  it('starts the waiting renewal after reactivation and gives the comp plan back', async () => {
    const { prisma, cron, activations } = setup({
      profile: 'ACTIVE',
      waiting: [renewal],
    });

    const result = await cron.expireResellerContracts(NOW);

    expect(result).toMatchObject({ renewalsActivated: 1, errors: [] });
    expect(activations()).toEqual([
      [
        {
          where: { id: 'con-2', status: 'SCHEDULED' },
          data: {
            status: 'ACTIVE',
            activatedAt: NOW,
            activatedBy: 'SYSTEM_CRON',
          },
        },
      ],
    ]);
    expect(prisma.subscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1' },
        update: expect.objectContaining({
          billingProvider: 'RESELLER_COMP',
          prepaidReference: 'con-2',
          status: 'ACTIVE',
          expiresAt: LATER,
          stripeSubscriptionId: null,
        }),
      })
    );
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { tier: 'PRO' },
    });
    expect(prisma.resellerContract.update).toHaveBeenCalledWith({
      where: { id: 'con-2' },
      data: { compProGrantedAt: NOW },
    });
    expect(prisma.resellerAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'CONTRACT_RENEWAL_ACTIVATED',
        entityId: 'con-2',
      }),
    });
  });

  it.each([
    [
      'its predecessor was terminated for breach',
      { predecessor: 'TERMINATED_BREACH' },
    ],
    ['another contract is already running', { running: 1 }],
    ['the reseller was suspended again meanwhile', { profile: 'SUSPENDED' }],
  ])('leaves the renewal waiting when %s', async (_name, over) => {
    const { cron, activations } = setup({
      profile: 'ACTIVE',
      waiting: [renewal],
      ...over,
    });

    const result = await cron.expireResellerContracts(NOW);

    expect(result.renewalsActivated).toBe(0);
    expect(activations()).toEqual([]);
  });

  it.each([
    [
      'a live card subscription',
      {
        stripeSubscriptionId: 'sub_1',
        status: 'ACTIVE',
        expiresAt: null,
        billingProvider: null,
      },
    ],
    [
      'a live prepaid plan',
      {
        stripeSubscriptionId: null,
        status: 'ACTIVE',
        expiresAt: LATER,
        billingProvider: 'BANK_TRANSFER',
      },
    ],
  ])(
    'starts the renewal but never replaces %s of their own',
    async (_name, subscription) => {
      const { prisma, cron } = setup({
        profile: 'ACTIVE',
        waiting: [renewal],
        subscription,
      });

      const result = await cron.expireResellerContracts(NOW);

      expect(result.renewalsActivated).toBe(1);
      expect(prisma.subscription.upsert).not.toHaveBeenCalled();
      expect(prisma.user.update).not.toHaveBeenCalled();
      expect(prisma.resellerContract.update).not.toHaveBeenCalled();
    }
  );
});
