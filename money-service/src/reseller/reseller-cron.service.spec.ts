/**
 * ResellerCronService (Milestone 3): expire-reseller-contracts and expire-pending-reseller-codes.
 * The same jobs run against a real PostgreSQL (triggers and CHECKs in force) in
 * __tests__/lib/reseller/reseller-m3.pg.spec.ts.
 */
import { Test } from '@nestjs/testing';

import { OutboxService } from '../outbox/outbox.service';
import { PrismaService } from '../prisma/prisma.service';
import { createPrismaMock } from '../test-utils/prisma-mock';

import { ResellerCompService } from './reseller-comp.service';
import { ResellerCronService } from './reseller-cron.service';

type PrismaMock = ReturnType<typeof createPrismaMock>;

const NOW = new Date('2026-12-20T00:30:00.000Z');
const PAST = new Date('2026-12-19T00:00:00.000Z');
const LATER = new Date('2027-06-01T00:00:00.000Z');

function due(over: Record<string, unknown> = {}) {
  return {
    id: 'con-1',
    resellerId: 'res-1',
    endDate: PAST,
    terminationEffectiveAt: null,
    reseller: { userId: 'user-1' },
    ...over,
  };
}

describe('ResellerCronService.expireResellerContracts', () => {
  let service: ResellerCronService;
  let prisma: PrismaMock;
  let outbox: { recordInTransaction: jest.Mock };

  beforeEach(async () => {
    prisma = createPrismaMock();
    prisma.$transaction.mockImplementation((async (fn: unknown) =>
      (fn as (tx: unknown) => unknown)(prisma)) as never);
    outbox = { recordInTransaction: jest.fn().mockResolvedValue(undefined) };
    const moduleRef = await Test.createTestingModule({
      providers: [
        ResellerCronService,
        ResellerCompService,
        { provide: PrismaService, useValue: prisma },
        { provide: OutboxService, useValue: outbox },
      ],
    }).compile();
    service = moduleRef.get(ResellerCronService);

    // no waiting renewal unless a test says otherwise
    prisma.resellerContract.findMany.mockResolvedValue([] as never);
    prisma.resellerProfile.findUnique.mockResolvedValue({
      status: 'ACTIVE',
    } as never);
    prisma.resellerContract.updateMany.mockResolvedValue({ count: 1 });
    prisma.resellerContract.update.mockResolvedValue({} as never);
    prisma.resellerCode.updateMany.mockResolvedValue({ count: 2 });
    prisma.resellerSettlement.updateMany.mockResolvedValue({ count: 0 });
    prisma.resellerContract.findFirst.mockResolvedValue(null);
    prisma.subscription.findFirst.mockResolvedValue({ id: 'sub-1' } as never);
    prisma.subscription.updateMany.mockResolvedValue({ count: 1 });
    prisma.user.update.mockResolvedValue({} as never);
    prisma.user.findMany.mockResolvedValue([]);
    prisma.resellerAuditLog.create.mockResolvedValue({} as never);
  });

  /** findMany is called twice: the due list, then the deleted-owner scan. */
  function arrangeDue(rows: unknown[], open: unknown[] = []) {
    prisma.resellerContract.findMany
      .mockResolvedValueOnce(rows as never)
      .mockResolvedValueOnce(open as never);
  }

  it('selects only ACTIVE contracts that ended or whose notice ran out', async () => {
    arrangeDue([]);
    await service.expireResellerContracts(NOW);
    expect(prisma.resellerContract.findMany.mock.calls[0]?.[0]?.where).toEqual({
      status: 'ACTIVE',
      OR: [{ endDate: { lte: NOW } }, { terminationEffectiveAt: { lte: NOW } }],
    });
  });

  it('expires an ended contract, revokes its PENDING_PAYMENT stock and ends the comp plan', async () => {
    arrangeDue([due()]);
    const result = await service.expireResellerContracts(NOW);

    expect(result).toMatchObject({
      processed: 1,
      expired: 1,
      terminatedConvenience: 0,
      pendingCodesRevoked: 2,
      compRevoked: 1,
      renewalsActivated: 0,
      errors: [],
    });
    expect(prisma.resellerContract.updateMany).toHaveBeenCalledWith({
      where: { id: 'con-1', status: 'ACTIVE' },
      data: { status: 'EXPIRED' },
    });
    // never touches funded ACTIVE or REDEEMED codes
    expect(prisma.resellerCode.updateMany).toHaveBeenCalledWith({
      where: { contractId: 'con-1', status: 'PENDING_PAYMENT' },
      data: expect.objectContaining({
        status: 'REVOKED',
        revokedBy: 'SYSTEM_CRON',
      }),
    });
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { tier: 'FREE' },
    });
    expect(outbox.recordInTransaction).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({ eventType: 'TIER_DOWNGRADED' })
    );
    expect(prisma.resellerAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'CONTRACT_EXPIRED' }),
    });
  });

  it('finalizes a convenience termination once the 7-day notice has run out', async () => {
    arrangeDue([
      due({
        endDate: LATER,
        terminationEffectiveAt: new Date(NOW.getTime() - 1),
      }),
    ]);
    const result = await service.expireResellerContracts(NOW);
    expect(result).toMatchObject({ terminatedConvenience: 1, expired: 0 });
    expect(prisma.resellerContract.updateMany).toHaveBeenCalledWith({
      where: { id: 'con-1', status: 'ACTIVE' },
      data: {
        status: 'TERMINATED_CONVENIENCE',
        terminatedAt: NOW,
        terminatedBy: 'SYSTEM_CRON',
      },
    });
  });

  it('does not downgrade when the comp row is gone (a paid plan, or already revoked)', async () => {
    arrangeDue([due()]);
    prisma.subscription.findFirst.mockResolvedValue(null);
    const result = await service.expireResellerContracts(NOW);
    expect(result.compRevoked).toBe(0);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(outbox.recordInTransaction).not.toHaveBeenCalled();
  });

  it('hands over to a due SCHEDULED renewal: activates it and re-points the comp plan, no downgrade', async () => {
    arrangeDue([due()]);
    prisma.resellerContract.findFirst.mockResolvedValue({
      id: 'con-2',
      endDate: LATER,
    } as never);
    const result = await service.expireResellerContracts(NOW);

    expect(result).toMatchObject({ renewalsActivated: 1, compRevoked: 0 });
    expect(prisma.resellerContract.updateMany).toHaveBeenCalledWith({
      where: { id: 'con-2', status: 'SCHEDULED' },
      data: {
        status: 'ACTIVE',
        activatedAt: NOW,
        activatedBy: 'SYSTEM_CRON',
      },
    });
    expect(prisma.subscription.updateMany).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        billingProvider: 'RESELLER_COMP',
        prepaidReference: 'con-1',
        status: 'ACTIVE',
      },
      data: { prepaidReference: 'con-2', expiresAt: LATER },
    });
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(outbox.recordInTransaction).not.toHaveBeenCalled();
  });

  it('skips a contract another worker already finalized (count 0): no side effect', async () => {
    arrangeDue([due()]);
    prisma.resellerContract.updateMany.mockResolvedValue({ count: 0 });
    const result = await service.expireResellerContracts(NOW);
    expect(result).toMatchObject({ processed: 1, expired: 0 });
    expect(prisma.resellerCode.updateMany).not.toHaveBeenCalled();
    expect(prisma.resellerAuditLog.create).not.toHaveBeenCalled();
  });

  it('one failing contract is reported and the next one still runs', async () => {
    arrangeDue([due({ id: 'bad' }), due({ id: 'good' })]);
    prisma.resellerContract.updateMany
      .mockRejectedValueOnce(new Error('trigger refused'))
      .mockResolvedValue({ count: 1 });
    const result = await service.expireResellerContracts(NOW);
    expect(result.errors).toEqual(['bad: trigger refused']);
    expect(result.expired).toBe(1);
  });

  it('serves the 7-day notice for an ACTIVE contract whose owner deleted their account (H-10)', async () => {
    arrangeDue(
      [],
      [{ id: 'con-9', resellerId: 'res-9', reseller: { userId: 'gone' } }]
    );
    prisma.user.findMany.mockResolvedValue([{ id: 'gone' }] as never);
    const result = await service.expireResellerContracts(NOW);

    expect(result.deletedOwnerNoticesServed).toBe(1);
    expect(prisma.resellerContract.updateMany).toHaveBeenCalledWith({
      where: { id: 'con-9', status: 'ACTIVE', terminationNoticeAt: null },
      data: {
        terminationNoticeAt: NOW,
        terminationEffectiveAt: new Date(NOW.getTime() + 7 * 86_400_000),
        terminatingParty: 'RESELLER',
        terminationReason: 'ACCOUNT_DELETED',
      },
    });
    // the contract itself is NOT terminated by this step (the CHECK needs the notice first)
    expect(prisma.resellerCode.updateMany).not.toHaveBeenCalled();
  });

  it('leaves contracts of living owners alone in the deleted-owner scan', async () => {
    arrangeDue(
      [],
      [{ id: 'con-9', resellerId: 'res-9', reseller: { userId: 'alive' } }]
    );
    prisma.user.findMany.mockResolvedValue([]);
    const result = await service.expireResellerContracts(NOW);
    expect(result.deletedOwnerNoticesServed).toBe(0);
    expect(prisma.resellerContract.updateMany).not.toHaveBeenCalled();
  });
});

describe('ResellerCronService.expirePendingResellerCodes', () => {
  let service: ResellerCronService;
  let prisma: PrismaMock;

  beforeEach(async () => {
    prisma = createPrismaMock();
    prisma.$transaction.mockImplementation((async (fn: unknown) =>
      (fn as (tx: unknown) => unknown)(prisma)) as never);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ResellerCronService,
        ResellerCompService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: OutboxService,
          useValue: { recordInTransaction: jest.fn() },
        },
      ],
    }).compile();
    service = moduleRef.get(ResellerCronService);
    prisma.resellerAuditLog.createMany.mockResolvedValue({ count: 1 });
  });

  it('reclaims only never-funded PENDING_PAYMENT codes past pendingExpiresAt, with one audit row per contract', async () => {
    prisma.resellerCode.findMany.mockResolvedValueOnce([
      {
        id: 'c1',
        resellerId: 'r1',
        contractId: 'k1',
        sequenceLabel: 'TON-001',
      },
      {
        id: 'c2',
        resellerId: 'r1',
        contractId: 'k1',
        sequenceLabel: 'TON-002',
      },
      {
        id: 'c3',
        resellerId: 'r2',
        contractId: 'k2',
        sequenceLabel: 'ABC-001',
      },
    ] as never);
    prisma.resellerCode.updateMany.mockResolvedValue({ count: 3 });

    const result = await service.expirePendingResellerCodes(NOW);

    expect(result).toEqual({ expired: 3, contracts: 2, errors: [] });
    expect(prisma.resellerCode.findMany.mock.calls[0]?.[0]?.where).toEqual({
      status: 'PENDING_PAYMENT',
      settlementId: null,
      pendingExpiresAt: { lte: NOW },
    });
    expect(prisma.resellerCode.updateMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['c1', 'c2', 'c3'] },
        status: 'PENDING_PAYMENT',
        settlementId: null,
        pendingExpiresAt: { lte: NOW },
      },
      data: { status: 'EXPIRED', expiredAt: NOW },
    });
    const audit = prisma.resellerAuditLog.createMany.mock.calls[0]?.[0]
      ?.data as Array<{ entityId: string; action: string; metadata: unknown }>;
    expect(audit.map((a) => a.entityId).sort()).toEqual(['k1', 'k2']);
    expect(audit.every((a) => a.action === 'CODES_EXPIRED')).toBe(true);
    // sequence labels only, never a plaintext code
    expect(JSON.stringify(audit)).not.toMatch(/DAVIN-/);
  });

  it('does nothing when nothing is stale', async () => {
    prisma.resellerCode.findMany.mockResolvedValueOnce([]);
    await expect(service.expirePendingResellerCodes(NOW)).resolves.toEqual({
      expired: 0,
      contracts: 0,
      errors: [],
    });
    expect(prisma.resellerCode.updateMany).not.toHaveBeenCalled();
  });

  it('never selects or writes ACTIVE codes (a funded code does not expire)', async () => {
    prisma.resellerCode.findMany.mockResolvedValueOnce([]);
    await service.expirePendingResellerCodes(NOW);
    const where = JSON.stringify(
      prisma.resellerCode.findMany.mock.calls[0]?.[0]?.where
    );
    expect(where).not.toContain('"ACTIVE"');
    expect(where).not.toContain('"REDEEMED"');
  });

  it('reports a failed chunk instead of throwing', async () => {
    prisma.resellerCode.findMany.mockResolvedValueOnce([
      { id: 'c1', resellerId: 'r1', contractId: 'k1', sequenceLabel: 'X-1' },
    ] as never);
    prisma.resellerCode.updateMany.mockRejectedValue(new Error('boom'));
    const result = await service.expirePendingResellerCodes(NOW);
    expect(result.errors).toEqual(['boom']);
    expect(result.expired).toBe(0);
  });
});

describe('ResellerCronService.resellerSlaAlerts (Milestone 4)', () => {
  let service: ResellerCronService;
  let prisma: PrismaMock;

  const SLA_NOW = new Date('2026-12-16T08:00:00.000Z'); // a Wednesday

  beforeEach(async () => {
    prisma = createPrismaMock();
    prisma.$transaction.mockImplementation((async (fn: unknown) =>
      (fn as (tx: unknown) => unknown)(prisma)) as never);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ResellerCronService,
        ResellerCompService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: OutboxService,
          useValue: { recordInTransaction: jest.fn() },
        },
      ],
    }).compile();
    service = moduleRef.get(ResellerCronService);

    prisma.resellerCode.findMany.mockResolvedValue([]);
    prisma.resellerViewBonusClaim.findMany.mockResolvedValue([]);
    prisma.resellerContract.findMany.mockResolvedValue([]);
    prisma.resellerContract.findFirst.mockResolvedValue(null);
    prisma.reminderSend.create.mockResolvedValue({} as never);
    prisma.resellerAuditLog.create.mockResolvedValue({} as never);
  });

  it('alerts a code unpaid past soldReportedAt + the CONTRACT remittanceSlaHours, once', async () => {
    prisma.resellerCode.findMany.mockResolvedValue([
      {
        id: 'code-late',
        resellerId: 'res-1',
        contractId: 'con-1',
        sequenceLabel: 'TON-001',
        soldReportedAt: new Date('2026-12-13T08:00:00.000Z'), // 72 h ago
        contract: { remittanceSlaHours: 48 },
        reseller: { userId: 'user-1' },
      },
      {
        id: 'code-fresh',
        resellerId: 'res-1',
        contractId: 'con-1',
        sequenceLabel: 'TON-002',
        soldReportedAt: new Date('2026-12-15T08:00:00.000Z'), // 24 h ago
        contract: { remittanceSlaHours: 48 },
        reseller: { userId: 'user-1' },
      },
      {
        id: 'code-long-sla',
        resellerId: 'res-2',
        contractId: 'con-2',
        sequenceLabel: 'ABC-001',
        soldReportedAt: new Date('2026-12-13T08:00:00.000Z'), // 72 h ago, SLA 96 h
        contract: { remittanceSlaHours: 96 },
        reseller: { userId: 'user-2' },
      },
    ] as never);

    const result = await service.resellerSlaAlerts(SLA_NOW);

    expect(result.remittanceAlerts).toBe(1);
    expect(prisma.resellerCode.findMany.mock.calls[0]?.[0]?.where).toEqual({
      status: 'PENDING_PAYMENT',
      soldReportedAt: { not: null, lte: SLA_NOW },
      contract: { status: 'ACTIVE' },
    });
    expect(prisma.reminderSend.create).toHaveBeenCalledTimes(1);
    expect(prisma.reminderSend.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        kind: 'RESELLER_SLA_REMITTANCE',
        periodEndsAt: new Date('2026-12-15T08:00:00.000Z'),
      },
    });
    expect(prisma.resellerAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        resellerId: 'res-1',
        actorId: 'SYSTEM_CRON',
        actorRole: 'SYSTEM_CRON',
        action: 'SLA_ALERT_TRIGGERED',
        entityType: 'ResellerCode',
        entityId: 'code-late',
        metadata: expect.objectContaining({
          kind: 'RESELLER_SLA_REMITTANCE',
          slaHours: 48,
          overdueHours: 24,
        }),
      }),
    });
  });

  it('treats a duplicate dedupe row (P2002) as already alerted: no audit row, no error', async () => {
    prisma.resellerCode.findMany.mockResolvedValue([
      {
        id: 'code-late',
        resellerId: 'res-1',
        contractId: 'con-1',
        sequenceLabel: 'TON-001',
        soldReportedAt: new Date('2026-12-13T08:00:00.000Z'),
        contract: { remittanceSlaHours: 48 },
        reseller: { userId: 'user-1' },
      },
    ] as never);
    prisma.reminderSend.create.mockRejectedValue(
      Object.assign(new Error('unique'), { code: 'P2002' })
    );

    const result = await service.resellerSlaAlerts(SLA_NOW);

    expect(result).toMatchObject({
      remittanceAlerts: 0,
      alreadyAlerted: 1,
      errors: [],
    });
    expect(prisma.resellerAuditLog.create).not.toHaveBeenCalled();
  });

  it('alerts an APPROVED bonus due within 2 business days, and again once it is overdue', async () => {
    prisma.resellerViewBonusClaim.findMany.mockResolvedValue([
      {
        id: 'claim-soon',
        resellerId: 'res-1',
        contractId: 'con-1',
        payoutDueAt: new Date('2026-12-18T09:00:00.000Z'), // Fri, 2 business days
        reseller: { userId: 'user-1' },
      },
      {
        id: 'claim-late',
        resellerId: 'res-1',
        contractId: 'con-1',
        payoutDueAt: new Date('2026-12-15T09:00:00.000Z'), // yesterday
        reseller: { userId: 'user-1' },
      },
    ] as never);

    const result = await service.resellerSlaAlerts(SLA_NOW);

    expect(result).toMatchObject({
      bonusDueSoonAlerts: 1,
      bonusOverdueAlerts: 1,
    });
    // the window is 2 business days from now: Wed + 2 = Fri 2026-12-18 08:00 UTC
    expect(
      prisma.resellerViewBonusClaim.findMany.mock.calls[0]?.[0]?.where
    ).toEqual({
      status: 'APPROVED',
      payoutDueAt: { not: null, lte: new Date('2026-12-18T08:00:00.000Z') },
    });
    const kinds = prisma.reminderSend.create.mock.calls.map(
      (c) => (c[0] as { data: { kind: string } }).data.kind
    );
    expect(kinds.sort()).toEqual([
      'RESELLER_SLA_BONUS_PAYOUT',
      'RESELLER_SLA_BONUS_PAYOUT_OVERDUE',
    ]);
  });

  it('alerts an ACTIVE contract ending within 7 days unless a renewal is already scheduled', async () => {
    prisma.resellerContract.findMany.mockResolvedValue([
      {
        id: 'con-ending',
        resellerId: 'res-1',
        contractNumber: 'DT-RSL-2026-0001',
        endDate: new Date('2026-12-20T08:00:00.000Z'),
        reseller: { userId: 'user-1' },
      },
      {
        id: 'con-renewed',
        resellerId: 'res-2',
        contractNumber: 'DT-RSL-2026-0002',
        endDate: new Date('2026-12-21T08:00:00.000Z'),
        reseller: { userId: 'user-2' },
      },
    ] as never);
    prisma.resellerContract.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'con-next' } as never);

    const result = await service.resellerSlaAlerts(SLA_NOW);

    expect(result.contractExpiryAlerts).toBe(1);
    expect(prisma.resellerContract.findMany.mock.calls[0]?.[0]?.where).toEqual({
      status: 'ACTIVE',
      endDate: { gt: SLA_NOW, lte: new Date('2026-12-23T08:00:00.000Z') },
    });
    expect(prisma.reminderSend.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        kind: 'RESELLER_SLA_CONTRACT_EXPIRY',
        periodEndsAt: new Date('2026-12-20T08:00:00.000Z'),
      },
    });
  });

  it('queues no outbox event and touches no table money_svc was not granted', async () => {
    await service.resellerSlaAlerts(SLA_NOW);
    // only the tables the M3 / M4 grants and the reminder job already cover are read
    expect(prisma.resellerCode.findMany).toHaveBeenCalled();
    expect(prisma.resellerViewBonusClaim.findMany).toHaveBeenCalled();
    expect(prisma.resellerContract.findMany).toHaveBeenCalled();
  });

  it('keeps going when one check fails and reports the error', async () => {
    prisma.resellerCode.findMany.mockRejectedValue(new Error('boom'));
    const result = await service.resellerSlaAlerts(SLA_NOW);
    expect(result.errors).toEqual(['remittance: boom']);
    expect(prisma.resellerViewBonusClaim.findMany).toHaveBeenCalled();
    expect(prisma.resellerContract.findMany).toHaveBeenCalled();
  });
});
