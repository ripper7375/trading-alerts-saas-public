/**
 * ResellerAdminService (Milestone 3): unlock, refund, breach termination, payout reveal.
 * The database triggers of the Milestone 1 migration are the second line of defence (proved on a
 * real PostgreSQL by __tests__/lib/reseller/reseller-m3.pg.spec.ts); these specs pin this
 * service's own refusals and the shape of every write.
 */
import { Test } from '@nestjs/testing';

import { encryptPaymentDetails } from '../common/payment-details-crypto';
import { OutboxService } from '../outbox/outbox.service';
import { PrismaService } from '../prisma/prisma.service';
import { createPrismaMock } from '../test-utils/prisma-mock';

import {
  ResellerAdminService,
  centsToDecimalString,
  toCents,
} from './reseller-admin.service';
import { ResellerCompService } from './reseller-comp.service';

type PrismaMock = ReturnType<typeof createPrismaMock>;

const NOW = Date.now();
const FUTURE = new Date(NOW + 30 * 86_400_000);

function settlement(over: Record<string, unknown> = {}) {
  return {
    id: 'set-1',
    reference: 'RS23456789AB',
    resellerId: 'res-1',
    contractId: 'con-1',
    status: 'PENDING_VERIFICATION',
    codeCount: 5,
    unitWholesalePriceUsd: 20,
    totalAmountUsd: 100,
    externalTransactionRef: 'SKRILL-REF-1',
    proofSlipSha256: null,
    stripeCheckoutSessionId: null,
    ...over,
  };
}

function contract(over: Record<string, unknown> = {}) {
  return {
    id: 'con-1',
    resellerId: 'res-1',
    status: 'ACTIVE',
    endDate: FUTURE,
    wholesalePriceUsd: 20,
    retailPriceUsd: 30,
    ...over,
  };
}

const confirmInput = {
  settlementId: 'set-1',
  adminId: 'admin-1',
  expectedUnitPriceUsd: 20,
  amountReceivedUsd: 100,
  paidAt: new Date(NOW - 3_600_000),
  receivedCurrency: 'USD',
};

describe('ResellerAdminService', () => {
  let service: ResellerAdminService;
  let prisma: PrismaMock;
  let outbox: { recordInTransaction: jest.Mock };

  beforeEach(async () => {
    prisma = createPrismaMock();
    prisma.$transaction.mockImplementation((async (fn: unknown) =>
      (fn as (tx: unknown) => unknown)(prisma)) as never);
    outbox = { recordInTransaction: jest.fn().mockResolvedValue(undefined) };

    const moduleRef = await Test.createTestingModule({
      providers: [
        ResellerAdminService,
        ResellerCompService,
        { provide: PrismaService, useValue: prisma },
        { provide: OutboxService, useValue: outbox },
      ],
    }).compile();
    service = moduleRef.get(ResellerAdminService);
  });

  describe('money helpers', () => {
    it('works in whole cents', () => {
      expect(toCents(20)).toBe(2000);
      expect(toCents('19.99')).toBe(1999);
      expect(toCents({ toString: () => '0.10' })).toBe(10);
      expect(centsToDecimalString(1234)).toBe('12.34');
      expect(centsToDecimalString(5)).toBe('0.05');
    });
  });

  describe('confirmSettlement', () => {
    function arrange(opts: {
      settlement?: Record<string, unknown> | null;
      contract?: Record<string, unknown> | null;
      confirmed?: number;
      unlocked?: number;
    }) {
      prisma.resellerSettlement.findUnique.mockResolvedValue(
        (opts.settlement === null ? null : settlement(opts.settlement)) as never
      );
      prisma.resellerContract.findUnique.mockResolvedValue(
        (opts.contract === null ? null : contract(opts.contract)) as never
      );
      prisma.resellerProfile.findUnique.mockResolvedValue({
        status: 'ACTIVE',
      } as never);
      prisma.resellerSettlement.updateMany.mockResolvedValue({
        count: opts.confirmed ?? 1,
      });
      prisma.resellerCode.updateMany.mockResolvedValue({
        count: opts.unlocked ?? 5,
      });
      prisma.resellerAuditLog.create.mockResolvedValue({} as never);
    }

    it('records the THB value when given, and no column when not (Milestone 6a)', async () => {
      arrange({});
      await service.confirmSettlement({ ...confirmInput, valueThb: 3412.5 });
      await service.confirmSettlement(confirmInput);

      const calls = prisma.resellerSettlement.updateMany.mock
        .calls as unknown as Array<[{ data: Record<string, unknown> }]>;
      expect(calls[0]![0].data['valueThb']).toBe('3412.50');
      expect(calls[1]![0].data).not.toHaveProperty('valueThb');
    });

    it('confirms, unlocks every bound code and writes the audit row', async () => {
      arrange({});
      const result = await service.confirmSettlement(confirmInput);

      expect(result).toEqual({
        settlementId: 'set-1',
        status: 'CONFIRMED',
        unlockedCodes: 5,
      });
      expect(prisma.resellerSettlement.updateMany).toHaveBeenCalledWith({
        where: { id: 'set-1', status: 'PENDING_VERIFICATION' },
        data: expect.objectContaining({
          status: 'CONFIRMED',
          amountReceivedUsd: '100.00',
          receivedCurrency: 'USD',
          verifiedBy: 'admin-1',
        }),
      });
      const unlock = prisma.resellerCode.updateMany.mock.calls[0]?.[0];
      expect(unlock?.where).toEqual({
        settlementId: 'set-1',
        contractId: 'con-1',
        resellerId: 'res-1',
        status: 'PENDING_PAYMENT',
      });
      expect(unlock?.data).toEqual(
        expect.objectContaining({
          status: 'ACTIVE',
          settledWholesalePriceUsd: 20,
          retailReferencePriceUsd: 30,
          unlockedBy: 'admin-1',
        })
      );
      expect(prisma.resellerAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'SETTLEMENT_CONFIRMED',
          entityId: 'set-1',
          actorRole: 'ADMIN',
        }),
      });
    });

    it('404s an unknown settlement and 409s one that is not pending', async () => {
      arrange({ settlement: null });
      await expect(
        service.confirmSettlement(confirmInput)
      ).rejects.toMatchObject({
        status: 404,
      });
      arrange({ settlement: { status: 'CONFIRMED' } });
      await expect(
        service.confirmSettlement(confirmInput)
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'SETTLEMENT_NOT_PENDING' },
      });
    });

    it.each([
      ['not ACTIVE', { status: 'EXPIRED' }],
      ['past its end date', { endDate: new Date(NOW - 1000) }],
      ['of another reseller', { resellerId: 'other' }],
    ])('409 CONTRACT_NOT_ACTIVE when the contract is %s', async (_n, over) => {
      arrange({ contract: over });
      await expect(
        service.confirmSettlement(confirmInput)
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'CONTRACT_NOT_ACTIVE' },
      });
      expect(prisma.resellerSettlement.updateMany).not.toHaveBeenCalled();
    });

    it('409 PRICE_CHANGED when the expected unit price differs from the contract or the stamp', async () => {
      arrange({});
      await expect(
        service.confirmSettlement({
          ...confirmInput,
          expectedUnitPriceUsd: 19.99,
        })
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'PRICE_CHANGED' },
      });

      arrange({
        settlement: { unitWholesalePriceUsd: 15, totalAmountUsd: 75 },
      });
      await expect(
        service.confirmSettlement(confirmInput)
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'PRICE_CHANGED' },
      });
    });

    it('422 UNDERPAID by even one cent (no shortfall waiver)', async () => {
      arrange({});
      await expect(
        service.confirmSettlement({ ...confirmInput, amountReceivedUsd: 99.99 })
      ).rejects.toMatchObject({ status: 422, response: { code: 'UNDERPAID' } });
      expect(prisma.resellerSettlement.updateMany).not.toHaveBeenCalled();
    });

    it('accepts an overpayment and stores what was received', async () => {
      arrange({});
      await service.confirmSettlement({
        ...confirmInput,
        amountReceivedUsd: 101.5,
      });
      expect(prisma.resellerSettlement.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ amountReceivedUsd: '101.50' }),
        })
      );
    });

    it('422 NO_PAYMENT_EVIDENCE without a reference, a slip hash or a Stripe session', async () => {
      arrange({ settlement: { externalTransactionRef: null } });
      await expect(
        service.confirmSettlement(confirmInput)
      ).rejects.toMatchObject({
        status: 422,
        response: { code: 'NO_PAYMENT_EVIDENCE' },
      });
    });

    it('rolls back (throws) when the unlock count differs from codeCount', async () => {
      arrange({ unlocked: 4 });
      await expect(
        service.confirmSettlement(confirmInput)
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'UNLOCK_COUNT_MISMATCH' },
      });
      expect(prisma.resellerAuditLog.create).not.toHaveBeenCalled();
    });

    it('409s a lost race on the status update', async () => {
      arrange({ confirmed: 0 });
      await expect(
        service.confirmSettlement(confirmInput)
      ).rejects.toMatchObject({
        status: 409,
      });
      expect(prisma.resellerCode.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('refundSettlement', () => {
    const refundInput = {
      settlementId: 'set-1',
      adminId: 'admin-1',
      reason: 'ADMIN_ERROR' as const,
      refundNotes: 'Paid twice by mistake',
    };

    function arrange(opts: { status?: string; redeemed?: number }) {
      prisma.resellerSettlement.findUnique.mockResolvedValue(
        settlement({ status: opts.status ?? 'CONFIRMED' }) as never
      );
      prisma.resellerCode.count.mockResolvedValue(opts.redeemed ?? 0);
      prisma.resellerSettlement.updateMany.mockResolvedValue({ count: 1 });
      prisma.resellerCode.updateMany.mockResolvedValue({ count: 5 });
      prisma.resellerAuditLog.create.mockResolvedValue({} as never);
    }

    it('refunds and revokes the still-ACTIVE codes', async () => {
      arrange({});
      await expect(service.refundSettlement(refundInput)).resolves.toEqual({
        settlementId: 'set-1',
        status: 'REFUNDED',
        revokedCodes: 5,
        redeemedCodesKept: 0,
      });
      expect(prisma.resellerCode.updateMany).toHaveBeenCalledWith({
        where: { settlementId: 'set-1', status: 'ACTIVE' },
        data: expect.objectContaining({
          status: 'REVOKED',
          revokeReason: 'SETTLEMENT_REFUNDED:ADMIN_ERROR',
        }),
      });
    });

    it('409 for a settlement that is not CONFIRMED', async () => {
      arrange({ status: 'PENDING_VERIFICATION' });
      await expect(service.refundSettlement(refundInput)).rejects.toMatchObject(
        {
          status: 409,
          response: { code: 'SETTLEMENT_NOT_CONFIRMED' },
        }
      );
    });

    it.each(['FRAUD', 'ADMIN_ERROR'] as const)(
      '409 CODES_ALREADY_REDEEMED for %s once a code was redeemed',
      async (reason) => {
        arrange({ redeemed: 1 });
        await expect(
          service.refundSettlement({ ...refundInput, reason })
        ).rejects.toMatchObject({
          status: 409,
          response: { code: 'CODES_ALREADY_REDEEMED' },
        });
        expect(prisma.resellerSettlement.updateMany).not.toHaveBeenCalled();
      }
    );

    it('allows TECHNICAL_DEFECT after redemption only with written evidence, and keeps the redeemed codes', async () => {
      arrange({ redeemed: 2 });
      await expect(
        service.refundSettlement({
          ...refundInput,
          reason: 'TECHNICAL_DEFECT',
          refundNotes: 'short',
        })
      ).rejects.toMatchObject({
        status: 422,
        response: { code: 'REFUND_EVIDENCE_REQUIRED' },
      });

      await expect(
        service.refundSettlement({
          ...refundInput,
          reason: 'TECHNICAL_DEFECT',
          refundNotes: 'Activation failed for 2 users; ticket #4411 attached',
        })
      ).resolves.toMatchObject({ redeemedCodesKept: 2 });
      // only ACTIVE codes are revoked: a REDEEMED code is never touched
      expect(prisma.resellerCode.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { settlementId: 'set-1', status: 'ACTIVE' },
        })
      );
    });
  });

  describe('terminateForBreach', () => {
    const input = {
      contractId: 'con-1',
      adminId: 'admin-1',
      reason: 'Posted a profit guarantee video',
      revokeUnredeemedActive: false,
    };

    function arrange(opts: { status?: string; comp?: boolean } = {}) {
      prisma.resellerContract.findUnique.mockResolvedValue({
        id: 'con-1',
        resellerId: 'res-1',
        status: opts.status ?? 'ACTIVE',
        reseller: { userId: 'user-9' },
      } as never);
      prisma.resellerContract.updateMany.mockResolvedValue({ count: 1 });
      prisma.resellerContract.update.mockResolvedValue({} as never);
      prisma.resellerCode.updateMany.mockResolvedValue({ count: 3 });
      prisma.resellerSettlement.updateMany.mockResolvedValue({ count: 0 });
      prisma.resellerViewBonusClaim.updateMany.mockResolvedValue({ count: 2 });
      prisma.subscription.findFirst.mockResolvedValue(
        (opts.comp === false ? null : { id: 'sub-1' }) as never
      );
      prisma.subscription.updateMany.mockResolvedValue({ count: 1 });
      prisma.user.update.mockResolvedValue({} as never);
      prisma.resellerAuditLog.create.mockResolvedValue({} as never);
    }

    it('holds unpaid View Bonus claims in UNDER_REVIEW and never touches a PAID or REJECTED one', async () => {
      arrange();
      const result = await service.terminateForBreach(input);

      expect(result.bonusClaimsHeld).toBe(2);
      expect(prisma.resellerViewBonusClaim.updateMany).toHaveBeenCalledWith({
        where: {
          contractId: 'con-1',
          status: { in: ['SUBMITTED', 'APPROVED'] },
          // View Bonus v2 M4: never a claim in an in-flight monthly payout item (R6)
          payoutItemId: null,
        },
        data: { status: 'UNDER_REVIEW' },
      });
      expect(prisma.resellerAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          metadata: expect.objectContaining({ bonusClaimsHeld: 2 }),
        }),
      });
    });

    it('leaves a claim in a monthly Wise batch alone and reports it (View Bonus v2 M4)', async () => {
      arrange();
      prisma.resellerViewBonusClaim.count.mockResolvedValue(1 as never);

      const result = await service.terminateForBreach(input);

      expect(result.bonusClaimsInPayout).toBe(1);
      expect(prisma.resellerViewBonusClaim.count).toHaveBeenCalledWith({
        where: {
          contractId: 'con-1',
          status: 'APPROVED',
          payoutItemId: { not: null },
        },
      });
    });

    it('terminates, revokes unfunded stock, ends the comp plan and queues TIER_DOWNGRADED', async () => {
      arrange();
      const result = await service.terminateForBreach(input);

      expect(result).toMatchObject({
        status: 'TERMINATED_BREACH',
        revokedPendingCodes: 3,
        revokedActiveCodes: 0,
        compRevoked: true,
      });
      expect(prisma.resellerContract.updateMany).toHaveBeenCalledWith({
        where: { id: 'con-1', status: { in: ['ACTIVE', 'SCHEDULED'] } },
        data: expect.objectContaining({
          status: 'TERMINATED_BREACH',
          terminatedBy: 'admin-1',
          terminationReason: input.reason,
        }),
      });
      // only PENDING_PAYMENT stock is revoked without the fraud override
      expect(prisma.resellerCode.updateMany).toHaveBeenCalledTimes(1);
      expect(prisma.resellerCode.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { contractId: 'con-1', status: 'PENDING_PAYMENT' },
        })
      );
      expect(prisma.subscription.updateMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          userId: 'user-9',
          billingProvider: 'RESELLER_COMP',
          prepaidReference: 'con-1',
          status: 'ACTIVE',
        }),
        data: { status: 'CANCELED' },
      });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-9' },
        data: { tier: 'FREE' },
      });
      expect(outbox.recordInTransaction).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          eventType: 'TIER_DOWNGRADED',
          aggregateId: 'user-9',
        })
      );
    });

    it('does not downgrade the user when no comp row matched (e.g. a paid plan)', async () => {
      arrange({ comp: false });
      const result = await service.terminateForBreach(input);
      expect(result.compRevoked).toBe(false);
      expect(prisma.user.update).not.toHaveBeenCalled();
      expect(outbox.recordInTransaction).not.toHaveBeenCalled();
    });

    it('does not downgrade when the conditional update cancelled something other than one row', async () => {
      arrange();
      prisma.subscription.updateMany.mockResolvedValue({ count: 0 });
      const result = await service.terminateForBreach(input);
      expect(result.compRevoked).toBe(false);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('revokes funded unredeemed ACTIVE codes only with the fraud override', async () => {
      arrange();
      await service.terminateForBreach({
        ...input,
        revokeUnredeemedActive: true,
      });
      expect(prisma.resellerCode.updateMany).toHaveBeenCalledTimes(2);
      expect(prisma.resellerCode.updateMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { contractId: 'con-1', status: 'ACTIVE' },
        })
      );
    });

    it.each(['EXPIRED', 'TERMINATED_BREACH', 'DRAFT'])(
      '409 for a %s contract',
      async (status) => {
        arrange({ status });
        await expect(service.terminateForBreach(input)).rejects.toMatchObject({
          status: 409,
          response: { code: 'CONTRACT_NOT_TERMINABLE' },
        });
        expect(prisma.resellerContract.updateMany).not.toHaveBeenCalled();
      }
    );
  });

  describe('setPayoutWallet (hardening 2026-12-21)', () => {
    const VALID = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
    const OTHER = 'TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj';
    const input = { resellerId: 'res-1', adminId: 'admin-1' };

    it('writes the wallet and a PAYOUT_WALLET_UPDATED audit row in one transaction, without the address in the audit', async () => {
      prisma.resellerProfile.findUnique.mockResolvedValue({
        id: 'res-1',
        payoutWalletTrc20: OTHER,
      } as never);
      prisma.resellerProfile.update.mockResolvedValue({ id: 'res-1' } as never);
      prisma.resellerAuditLog.create.mockResolvedValue({} as never);

      await expect(
        service.setPayoutWallet({ ...input, payoutWalletTrc20: VALID })
      ).resolves.toEqual({
        resellerId: 'res-1',
        changed: true,
        cleared: false,
      });

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.resellerProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'res-1' },
          data: { payoutWalletTrc20: VALID },
        })
      );
      expect(prisma.resellerAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          resellerId: 'res-1',
          actorId: 'admin-1',
          actorRole: 'ADMIN',
          action: 'PAYOUT_WALLET_UPDATED',
          entityType: 'ResellerProfile',
          entityId: 'res-1',
          metadata: { cleared: false, hadPrevious: true },
        }),
      });
      const audit = JSON.stringify(
        prisma.resellerAuditLog.create.mock.calls[0]?.[0]
      );
      expect(audit).not.toContain(VALID);
      expect(audit).not.toContain(OTHER);
    });

    it('clears the wallet (stored as NULL) and says so in the audit row', async () => {
      prisma.resellerProfile.findUnique.mockResolvedValue({
        id: 'res-1',
        payoutWalletTrc20: OTHER,
      } as never);
      prisma.resellerProfile.update.mockResolvedValue({ id: 'res-1' } as never);
      prisma.resellerAuditLog.create.mockResolvedValue({} as never);

      await expect(
        service.setPayoutWallet({ ...input, payoutWalletTrc20: null })
      ).resolves.toEqual({ resellerId: 'res-1', changed: true, cleared: true });
      expect(prisma.resellerProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { payoutWalletTrc20: null } })
      );
      expect(prisma.resellerAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          metadata: { cleared: true, hadPrevious: true },
        }),
      });
    });

    it('writes nothing and audits nothing when the stored value is sent again', async () => {
      prisma.resellerProfile.findUnique.mockResolvedValue({
        id: 'res-1',
        payoutWalletTrc20: VALID,
      } as never);
      await expect(
        service.setPayoutWallet({ ...input, payoutWalletTrc20: VALID })
      ).resolves.toEqual({
        resellerId: 'res-1',
        changed: false,
        cleared: false,
      });
      prisma.resellerProfile.findUnique.mockResolvedValue({
        id: 'res-1',
        payoutWalletTrc20: null,
      } as never);
      await expect(
        service.setPayoutWallet({ ...input, payoutWalletTrc20: null })
      ).resolves.toMatchObject({ changed: false });
      expect(prisma.resellerProfile.update).not.toHaveBeenCalled();
      expect(prisma.resellerAuditLog.create).not.toHaveBeenCalled();
    });

    it('refuses a bad checksum itself, before it reads or writes anything', async () => {
      await expect(
        service.setPayoutWallet({
          ...input,
          payoutWalletTrc20: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6u',
        })
      ).rejects.toMatchObject({
        status: 400,
        response: { code: 'INVALID_TRON_ADDRESS' },
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.resellerProfile.update).not.toHaveBeenCalled();
    });

    it('404s an unknown reseller without writing', async () => {
      prisma.resellerProfile.findUnique.mockResolvedValue(null);
      await expect(
        service.setPayoutWallet({ ...input, payoutWalletTrc20: VALID })
      ).rejects.toMatchObject({ status: 404 });
      expect(prisma.resellerProfile.update).not.toHaveBeenCalled();
      expect(prisma.resellerAuditLog.create).not.toHaveBeenCalled();
    });

    it('lets the transaction roll back when the audit row cannot be written (no unrecorded wallet change)', async () => {
      prisma.resellerProfile.findUnique.mockResolvedValue({
        id: 'res-1',
        payoutWalletTrc20: OTHER,
      } as never);
      prisma.resellerProfile.update.mockResolvedValue({ id: 'res-1' } as never);
      prisma.resellerAuditLog.create.mockRejectedValue(new Error('db down'));
      await expect(
        service.setPayoutWallet({ ...input, payoutWalletTrc20: VALID })
      ).rejects.toThrow('db down');
    });
  });

  describe('revealPayoutDetails', () => {
    it('decrypts, audits first, and returns the plaintext once', async () => {
      const details = { email: 'creator@example.com' };
      prisma.resellerProfile.findUnique.mockResolvedValue({
        id: 'res-1',
        payoutMethod: 'SKRILL',
        payoutDetailsEncrypted: encryptPaymentDetails(details),
      } as never);
      prisma.resellerAuditLog.create.mockResolvedValue({} as never);

      await expect(
        service.revealPayoutDetails({ resellerId: 'res-1', adminId: 'admin-1' })
      ).resolves.toEqual({ payoutMethod: 'SKRILL', details });
      expect(prisma.resellerAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'PAYOUT_DETAILS_REVEALED',
          entityId: 'res-1',
          actorId: 'admin-1',
        }),
      });
      // the audit metadata never carries the plaintext
      const audit = JSON.stringify(
        prisma.resellerAuditLog.create.mock.calls[0]?.[0]
      );
      expect(audit).not.toContain('creator@example.com');
    });

    it('reveals nothing when the audit row cannot be written', async () => {
      prisma.resellerProfile.findUnique.mockResolvedValue({
        id: 'res-1',
        payoutMethod: 'WISE',
        payoutDetailsEncrypted: encryptPaymentDetails({ a: 1 }),
      } as never);
      prisma.resellerAuditLog.create.mockRejectedValue(new Error('db down'));
      await expect(
        service.revealPayoutDetails({ resellerId: 'res-1', adminId: 'admin-1' })
      ).rejects.toMatchObject({
        status: 500,
        response: { code: 'AUDIT_WRITE_FAILED' },
      });
    });

    it('404s an unknown reseller and a reseller without payout details', async () => {
      prisma.resellerProfile.findUnique.mockResolvedValue(null);
      await expect(
        service.revealPayoutDetails({ resellerId: 'x', adminId: 'a' })
      ).rejects.toMatchObject({ status: 404 });
      prisma.resellerProfile.findUnique.mockResolvedValue({
        id: 'res-1',
        payoutMethod: 'WISE',
        payoutDetailsEncrypted: null,
      } as never);
      await expect(
        service.revealPayoutDetails({ resellerId: 'res-1', adminId: 'a' })
      ).rejects.toMatchObject({ response: { code: 'NO_PAYOUT_DETAILS' } });
    });

    it('500s with a fixed body (no value, no key) when the ciphertext is corrupt, and audits nothing', async () => {
      prisma.resellerProfile.findUnique.mockResolvedValue({
        id: 'res-1',
        payoutMethod: 'WISE',
        payoutDetailsEncrypted: 'v1:not:a:ciphertext',
      } as never);
      await expect(
        service.revealPayoutDetails({ resellerId: 'res-1', adminId: 'a' })
      ).rejects.toMatchObject({
        status: 500,
        response: { code: 'PAYOUT_DETAILS_UNREADABLE' },
      });
      expect(prisma.resellerAuditLog.create).not.toHaveBeenCalled();
    });
  });
});
