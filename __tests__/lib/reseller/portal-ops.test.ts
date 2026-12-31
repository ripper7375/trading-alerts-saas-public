/**
 * @jest-environment node
 */

/**
 * The reseller dashboard DTO (Milestone 5): anonymized codes, no redeemer data, no ciphertext, no
 * admin identity, scoped by the reseller id of the session, the partner's own contract terms.
 */

jest.mock('server-only', () => ({}));

const mock = {
  contract: jest.fn(),
  contractMany: jest.fn(),
  codeGroup: jest.fn(),
  codeMany: jest.fn(),
  settlementMany: jest.fn(),
  videoMany: jest.fn(),
  claimMany: jest.fn(),
  claimGroup: jest.fn(),
  codeCount: jest.fn(),
  configMany: jest.fn(),
};
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    systemConfig: {
      findMany: (...a: unknown[]) => mock.configMany(...a),
    },
    resellerContract: {
      findFirst: (...a: unknown[]) => mock.contract(...a),
      findMany: (...a: unknown[]) => mock.contractMany(...a),
    },
    resellerCode: {
      groupBy: (...a: unknown[]) => mock.codeGroup(...a),
      findMany: (...a: unknown[]) => mock.codeMany(...a),
      count: (...a: unknown[]) => mock.codeCount(...a),
    },
    resellerSettlement: {
      findMany: (...a: unknown[]) => mock.settlementMany(...a),
    },
    resellerVideoSubmission: {
      findMany: (...a: unknown[]) => mock.videoMany(...a),
    },
    resellerProblemCase: { count: jest.fn() },
    resellerViewBonusClaim: {
      findMany: (...a: unknown[]) => mock.claimMany(...a),
      groupBy: (...a: unknown[]) => mock.claimGroup(...a),
    },
  },
}));

import {
  buildResellerDashboard,
  serializePortalCode,
} from '@/lib/reseller/portal-ops';

const NOW = new Date('2026-12-20T00:00:00.000Z');
const dec = (v: string) => ({ toString: () => v });
const context = {
  session: { user: { id: 'u1' } },
  reseller: {
    id: 'rs1',
    userId: 'u1',
    partnerHandle: 'TON',
    status: 'ACTIVE',
    complianceStrikes: 1,
    taxDocStatus: 'PENDING',
    utmUrl: 'https://davintrade.example/?utm=ton',
  },
} as never;

const codeRow = (over: Record<string, unknown>) => ({
  id: 'c1',
  sequenceLabel: 'TON-001',
  status: 'ACTIVE',
  code: 'DAVIN-TON-ABCDEFGHJK',
  redeemedAt: null,
  pendingExpiresAt: new Date('2027-01-01T00:00:00.000Z'),
  settlementId: null,
  unlockedAt: null,
  soldReportedAt: null,
  ...over,
});

beforeEach(() => {
  jest.resetAllMocks();
  (
    jest.requireMock('@/lib/db/prisma') as {
      prisma: { resellerProblemCase: { count: jest.Mock } };
    }
  ).prisma.resellerProblemCase.count.mockResolvedValue(0);
  mock.configMany.mockResolvedValue([]);
  mock.contract.mockResolvedValue({
    id: 'ct1',
    contractNumber: 'DT-001',
    status: 'ACTIVE',
    startDate: new Date('2026-12-01T00:00:00.000Z'),
    endDate: new Date('2027-01-01T00:00:00.000Z'),
    wholesalePriceUsd: dec('8.00'),
    codeDurationDays: 30,
    maxUnpaidCodes: 10,
    remittanceSlaHours: 48,
    viewBonusRatePer1kUsd: dec('1.00'),
    viewBonusCapUsd: dec('50.00'),
    viewBonusWindowDays: 30,
    viewBonusGraceDays: null,
    maxBonusVideosPerContract: null,
    allowedPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
    bonusGeoMode: 'VIEWS_AND_GEO',
    bonusGeoPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
    minGeoSharePct: dec('60.00'),
    eligibleCountries: ['US', 'GB'],
    terminationEffectiveAt: null,
  });
  mock.contractMany.mockResolvedValue([]);
  mock.codeGroup.mockResolvedValue([
    { status: 'PENDING_PAYMENT', _count: { _all: 3 } },
    { status: 'ACTIVE', _count: { _all: 2 } },
  ]);
  mock.codeMany.mockResolvedValue([]);
  mock.codeCount.mockResolvedValue(0);
  mock.settlementMany.mockResolvedValue([]);
  mock.videoMany.mockResolvedValue([]);
  mock.claimMany.mockResolvedValue([]);
  mock.claimGroup.mockResolvedValue([]);
});

describe('serializePortalCode', () => {
  it.each([
    ['PENDING_PAYMENT', true],
    ['ACTIVE', true],
    ['REDEEMED', false],
    ['REVOKED', false],
    ['EXPIRED', false],
  ])('shows the code itself for %s: %s', (status, visible) => {
    const dto = serializePortalCode(codeRow({ status }));
    expect(dto.code).toBe(visible ? 'DAVIN-TON-ABCDEFGHJK' : null);
  });

  it('carries the sale-report time (the remittance SLA anchor) as ISO, or null until reported', () => {
    expect(
      serializePortalCode(codeRow({ status: 'PENDING_PAYMENT' })).soldReportedAt
    ).toBeNull();
    expect(
      serializePortalCode(
        codeRow({
          status: 'PENDING_PAYMENT',
          soldReportedAt: new Date('2026-12-16T10:00:00.000Z'),
        })
      ).soldReportedAt
    ).toBe('2026-12-16T10:00:00.000Z');
  });

  it('the dashboard selects soldReportedAt for the session reseller codes', async () => {
    await buildResellerDashboard(context, NOW);

    expect(mock.codeMany.mock.calls[0]![0].select).toMatchObject({
      soldReportedAt: true,
    });
  });

  it('carries the redemption DATE only, and no redeemer field', () => {
    const dto = serializePortalCode(
      codeRow({
        status: 'REDEEMED',
        redeemedAt: new Date('2026-12-10T10:00:00.000Z'),
        // fields a careless select could let through: they must not survive serialization
        redeemedByUserId: 'user-secret',
        redeemerCountry: 'TH',
        subscriptionId: 'sub_1',
      } as never)
    );

    expect(dto.redeemedAt).toBe('2026-12-10T10:00:00.000Z');
    expect(JSON.stringify(dto)).not.toMatch(
      /user-secret|redeemedByUserId|redeemerCountry|subscriptionId|sub_1|"TH"/
    );
  });
});

describe('buildResellerDashboard', () => {
  it('scopes every query by the session reseller id', async () => {
    await buildResellerDashboard(context, NOW);

    for (const call of [
      mock.contract,
      mock.codeGroup,
      mock.codeMany,
      mock.settlementMany,
      mock.videoMany,
      mock.claimMany,
    ]) {
      expect(call.mock.calls[0]![0].where).toMatchObject({ resellerId: 'rs1' });
    }
  });

  it('never selects a redeemer column, an admin identity or a ciphertext in the code, settlement and video queries', async () => {
    await buildResellerDashboard(context, NOW);

    const codeSelect = JSON.stringify(mock.codeMany.mock.calls[0]![0].select);
    expect(codeSelect).not.toMatch(
      /redeemedByUserId|redeemerCountry|subscriptionId|settledWholesale|retailReference/
    );
    const settlementSelect = JSON.stringify(
      mock.settlementMany.mock.calls[0]![0].select
    );
    expect(settlementSelect).not.toMatch(
      /verifiedBy|proofSlipSha256|externalTransactionRef|stripe|notes/
    );
  });

  it('gives the partner their own contract terms under neutral names, counts and a countdown', async () => {
    const dto = await buildResellerDashboard(context, NOW);

    expect(dto.contract).toMatchObject({
      contractNumber: 'DT-001',
      codePriceUsd: '8.00',
      bonusRatePer1kUsd: '1.00',
      bonusCapUsd: '50.00',
      daysRemaining: 12,
      eligibleCountries: ['US', 'GB'],
    });
    expect(dto.inventory).toEqual({
      pendingPayment: 3,
      active: 2,
      redeemed: 0,
      revoked: 0,
      expired: 0,
      waitingCustomers: 0,
      openProblemCases: 0,
    });
    expect(dto.canPayByCard).toBe(true);
  });

  it('says whether claims are on, off unless both switches are', async () => {
    expect((await buildResellerDashboard(context, NOW)).claimsEnabled).toBe(
      false
    );
    mock.configMany.mockResolvedValue([
      { key: 'reseller_program_enabled', value: 'true' },
      { key: 'reseller_claim_enabled', value: 'true' },
    ]);
    expect((await buildResellerDashboard(context, NOW)).claimsEnabled).toBe(
      true
    );
  });

  it('says whether reviews are on', async () => {
    expect((await buildResellerDashboard(context, NOW)).reviewsEnabled).toBe(
      false
    );
    mock.configMany.mockResolvedValue([
      { key: 'reseller_program_enabled', value: 'true' },
      { key: 'reseller_reviews_enabled', value: 'true' },
    ]);
    expect((await buildResellerDashboard(context, NOW)).reviewsEnabled).toBe(
      true
    );
  });

  it('keeps ciphertext, admin identities and hashes out of the whole payload', async () => {
    mock.videoMany.mockResolvedValue([
      {
        id: 'v1',
        resellerId: 'rs1',
        contractId: 'ct1',
        platform: 'TIKTOK',
        title: 'Clip',
        captionText: null,
        draftUrl: 'https://x.test/d',
        publishedUrl: 'https://x.test/p',
        publishedAt: new Date('2026-12-01T00:00:00.000Z'),
        status: 'PUBLISHED',
        prePublishApproved: true,
        checkEducationalFraming: true,
        checkNoProfitGuarantee: true,
        checkNoExactSlCalls: true,
        checkNoFakeBalancesOrAi: true,
        checkCommercialDisclosed: true,
        checkAge18PlusTargeted: true,
        checkUtmLinkPlaced: true,
        reviewedBy: 'admin-secret-id',
        reviewedAt: new Date('2026-11-30T00:00:00.000Z'),
        reviewNotes: null,
        sparkAdsRequestedAt: null,
        sparkAdsAuthCodeEncrypted: 'CIPHERTEXT-SPARK',
        sparkAdsExpiresAt: new Date('2027-01-15T00:00:00.000Z'),
        metaPartnershipCodeEncrypted: null,
        metaPartnershipExpiresAt: null,
        createdAt: new Date('2026-11-29T00:00:00.000Z'),
        updatedAt: new Date('2026-12-01T00:00:00.000Z'),
      },
    ]);
    mock.claimMany.mockResolvedValue([]);
    mock.contractMany.mockResolvedValue([
      { id: 'ct1', viewBonusWindowDays: 30 },
    ]);

    const dto = await buildResellerDashboard(context, NOW);
    const json = JSON.stringify(dto);

    expect(json).not.toMatch(/CIPHERTEXT|admin-secret-id|reviewedBy/);
    expect(dto.videos[0]).toMatchObject({
      hasSparkAdsCode: true,
      hasMetaPartnershipCode: false,
      canClaimBonus: false,
    });
    // published 2026-12-01 + 30 days = 2026-12-31: not yet claimable on 2026-12-20
    expect(dto.videos[0]!.claimOpensAt).toBe('2026-12-31T00:00:00.000Z');
  });

  it('a claim can be filed once the window has elapsed and none is open', async () => {
    mock.videoMany.mockResolvedValue([
      {
        id: 'v1',
        resellerId: 'rs1',
        contractId: 'ct1',
        platform: 'TIKTOK',
        title: 'Clip',
        captionText: null,
        draftUrl: null,
        publishedUrl: 'https://x.test/p',
        publishedAt: new Date('2026-11-01T00:00:00.000Z'),
        status: 'PUBLISHED',
        prePublishApproved: true,
        checkEducationalFraming: true,
        checkNoProfitGuarantee: true,
        checkNoExactSlCalls: true,
        checkNoFakeBalancesOrAi: true,
        checkCommercialDisclosed: true,
        checkAge18PlusTargeted: true,
        checkUtmLinkPlaced: true,
        reviewedBy: null,
        reviewedAt: new Date('2026-10-30T00:00:00.000Z'),
        reviewNotes: null,
        sparkAdsRequestedAt: null,
        sparkAdsAuthCodeEncrypted: null,
        sparkAdsExpiresAt: null,
        metaPartnershipCodeEncrypted: null,
        metaPartnershipExpiresAt: null,
        createdAt: new Date('2026-10-29T00:00:00.000Z'),
        updatedAt: new Date('2026-11-01T00:00:00.000Z'),
      },
    ]);
    mock.contractMany.mockResolvedValue([
      { id: 'ct1', viewBonusWindowDays: 30 },
    ]);

    const dto = await buildResellerDashboard(context, NOW);

    expect(dto.videos[0]!.canClaimBonus).toBe(true);
  });

  it('shows the claim deadline and the cap usage, and withholds the claim when either is spent', async () => {
    const publishedAt = new Date('2026-11-01T00:00:00.000Z');
    const videoRow = {
      id: 'v1',
      resellerId: 'rs1',
      contractId: 'ct1',
      platform: 'TIKTOK',
      title: 'Clip',
      publishedAt,
      status: 'PUBLISHED',
      prePublishApproved: true,
      reviewedAt: null,
      createdAt: publishedAt,
      updatedAt: publishedAt,
    };
    mock.videoMany.mockResolvedValue([videoRow]);
    const terms = {
      id: 'ct1',
      viewBonusWindowDays: 30,
      viewBonusGraceDays: null as number | null,
      maxBonusVideosPerContract: null as number | null,
    };
    const on = async (over: Partial<typeof terms>) => {
      mock.contractMany.mockResolvedValue([{ ...terms, ...over }]);
      return (await buildResellerDashboard(context, NOW)).videos[0]!;
    };

    // opened 2026-12-01; NOW is 2026-12-20
    await expect(on({})).resolves.toMatchObject({
      claimClosesAt: null,
      canClaimBonus: true,
    });
    await expect(on({ viewBonusGraceDays: 30 })).resolves.toMatchObject({
      claimClosesAt: '2026-12-31T00:00:00.000Z',
      canClaimBonus: true,
    });
    await expect(on({ viewBonusGraceDays: 7 })).resolves.toMatchObject({
      claimClosesAt: '2026-12-08T00:00:00.000Z',
      canClaimBonus: false,
    });

    mock.claimGroup.mockResolvedValue([
      { contractId: 'ct1', _count: { _all: 2 } },
    ]);
    await expect(on({ maxBonusVideosPerContract: 3 })).resolves.toMatchObject({
      canClaimBonus: true,
    });
    await expect(on({ maxBonusVideosPerContract: 2 })).resolves.toMatchObject({
      canClaimBonus: false,
    });
    expect(mock.claimGroup).toHaveBeenCalledWith({
      by: ['contractId'],
      where: { resellerId: 'rs1', status: { not: 'REJECTED' } },
      _count: { _all: true },
    });
    expect((await buildResellerDashboard(context, NOW)).contract).toMatchObject(
      {
        bonusGeoMode: 'VIEWS_AND_GEO',
        bonusGraceDays: null,
        maxBonusVideos: null,
        bonusVideosUsed: 2,
        allowedPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
      }
    );
  });

  it('has no contract block and cannot pay when the reseller has no live contract', async () => {
    mock.contract.mockResolvedValue(null);

    const dto = await buildResellerDashboard(context, NOW);

    expect(dto.contract).toBeNull();
    expect(dto.canPayByCard).toBe(false);
  });
});

describe('buyers who registered a code (claim on redeem)', () => {
  const at = new Date('2026-12-19T03:00:00.000Z');

  it.each(['PENDING_PAYMENT', 'ACTIVE'])(
    'shows since when a customer waits on a %s code, never who',
    (status) => {
      const dto = serializePortalCode({
        ...codeRow({ status }),
        claimedAt: at,
        ...({ claimedByUserId: 'buyer-1' } as object),
      });
      expect(dto.customerWaitingSince).toBe(at.toISOString());
      expect(JSON.stringify(dto)).not.toContain('buyer-1');
    }
  );

  it('shows nothing once the code is redeemed or unclaimed', () => {
    expect(
      serializePortalCode({ ...codeRow({ status: 'REDEEMED' }), claimedAt: at })
        .customerWaitingSince
    ).toBeNull();
    expect(serializePortalCode(codeRow({})).customerWaitingSince).toBeNull();
  });

  it('counts the waiting customers for the overview', async () => {
    mock.codeCount.mockResolvedValue(2);
    const dashboard = await buildResellerDashboard(context);
    expect(dashboard.inventory.waitingCustomers).toBe(2);
    expect(mock.codeCount).toHaveBeenCalledWith({
      where: {
        resellerId: 'rs1',
        claimedByUserId: { not: null },
        status: { in: ['PENDING_PAYMENT', 'ACTIVE'] },
      },
    });
  });
});
