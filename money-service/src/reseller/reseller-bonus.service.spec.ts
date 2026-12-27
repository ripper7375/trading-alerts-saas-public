/**
 * ResellerBonusService (Milestone 4): the Step-Up View Bonus decision. Unit level, no database;
 * the same rules run against a real PostgreSQL (CHECKs, partial unique indexes and the
 * least-privilege `money_svc` grants in force) in reseller.pg.spec.ts.
 */
import { Test } from '@nestjs/testing';

import { PrismaService } from '../prisma/prisma.service';
import { createPrismaMock } from '../test-utils/prisma-mock';

import { addBusinessDaysUtc } from './business-days';
import { nextMonthlyPayoutDeadlineUtc, payoutDueAtFor } from './payout-due';
import {
  ResellerBonusService,
  computeBonusCents,
} from './reseller-bonus.service';

type PrismaMock = ReturnType<typeof createPrismaMock>;

describe('payout due dates (View Bonus v2)', () => {
  const due = (at: string) =>
    nextMonthlyPayoutDeadlineUtc(new Date(at)).toISOString();

  it('pays a month of approvals by the 10th of the next month, UTC', () => {
    expect(due('2027-03-01T00:00:00.000Z')).toBe('2027-04-10T23:59:59.000Z');
    expect(due('2027-03-31T23:59:59.999Z')).toBe('2027-04-10T23:59:59.000Z');
    expect(due('2027-04-01T00:00:00.000Z')).toBe('2027-05-10T23:59:59.000Z');
    expect(due('2027-01-31T12:00:00.000Z')).toBe('2027-02-10T23:59:59.000Z');
    expect(due('2027-12-15T12:00:00.000Z')).toBe('2028-01-10T23:59:59.000Z');
  });

  it('chooses by the contract terms and returns null for unknown ones', () => {
    const at = new Date('2026-12-16T09:30:00.000Z');
    expect(payoutDueAtFor('PER_CLAIM_7BD', at)?.toISOString()).toBe(
      '2026-12-25T09:30:00.000Z'
    );
    expect(payoutDueAtFor('MONTHLY_5TH_BY_10TH', at)?.toISOString()).toBe(
      '2027-01-10T23:59:59.000Z'
    );
    expect(payoutDueAtFor('WEEKLY', at)).toBeNull();
  });
});

describe('addBusinessDaysUtc', () => {
  it('skips Saturday and Sunday and keeps the time of day', () => {
    // Wed 2026-12-16 09:30 UTC + 7 business days = Fri 2026-12-25 09:30 UTC
    expect(
      addBusinessDaysUtc(new Date('2026-12-16T09:30:00.000Z'), 7).toISOString()
    ).toBe('2026-12-25T09:30:00.000Z');
    // Fri + 1 = Mon
    expect(
      addBusinessDaysUtc(new Date('2026-12-18T12:00:00.000Z'), 1).toISOString()
    ).toBe('2026-12-21T12:00:00.000Z');
    // Sat + 1 = Mon (Sunday does not count)
    expect(
      addBusinessDaysUtc(new Date('2026-12-19T08:00:00.000Z'), 1).toISOString()
    ).toBe('2026-12-21T08:00:00.000Z');
    // Fri + 7 = Tue of the week after next
    expect(
      addBusinessDaysUtc(new Date('2026-12-18T00:00:00.000Z'), 7).toISOString()
    ).toBe('2026-12-29T00:00:00.000Z');
  });

  it('returns the same instant for 0 days and refuses a negative or fractional count', () => {
    const from = new Date('2026-12-19T08:00:00.000Z');
    expect(addBusinessDaysUtc(from, 0).getTime()).toBe(from.getTime());
    expect(() => addBusinessDaysUtc(from, -1)).toThrow(RangeError);
    expect(() => addBusinessDaysUtc(from, 1.5)).toThrow(RangeError);
  });
});

describe('computeBonusCents', () => {
  it('pays one rate per FULL 1,000 views (floor), in integer cents', () => {
    expect(
      computeBonusCents({
        verifiedOrganicViews: 25_999,
        rateCents: 100,
        capCents: 1_000_000,
      })
    ).toBe(2_500);
    expect(
      computeBonusCents({
        verifiedOrganicViews: 999,
        rateCents: 100,
        capCents: 1_000_000,
      })
    ).toBe(0);
    expect(
      computeBonusCents({
        verifiedOrganicViews: 1_000,
        rateCents: 100,
        capCents: 1_000_000,
      })
    ).toBe(100);
  });

  it('is capped at the stamped cap', () => {
    expect(
      computeBonusCents({
        verifiedOrganicViews: 900_000,
        rateCents: 100,
        capCents: 4_321,
      })
    ).toBe(4_321);
  });

  it('never goes through a float USD product (a 7-cent rate times 3 is exactly 21 cents)', () => {
    expect(
      computeBonusCents({
        verifiedOrganicViews: 3_000,
        rateCents: 7,
        capCents: 10_000,
      })
    ).toBe(21);
  });

  it('refuses negative or fractional views', () => {
    expect(() =>
      computeBonusCents({
        verifiedOrganicViews: -1,
        rateCents: 100,
        capCents: 100,
      })
    ).toThrow(RangeError);
    expect(() =>
      computeBonusCents({
        verifiedOrganicViews: 10.5,
        rateCents: 100,
        capCents: 100,
      })
    ).toThrow(RangeError);
  });
});

describe('ResellerBonusService.decideBonusClaim', () => {
  let service: ResellerBonusService;
  let prisma: PrismaMock;

  const claim = (over: Record<string, unknown> = {}) => ({
    id: 'claim-1',
    videoSubmissionId: 'vid-1',
    resellerId: 'res-1',
    contractId: 'con-1',
    status: 'SUBMITTED',
    verifiedOrganicViews: null,
    targetGeoSharePct: null,
    geoVerified: false,
    botCheckPassed: false,
    ratePer1kUsd: { toString: () => '5.00' },
    capUsd: { toString: () => '50.00' },
    reviewedBy: null,
    reviewedAt: null,
    payoutDueAt: null,
    bonusGeoMode: 'VIEWS_AND_GEO',
    ...over,
  });

  const approveInput = {
    claimId: 'claim-1',
    adminId: 'admin-1',
    action: 'APPROVE' as const,
    verifiedOrganicViews: 12_345,
    targetGeoSharePct: 70,
    botCheckPassed: true,
  };
  const payInput = {
    claimId: 'claim-1',
    adminId: 'admin-1',
    action: 'PAY' as const,
    payoutMethod: 'SKRILL' as const,
    payoutReference: 'SK-998877',
    paidAt: new Date('2026-12-20T10:00:00.000Z'),
  };

  function arrange(opts: {
    claim?: Record<string, unknown> | null;
    tax?: string;
    wallet?: string | null;
    minGeo?: string;
    moved?: number;
    payoutTerms?: string;
  }) {
    prisma.resellerViewBonusClaim.findUnique.mockResolvedValue(
      (opts.claim === null ? null : claim(opts.claim ?? {})) as never
    );
    prisma.resellerContract.findUnique.mockResolvedValue({
      id: 'con-1',
      resellerId: 'res-1',
      minGeoSharePct: { toString: () => opts.minGeo ?? '60.00' },
      bonusPayoutTerms: opts.payoutTerms ?? 'PER_CLAIM_7BD',
    } as never);
    prisma.resellerProfile.findUnique.mockResolvedValue({
      id: 'res-1',
      status: 'ACTIVE',
      taxDocStatus: opts.tax ?? 'VERIFIED',
      payoutWalletTrc20: opts.wallet ?? null,
    } as never);
    prisma.resellerViewBonusClaim.updateMany.mockResolvedValue({
      count: opts.moved ?? 1,
    });
    prisma.resellerAuditLog.create.mockResolvedValue({} as never);
  }

  beforeEach(async () => {
    prisma = createPrismaMock();
    prisma.$transaction.mockImplementation((async (fn: unknown) =>
      (fn as (tx: unknown) => unknown)(prisma)) as never);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ResellerBonusService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();
    service = moduleRef.get(ResellerBonusService);
  });

  describe('a claim in a monthly Wise payout (View Bonus v2 M4, R6)', () => {
    const approved = {
      status: 'APPROVED',
      verifiedOrganicViews: 5_000,
      targetGeoSharePct: { toString: () => '80.00' },
      botCheckPassed: true,
    };

    it.each(['PAY', 'REJECT'] as const)(
      'refuses a manual %s while the claim is linked to a payout item (409)',
      async (action) => {
        arrange({ claim: { ...approved, payoutItemId: 'item-1' } });
        await expect(
          service.decideBonusClaim({
            ...payInput,
            action,
            rejectReason: 'x',
          })
        ).rejects.toMatchObject({
          status: 409,
          response: expect.objectContaining({ code: 'CLAIM_IN_PAYOUT_BATCH' }),
        });
        expect(prisma.resellerViewBonusClaim.updateMany).not.toHaveBeenCalled();
      }
    );

    it('refuses a manual PAY while a Wise transfer of the reseller is bounced (409)', async () => {
      arrange({ claim: approved });
      prisma.resellerWiseTransfer.findFirst.mockResolvedValue({
        id: 'rwt-1',
      } as never);

      await expect(service.decideBonusClaim(payInput)).rejects.toMatchObject({
        response: expect.objectContaining({
          code: 'PAYOUT_BOUNCE_UNRESOLVED',
        }),
      });
      expect(prisma.resellerViewBonusClaim.updateMany).not.toHaveBeenCalled();
    });

    it('refuses a manual PAY that types the reference of a batched transfer (409)', async () => {
      arrange({ claim: approved });
      prisma.resellerViewBonusClaim.findFirst.mockResolvedValue({
        id: 'claim-9',
      } as never);

      await expect(service.decideBonusClaim(payInput)).rejects.toMatchObject({
        response: expect.objectContaining({
          code: 'DUPLICATE_PAYOUT_REFERENCE',
        }),
      });
    });
  });

  describe('batchApproveBonusClaims (View Bonus v2 M2)', () => {
    const row = {
      claimId: 'claim-1',
      expectedViews: 12_345,
      expectedTargetGeoSharePct: 70,
      expectedBotCheckPassed: true,
    };
    const batch = (claims = [row]) =>
      service.batchApproveBonusClaims({ adminId: 'admin-1', claims });
    const approvedData = () =>
      prisma.resellerViewBonusClaim.updateMany.mock.calls.map(
        (call) => (call[0] as { data: Record<string, unknown> }).data
      );

    it('approves a recording claim (no reported views) with the expected values and marks the audit row', async () => {
      arrange({ claim: { reportedOrganicViews: null } });

      await expect(batch()).resolves.toEqual({
        approved: [
          {
            claimId: 'claim-1',
            calculatedBonusUsd: '50.00',
            payoutDueAt: expect.any(String),
          },
        ],
        skipped: [],
      });
      expect(approvedData()[0]).toMatchObject({
        status: 'APPROVED',
        verifiedOrganicViews: 12_345,
        botCheckPassed: true,
      });
      expect(
        prisma.resellerAuditLog.create.mock.calls[0]?.[0].data.metadata
      ).toMatchObject({ batch: true });
    });

    it.each([
      ['reported views', { reportedOrganicViews: 9_999 }],
      [
        'verified views',
        { reportedOrganicViews: 12_345, verifiedOrganicViews: 11_000 },
      ],
      ['geo share', { targetGeoSharePct: { toString: () => '65.00' } }],
    ])(
      'skips a claim whose stored %s moved, writing nothing',
      async (_n, over) => {
        arrange({ claim: { reportedOrganicViews: null, ...over } });

        await expect(batch()).resolves.toEqual({
          approved: [],
          skipped: [{ claimId: 'claim-1', code: 'CLAIM_VALUES_CHANGED' }],
        });
        expect(prisma.resellerViewBonusClaim.updateMany).not.toHaveBeenCalled();
      }
    );

    it.each([
      ['APPROVED', { status: 'APPROVED' }, 'CLAIM_STATE_INVALID'],
      ['REJECTED', { status: 'REJECTED' }, 'CLAIM_STATE_INVALID'],
    ])('skips a claim already %s', async (_n, over, code) => {
      arrange({ claim: { reportedOrganicViews: null, ...over } });
      await expect(batch()).resolves.toMatchObject({
        skipped: [{ claimId: 'claim-1', code }],
      });
    });

    it('skips a lost race, a failed bot check and an unknown claim, and still does the others', async () => {
      arrange({ claim: { reportedOrganicViews: null } });
      prisma.resellerViewBonusClaim.updateMany
        .mockResolvedValueOnce({ count: 0 })
        .mockResolvedValue({ count: 1 });
      prisma.resellerViewBonusClaim.findUnique.mockImplementation(
        (async (args: { where: { id: string } }) =>
          args.where.id === 'gone'
            ? null
            : claim({
                id: args.where.id,
                reportedOrganicViews: null,
              })) as never
      );

      const result = await batch([
        row,
        { ...row, claimId: 'gone' },
        { ...row, claimId: 'claim-2', expectedBotCheckPassed: false },
        { ...row, claimId: 'claim-3' },
      ]);

      expect(result.approved.map((a) => a.claimId)).toEqual(['claim-3']);
      expect(result.skipped).toEqual([
        { claimId: 'claim-1', code: 'CLAIM_STATE_INVALID' },
        { claimId: 'gone', code: 'NOT_FOUND' },
        { claimId: 'claim-2', code: 'BONUS_NOT_ELIGIBLE' },
      ]);
      // one transaction per claim: a refusal rolls back only its own
      expect(prisma.$transaction).toHaveBeenCalledTimes(4);
    });

    it('never pays: no payout column is ever written', async () => {
      arrange({ claim: { reportedOrganicViews: null } });
      await batch();
      for (const data of approvedData()) {
        expect(data).not.toHaveProperty('paidAt');
        expect(data).not.toHaveProperty('payoutReference');
        expect(data['status']).toBe('APPROVED');
      }
    });
  });

  it('answers 404 for an unknown claim', async () => {
    arrange({ claim: null });
    await expect(service.decideBonusClaim(approveInput)).rejects.toMatchObject({
      status: 404,
    });
  });

  it.each([
    ['UNDER_REVIEW', 'UNDER_REVIEW'],
    ['APPROVE', 'PAID'],
    ['APPROVE', 'REJECTED'],
    ['PAY', 'PAID'],
    ['PAY', 'REJECTED'],
    ['REJECT', 'PAID'],
    ['REJECT', 'REJECTED'],
  ])(
    'refuses %s from %s with 409 CLAIM_STATE_INVALID',
    async (action, from) => {
      arrange({ claim: { status: from } });
      await expect(
        service.decideBonusClaim({
          ...approveInput,
          ...payInput,
          action: action as never,
          rejectReason: 'Screenshot shows paid views',
        })
      ).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'CLAIM_STATE_INVALID' }),
      });
      expect(prisma.resellerViewBonusClaim.updateMany).not.toHaveBeenCalled();
    }
  );

  it('UNDER_REVIEW moves SUBMITTED only and audits it', async () => {
    arrange({});
    const result = await service.decideBonusClaim({
      claimId: 'claim-1',
      adminId: 'admin-1',
      action: 'UNDER_REVIEW',
    });
    expect(result.status).toBe('UNDER_REVIEW');
    expect(prisma.resellerViewBonusClaim.updateMany).toHaveBeenCalledWith({
      where: { id: 'claim-1', status: { in: ['SUBMITTED'] } },
      data: { status: 'UNDER_REVIEW' },
    });
    expect(prisma.resellerAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'BONUS_CLAIM_UNDER_REVIEW',
        entityType: 'ResellerViewBonusClaim',
        entityId: 'claim-1',
        actorId: 'admin-1',
      }),
    });
  });

  describe('APPROVE', () => {
    it('computes the bonus in integer cents from the claim snapshot and sets the 7-business-day due date', async () => {
      arrange({});
      jest.useFakeTimers().setSystemTime(new Date('2026-12-16T09:30:00.000Z'));
      try {
        const result = await service.decideBonusClaim(approveInput);
        // floor(12345 / 1000) = 12 blocks * 500 cents = 6000, capped at 5000
        expect(result).toEqual({
          claimId: 'claim-1',
          status: 'APPROVED',
          calculatedBonusUsd: '50.00',
          geoVerified: true,
          botCheckPassed: true,
          payoutDueAt: '2026-12-25T09:30:00.000Z',
        });
      } finally {
        jest.useRealTimers();
      }
      expect(prisma.resellerViewBonusClaim.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'claim-1',
          status: { in: ['SUBMITTED', 'UNDER_REVIEW'] },
        },
        data: expect.objectContaining({
          status: 'APPROVED',
          verifiedOrganicViews: 12_345,
          targetGeoSharePct: '70.00',
          geoVerified: true,
          botCheckPassed: true,
          calculatedBonusUsd: '50.00',
          reviewedBy: 'admin-1',
        }),
      });
      expect(prisma.resellerAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ action: 'BONUS_CLAIM_APPROVED' }),
      });
    });

    it('pays one rate per full thousand below the cap', async () => {
      arrange({});
      const result = await service.decideBonusClaim({
        ...approveInput,
        verifiedOrganicViews: 4_999,
      });
      expect(result.calculatedBonusUsd).toBe('20.00');
    });

    it('refuses a geo share below the contract minimum with 422 BONUS_NOT_ELIGIBLE and writes nothing', async () => {
      arrange({ minGeo: '60.00' });
      await expect(
        service.decideBonusClaim({ ...approveInput, targetGeoSharePct: 59.99 })
      ).rejects.toMatchObject({
        status: 422,
        response: expect.objectContaining({
          code: 'BONUS_NOT_ELIGIBLE',
          geoVerified: false,
        }),
      });
      expect(prisma.resellerViewBonusClaim.updateMany).not.toHaveBeenCalled();
      expect(prisma.resellerAuditLog.create).not.toHaveBeenCalled();
    });

    it('accepts a geo share exactly at the minimum', async () => {
      arrange({ minGeo: '60.00' });
      await expect(
        service.decideBonusClaim({ ...approveInput, targetGeoSharePct: 60 })
      ).resolves.toMatchObject({ status: 'APPROVED', geoVerified: true });
    });

    it('refuses a failed bot check with 422 BONUS_NOT_ELIGIBLE', async () => {
      arrange({});
      await expect(
        service.decideBonusClaim({ ...approveInput, botCheckPassed: false })
      ).rejects.toMatchObject({
        status: 422,
        response: expect.objectContaining({
          code: 'BONUS_NOT_ELIGIBLE',
          botCheckPassed: false,
        }),
      });
    });

    it('refuses views that earn nothing with 422 NO_BONUS_PAYABLE', async () => {
      arrange({});
      await expect(
        service.decideBonusClaim({
          ...approveInput,
          verifiedOrganicViews: 999,
        })
      ).rejects.toMatchObject({
        status: 422,
        response: expect.objectContaining({ code: 'NO_BONUS_PAYABLE' }),
      });
    });

    it('needs the three reviewed numbers (400)', async () => {
      arrange({});
      await expect(
        service.decideBonusClaim({
          ...approveInput,
          botCheckPassed: undefined,
        })
      ).rejects.toMatchObject({ status: 400 });
    });

    it('rolls back on a lost race (count 0)', async () => {
      arrange({ moved: 0 });
      await expect(
        service.decideBonusClaim(approveInput)
      ).rejects.toMatchObject({ status: 409 });
      expect(prisma.resellerAuditLog.create).not.toHaveBeenCalled();
    });
  });

  describe('geo mode and payout terms (View Bonus v2)', () => {
    const noShare = { ...approveInput, targetGeoSharePct: undefined };
    const viewsOnly = { claim: { bonusGeoMode: 'VIEWS_ONLY' } };

    it('requires the share of a VIEWS_AND_GEO claim (400), writing nothing', async () => {
      arrange({});
      await expect(service.decideBonusClaim(noShare)).rejects.toMatchObject({
        status: 400,
      });
      expect(prisma.resellerViewBonusClaim.updateMany).not.toHaveBeenCalled();
    });

    it('approves a VIEWS_ONLY claim without a share, storing none', async () => {
      arrange(viewsOnly);
      await expect(service.decideBonusClaim(noShare)).resolves.toMatchObject({
        status: 'APPROVED',
        geoVerified: false,
        calculatedBonusUsd: '50.00',
      });
      expect(prisma.resellerViewBonusClaim.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            targetGeoSharePct: null,
            geoVerified: false,
          }),
        })
      );
    });

    it('does not refuse a VIEWS_ONLY claim for a low share', async () => {
      arrange(viewsOnly);
      await expect(
        service.decideBonusClaim({ ...approveInput, targetGeoSharePct: 1 })
      ).resolves.toMatchObject({ status: 'APPROVED', geoVerified: false });
    });

    it('still requires the bot check and a payable bonus for VIEWS_ONLY', async () => {
      arrange(viewsOnly);
      await expect(
        service.decideBonusClaim({ ...noShare, botCheckPassed: false })
      ).rejects.toMatchObject({ status: 422 });
      await expect(
        service.decideBonusClaim({ ...noShare, verifiedOrganicViews: 999 })
      ).rejects.toMatchObject({ status: 422 });
    });

    it('requires the share for any stamp other than VIEWS_ONLY (fail closed)', async () => {
      arrange({ claim: { bonusGeoMode: 'SOMETHING' } });
      await expect(service.decideBonusClaim(noShare)).rejects.toMatchObject({
        status: 400,
      });
    });

    it('sets the monthly due date from the contract terms', async () => {
      arrange({ payoutTerms: 'MONTHLY_5TH_BY_10TH' });
      jest.useFakeTimers().setSystemTime(new Date('2026-12-16T09:30:00.000Z'));
      try {
        await expect(
          service.decideBonusClaim(approveInput)
        ).resolves.toMatchObject({
          payoutDueAt: '2027-01-10T23:59:59.000Z',
        });
      } finally {
        jest.useRealTimers();
      }
    });

    it('refuses to approve under payout terms it does not know', async () => {
      arrange({ payoutTerms: 'WEEKLY' });
      await expect(
        service.decideBonusClaim(approveInput)
      ).rejects.toMatchObject({ status: 409 });
      expect(prisma.resellerViewBonusClaim.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('PAY', () => {
    it.each(['PENDING', 'REJECTED', 'UNKNOWN'])(
      'refuses the W-8BEN status %s with 422 TAX_DOC_UNVERIFIED before anything else',
      async (tax) => {
        arrange({
          tax,
          claim: {
            status: 'APPROVED',
            verifiedOrganicViews: 12_000,
            targetGeoSharePct: { toString: () => '70.00' },
            botCheckPassed: true,
          },
        });
        await expect(service.decideBonusClaim(payInput)).rejects.toMatchObject({
          status: 422,
          response: expect.objectContaining({ code: 'TAX_DOC_UNVERIFIED' }),
        });
        expect(prisma.resellerViewBonusClaim.updateMany).not.toHaveBeenCalled();
      }
    );

    it.each(['VERIFIED', 'NOT_REQUIRED'])(
      'pays an APPROVED claim from its stored numbers when the W-8BEN status is %s',
      async (tax) => {
        const reviewedAt = new Date('2026-12-16T09:30:00.000Z');
        const payoutDueAt = new Date('2026-12-25T09:30:00.000Z');
        arrange({
          tax,
          claim: {
            status: 'APPROVED',
            verifiedOrganicViews: 4_000,
            targetGeoSharePct: { toString: () => '70.00' },
            botCheckPassed: true,
            reviewedBy: 'admin-0',
            reviewedAt,
            payoutDueAt,
          },
        });
        const result = await service.decideBonusClaim(payInput);
        expect(result).toEqual({
          claimId: 'claim-1',
          status: 'PAID',
          calculatedBonusUsd: '20.00',
          geoVerified: true,
          botCheckPassed: true,
          payoutDueAt: payoutDueAt.toISOString(),
        });
        expect(prisma.resellerViewBonusClaim.updateMany).toHaveBeenCalledWith({
          where: {
            id: 'claim-1',
            status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'] },
            payoutItemId: null,
          },
          data: expect.objectContaining({
            status: 'PAID',
            payoutMethod: 'SKRILL',
            payoutReference: 'SK-998877',
            paidAt: payInput.paidAt,
            paidBy: 'admin-1',
            // the original reviewer is kept
            reviewedBy: 'admin-0',
            reviewedAt,
            calculatedBonusUsd: '20.00',
          }),
        });
        expect(prisma.resellerAuditLog.create).toHaveBeenCalledWith({
          data: expect.objectContaining({ action: 'BONUS_CLAIM_PAID' }),
        });
      }
    );

    describe('USDT/TRC-20 (Milestone 6a)', () => {
      const usdtPay = {
        ...payInput,
        payoutMethod: 'USDT_TRC20' as const,
        payoutReference: 'ab'.repeat(32),
      };
      const approved = {
        status: 'APPROVED',
        verifiedOrganicViews: 4_000,
        targetGeoSharePct: { toString: () => '70.00' },
        botCheckPassed: true,
      };

      it('refuses with 422 PAYOUT_WALLET_MISSING while no wallet is registered', async () => {
        arrange({ claim: approved, wallet: null });
        await expect(service.decideBonusClaim(usdtPay)).rejects.toMatchObject({
          status: 422,
          response: expect.objectContaining({ code: 'PAYOUT_WALLET_MISSING' }),
        });
        expect(prisma.resellerViewBonusClaim.updateMany).not.toHaveBeenCalled();
      });

      it('pays to a registered wallet and records the TXID', async () => {
        arrange({
          claim: approved,
          wallet: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
        });
        const result = await service.decideBonusClaim(usdtPay);
        expect(result.status).toBe('PAID');
        expect(prisma.resellerViewBonusClaim.updateMany).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              payoutMethod: 'USDT_TRC20',
              payoutReference: usdtPay.payoutReference,
            }),
          })
        );
      });
    });

    it('can pay straight from SUBMITTED with the reviewed numbers in the same call', async () => {
      arrange({});
      const result = await service.decideBonusClaim({
        ...payInput,
        verifiedOrganicViews: 3_000,
        targetGeoSharePct: 65,
        botCheckPassed: true,
      });
      expect(result.calculatedBonusUsd).toBe('15.00');
      expect(prisma.resellerViewBonusClaim.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            reviewedBy: 'admin-1',
            status: 'PAID',
          }),
        })
      );
    });

    it('refuses to pay a claim whose stored bot check failed and that carries no new review (422)', async () => {
      arrange({
        claim: {
          status: 'UNDER_REVIEW',
          verifiedOrganicViews: 5_000,
          targetGeoSharePct: { toString: () => '80.00' },
          botCheckPassed: false,
        },
      });
      await expect(service.decideBonusClaim(payInput)).rejects.toMatchObject({
        status: 422,
        response: expect.objectContaining({ code: 'BONUS_NOT_ELIGIBLE' }),
      });
    });

    it('needs the verified numbers when the claim has none stored (400)', async () => {
      arrange({});
      await expect(service.decideBonusClaim(payInput)).rejects.toMatchObject({
        status: 400,
      });
    });

    it('maps a duplicate payout reference (P2002) to 409 DUPLICATE_PAYOUT_REFERENCE', async () => {
      arrange({
        claim: {
          status: 'APPROVED',
          verifiedOrganicViews: 4_000,
          targetGeoSharePct: { toString: () => '70.00' },
          botCheckPassed: true,
        },
      });
      prisma.resellerViewBonusClaim.updateMany.mockRejectedValue(
        Object.assign(new Error('unique'), { code: 'P2002' })
      );
      await expect(service.decideBonusClaim(payInput)).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({
          code: 'DUPLICATE_PAYOUT_REFERENCE',
        }),
      });
    });

    it('needs the payout method, reference and date even if the controller let them through', async () => {
      arrange({
        claim: {
          status: 'APPROVED',
          verifiedOrganicViews: 4_000,
          targetGeoSharePct: { toString: () => '70.00' },
          botCheckPassed: true,
        },
      });
      await expect(
        service.decideBonusClaim({ ...payInput, payoutReference: undefined })
      ).rejects.toMatchObject({ status: 400 });
    });
  });

  describe('REJECT', () => {
    it('needs a reason and clears the bonus', async () => {
      arrange({
        claim: {
          status: 'APPROVED',
          verifiedOrganicViews: 4_000,
          botCheckPassed: true,
          payoutDueAt: new Date('2026-12-25T09:30:00.000Z'),
        },
      });
      await expect(
        service.decideBonusClaim({
          claimId: 'claim-1',
          adminId: 'admin-1',
          action: 'REJECT',
        })
      ).rejects.toMatchObject({ status: 400 });

      const result = await service.decideBonusClaim({
        claimId: 'claim-1',
        adminId: 'admin-1',
        action: 'REJECT',
        rejectReason: 'Screenshot shows paid views',
      });
      expect(result).toMatchObject({
        status: 'REJECTED',
        calculatedBonusUsd: null,
        payoutDueAt: null,
      });
      expect(prisma.resellerViewBonusClaim.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'claim-1',
          status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'] },
          payoutItemId: null,
        },
        data: expect.objectContaining({
          status: 'REJECTED',
          calculatedBonusUsd: null,
          rejectReason: 'Screenshot shows paid views',
          payoutDueAt: null,
        }),
      });
      expect(prisma.resellerAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ action: 'BONUS_CLAIM_REJECTED' }),
      });
    });
  });
});
