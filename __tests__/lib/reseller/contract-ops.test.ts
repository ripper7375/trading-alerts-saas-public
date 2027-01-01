/**
 * @jest-environment node
 */

/**
 * Reseller contract operations (Milestone 3): the live-subscription conflict guard, the Schedule A
 * snapshot and its hash, the fail-closed pricing, the 7-day notice and the renewal rules.
 */

jest.mock('server-only', () => ({}));

const mockPricing = jest.fn();
const mockSettings = jest.fn();
jest.mock('@/lib/reseller/config', () => ({
  requireResellerPricing: () => mockPricing(),
  getResellerSettings: () => mockSettings(),
}));
const mockStorage = {
  putResellerObject: jest.fn(),
  deleteResellerObject: jest.fn(),
};
jest.mock('@/lib/reseller/storage', () => ({
  ...jest.requireActual('@/lib/reseller/storage'),
  putResellerObject: (...a: unknown[]) => mockStorage.putResellerObject(...a),
  deleteResellerObject: (...a: unknown[]) =>
    mockStorage.deleteResellerObject(...a),
}));

const mockDb: Record<string, Record<string, jest.Mock>> = {
  resellerProfile: { findUnique: jest.fn(), update: jest.fn() },
  resellerContract: {
    findUnique: jest.fn(),
    findUniqueOrThrow: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  resellerAuditLog: { create: jest.fn() },
  resellerCode: { updateMany: jest.fn() },
  resellerSettlement: { updateMany: jest.fn() },
  subscription: {
    findUnique: jest.fn(),
    upsert: jest.fn(),
    updateMany: jest.fn(),
  },
  user: { update: jest.fn() },
};
const mockTransaction = jest.fn((fn: (tx: unknown) => unknown) => fn(mockDb));
jest.mock('@/lib/db/prisma', () => ({
  prisma: new Proxy(
    {},
    {
      get: (_t, key: string) =>
        key === '$transaction' ? mockTransaction : mockDb[key],
    }
  ),
}));

import {
  DEFAULT_NEW_CONTRACT_TEMPLATE_VERSION,
  computeScheduleASha256,
} from '@/lib/reseller/agreement-template';
import {
  activateContract,
  createDraftContract,
  scheduleATermsOf,
  serveTerminationNotice,
  subscriptionConflict,
} from '@/lib/reseller/contract-ops';

const NOW = new Date('2026-12-16T00:00:00.000Z');
const FUTURE = new Date('2027-06-01T00:00:00.000Z');
const D = (v: string) => ({ toString: () => v, toFixed: () => v });

beforeEach(() => {
  jest.clearAllMocks();
  mockStorage.putResellerObject.mockResolvedValue(undefined);
  mockStorage.deleteResellerObject.mockResolvedValue(undefined);
  mockTransaction.mockImplementation((fn: (tx: unknown) => unknown) =>
    fn(mockDb)
  );
});

describe('subscriptionConflict', () => {
  const base = {
    stripeSubscriptionId: null,
    status: 'ACTIVE',
    expiresAt: null,
    billingProvider: null,
  };

  it('allows a creator with no row, a dead row, or an old comp row', () => {
    expect(subscriptionConflict(null, NOW)).toBeNull();
    expect(
      subscriptionConflict({ ...base, status: 'CANCELED' }, NOW)
    ).toBeNull();
    expect(
      subscriptionConflict(
        { ...base, billingProvider: 'RESELLER_COMP', expiresAt: FUTURE },
        NOW
      )
    ).toBeNull();
    expect(
      subscriptionConflict(
        {
          ...base,
          billingProvider: 'SKRILL',
          expiresAt: new Date(NOW.getTime() - 1),
        },
        NOW
      )
    ).toBeNull();
  });

  it.each(['ACTIVE', 'TRIALING', 'PAST_DUE', 'UNPAID'])(
    '409 CREATOR_HAS_LIVE_STRIPE_SUB for a %s card subscription',
    (status) => {
      expect(
        subscriptionConflict(
          { ...base, stripeSubscriptionId: 'sub_1', status },
          NOW
        )
      ).toBe('CREATOR_HAS_LIVE_STRIPE_SUB');
    }
  );

  it('also refuses a cancelled card row that still runs to a future date', () => {
    expect(
      subscriptionConflict(
        {
          ...base,
          stripeSubscriptionId: 'sub_1',
          status: 'CANCELED',
          expiresAt: FUTURE,
        },
        NOW
      )
    ).toBe('CREATOR_HAS_LIVE_STRIPE_SUB');
  });

  it('refuses a live prepaid plan so a paid plan is never overwritten', () => {
    expect(
      subscriptionConflict(
        { ...base, billingProvider: 'BANK_TRANSFER', expiresAt: FUTURE },
        NOW
      )
    ).toBe('CREATOR_HAS_LIVE_PREPAID_PLAN');
    expect(
      subscriptionConflict(
        { ...base, billingProvider: 'RESELLER_CODE', expiresAt: FUTURE },
        NOW
      )
    ).toBe('CREATOR_HAS_LIVE_PREPAID_PLAN');
  });
});

describe('createDraftContract', () => {
  const input = {
    startDate: new Date('2027-01-01T00:00:00.000Z'),
    endDate: new Date('2027-12-31T00:00:00.000Z'),
    agreementLanguage: 'EN' as const,
    governingJurisdiction: 'Wyoming, USA',
    localCourtVenue: 'Bangkok',
  };
  const setting = (value: unknown) => ({ value, source: 'database', key: 'k' });

  beforeEach(() => {
    mockPricing.mockResolvedValue({
      wholesalePriceUsd: 20,
      retailPriceUsd: 30,
      viewBonusRatePer1kUsd: 1,
      viewBonusCapUsd: 50,
    });
    mockSettings.mockResolvedValue({
      settings: {
        codeDurationDays: setting(30),
        defaultBatchSize: setting(5),
        maxUnpaidCodes: setting(10),
        pendingCodeTtlDays: setting(30),
        remittanceSlaHours: setting(48),
        viewBonusWindowDays: setting(30),
        minGeoSharePct: setting(70),
        eligibleCountries: setting(['TH', 'VN']),
        // deliberately not the legacy values: a v3.1 draft must ignore all six
        viewBonusGraceDays: setting(9),
        bonusGeoMode: setting('VIEWS_ONLY'),
        bonusGeoPlatforms: setting(['X']),
        allowedPlatforms: setting(['X', 'TIKTOK', 'FACEBOOK_REELS']),
        maxBonusVideosPerContract: setting(4),
        bonusMinPayoutUsd: setting(25),
      },
    });
    mockDb['resellerProfile']!['findUnique']!.mockResolvedValue({
      id: 'res1',
      status: 'ACTIVE',
    });
    mockDb['resellerContract']!['count']!.mockResolvedValue(0);
    mockDb['resellerContract']!['create']!.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'con1',
        ...data,
        eligibleCountries: data['eligibleCountries'],
        createdAt: NOW,
        startDate: data['startDate'],
        endDate: data['endDate'],
      })
    );
    mockDb['resellerAuditLog']!['create']!.mockResolvedValue({});
  });

  it('fails closed with the pricing error and writes nothing', async () => {
    const { ResellerPricingUnsetError } = jest.requireActual(
      '@/lib/reseller/config'
    ) as {
      ResellerPricingUnsetError: new (keys: string[]) => Error;
    };
    mockPricing.mockRejectedValue(
      new ResellerPricingUnsetError(['reseller_wholesale_price_usd'])
    );
    await expect(
      createDraftContract('res1', input, 'adm', null)
    ).rejects.toThrow(/pricing/i);
    expect(mockDb['resellerContract']!['create']).not.toHaveBeenCalled();
    expect(mockDb['resellerProfile']!['findUnique']).not.toHaveBeenCalled();
  });

  it('snapshots every Schedule A figure explicitly and binds them with the hash', async () => {
    const dto = await createDraftContract('res1', input, 'adm', '203.0.113.1');
    const data = mockDb['resellerContract']!['create']!.mock.calls[0]![0].data;

    expect(data).toMatchObject({
      status: 'DRAFT',
      pricingMode: 'CONTRACT_LOCKED',
      wholesalePriceUsd: 20,
      retailPriceUsd: 30,
      viewBonusRatePer1kUsd: 1,
      viewBonusCapUsd: 50,
      codeDurationDays: 30,
      initialBatchSize: 5,
      maxUnpaidCodes: 10,
      pendingCodeTtlDays: 30,
      remittanceSlaHours: 48,
      viewBonusWindowDays: 30,
      minGeoSharePct: 70,
      eligibleCountries: ['TH', 'VN'],
      agreementTemplateVersion: DEFAULT_NEW_CONTRACT_TEMPLATE_VERSION,
      agreementLanguage: 'EN',
      governingJurisdiction: 'Wyoming, USA',
      localCourtVenue: 'Bangkok',
      createdBy: 'adm',
    });
    expect(data.contractNumber).toBe('DT-RSL-2027-0001');
    expect(data.scheduleASha256).toMatch(/^[0-9a-f]{64}$/);
    // the stored hash is what the stored figures hash to
    expect(
      computeScheduleASha256(
        scheduleATermsOf({
          ...data,
          wholesalePriceUsd: D('20.00'),
          retailPriceUsd: D('30.00'),
          viewBonusRatePer1kUsd: D('1.00'),
          viewBonusCapUsd: D('50.00'),
          minGeoSharePct: D('70.00'),
        })
      )
    ).toBe(data.scheduleASha256);
    expect(dto.status).toBe('DRAFT');
    expect(mockDb['resellerAuditLog']!['create']).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'CONTRACT_DRAFTED',
        ipAddress: '203.0.113.1',
      }),
    });
  });

  it('refuses a renewal that starts before the contract it renews ends, or renews a non-active one', async () => {
    mockDb['resellerContract']!['findUnique']!.mockResolvedValue({
      resellerId: 'res1',
      status: 'ACTIVE',
      endDate: new Date('2027-03-01T00:00:00.000Z'),
    });
    await expect(
      createDraftContract(
        'res1',
        { ...input, renewedFromContractId: 'old' },
        'adm',
        null
      )
    ).rejects.toMatchObject({ code: 'RENEWAL_OVERLAP', status: 409 });

    mockDb['resellerContract']!['findUnique']!.mockResolvedValue({
      resellerId: 'res1',
      status: 'EXPIRED',
      endDate: new Date('2026-01-01T00:00:00.000Z'),
    });
    await expect(
      createDraftContract(
        'res1',
        { ...input, renewedFromContractId: 'old' },
        'adm',
        null
      )
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });

    mockDb['resellerContract']!['findUnique']!.mockResolvedValue({
      resellerId: 'someone-else',
      status: 'ACTIVE',
      endDate: new Date('2026-01-01T00:00:00.000Z'),
    });
    await expect(
      createDraftContract(
        'res1',
        { ...input, renewedFromContractId: 'old' },
        'adm',
        null
      )
    ).rejects.toMatchObject({ status: 404 });
  });

  it('gives a v3.1 draft the terms that wording states, whatever the settings say', async () => {
    await createDraftContract('res1', input, 'adm', null);
    const data = mockDb['resellerContract']!['create']!.mock.calls[0]![0].data;
    expect(data).toMatchObject({
      agreementTemplateVersion: 'v3.1',
      allowedPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
      bonusGeoMode: 'VIEWS_AND_GEO',
      bonusGeoPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
      viewBonusGraceDays: null,
      maxBonusVideosPerContract: null,
      bonusPayoutTerms: 'PER_CLAIM_7BD',
      bonusEvidenceMode: 'IMAGE_SCREENSHOT',
      bonusMinPayoutUsd: '0.00',
    });
  });

  it('copies the SystemConfig figures into a v3.3 draft and hashes them', async () => {
    await createDraftContract('res1', input, 'adm', null, 'v3.3');
    const data = mockDb['resellerContract']!['create']!.mock.calls[0]![0].data;
    expect(data).toMatchObject({
      agreementTemplateVersion: 'v3.3',
      allowedPlatforms: ['FACEBOOK_REELS', 'TIKTOK', 'X'],
      bonusGeoMode: 'VIEWS_ONLY',
      bonusGeoPlatforms: ['X'],
      viewBonusGraceDays: 9,
      maxBonusVideosPerContract: 4,
      bonusPayoutTerms: 'MONTHLY_5TH_BY_10TH',
      bonusEvidenceMode: 'VIDEO_RECORDING',
      bonusMinPayoutUsd: '25.00',
    });
    expect(
      computeScheduleASha256(
        scheduleATermsOf({
          ...data,
          wholesalePriceUsd: D('20.00'),
          retailPriceUsd: D('30.00'),
          viewBonusRatePer1kUsd: D('1.00'),
          viewBonusCapUsd: D('50.00'),
          minGeoSharePct: D('70.00'),
          bonusMinPayoutUsd: D('25.00'),
        })
      )
    ).toBe(data.scheduleASha256);
  });

  it('refuses a v3.3 draft when the stored video cap is unreadable (never "no limit")', async () => {
    const resolved = await mockSettings();
    resolved.settings.maxBonusVideosPerContract = {
      value: null,
      source: 'invalid',
      key: 'k',
    };
    mockSettings.mockResolvedValue(resolved);
    await expect(
      createDraftContract('res1', input, 'adm', null, 'v3.3')
    ).rejects.toMatchObject({ status: 503, code: 'RESELLER_SETTINGS_INVALID' });
    expect(mockDb['resellerContract']!['create']).not.toHaveBeenCalled();
  });

  it('retries the contract number when two admins race', async () => {
    mockDb['resellerContract']!['create']!.mockRejectedValueOnce(
      Object.assign(new Error('dup'), { code: 'P2002' })
    ).mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'c',
        ...data,
        createdAt: NOW,
      })
    );
    mockDb['resellerContract']!['count']!.mockResolvedValueOnce(
      0
    ).mockResolvedValueOnce(1);
    await createDraftContract('res1', input, 'adm', null);
    const numbers = mockDb['resellerContract']!['create']!.mock.calls.map(
      (c) => c[0].data.contractNumber
    );
    expect(numbers).toEqual(['DT-RSL-2027-0001', 'DT-RSL-2027-0002']);
  });
});

describe('activateContract refusals (nothing is stored when the request is wrong)', () => {
  const draft = {
    id: 'con1',
    resellerId: 'res1',
    status: 'DRAFT',
    startDate: new Date('2027-01-01T00:00:00.000Z'),
    endDate: new Date('2027-12-31T00:00:00.000Z'),
    agreementTemplateVersion: DEFAULT_NEW_CONTRACT_TEMPLATE_VERSION,
    agreementLanguage: 'EN',
    wholesalePriceUsd: D('20.00'),
    retailPriceUsd: D('30.00'),
    codeDurationDays: 30,
    initialBatchSize: 5,
    maxUnpaidCodes: 10,
    pendingCodeTtlDays: 30,
    remittanceSlaHours: 48,
    viewBonusRatePer1kUsd: D('1.00'),
    viewBonusCapUsd: D('50.00'),
    viewBonusWindowDays: 30,
    minGeoSharePct: D('70.00'),
    eligibleCountries: ['TH'],
    governingJurisdiction: 'Wyoming, USA',
    localCourtVenue: 'Bangkok',
    allowedPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
    bonusGeoMode: 'VIEWS_AND_GEO',
    bonusGeoPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
    viewBonusGraceDays: null,
    maxBonusVideosPerContract: null,
    bonusPayoutTerms: 'PER_CLAIM_7BD',
    bonusEvidenceMode: 'IMAGE_SCREENSHOT',
    bonusMinPayoutUsd: D('0.00'),
    renewedFromContractId: null,
    scheduleASha256: '',
  };
  draft.scheduleASha256 = computeScheduleASha256(scheduleATermsOf(draft));
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2, 3]);
  const input = {
    contractId: 'con1',
    signedAt: new Date('2026-12-15T00:00:00.000Z'),
    signerName: 'Ton',
    signerEmail: 'ton@example.com',
    agreementTemplateVersion: DEFAULT_NEW_CONTRACT_TEMPLATE_VERSION,
    scheduleASha256: draft.scheduleASha256,
  };

  beforeEach(() => {
    mockDb['resellerContract']!['findUnique']!.mockResolvedValue(draft);
    mockDb['resellerProfile']!['findUnique']!.mockResolvedValue({
      id: 'res1',
      userId: 'user1',
      status: 'PENDING_ONBOARDING',
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('needs the signed PDF and refuses a file that is not a PDF', async () => {
    await expect(
      activateContract('res1', input, null, 'adm', null)
    ).rejects.toMatchObject({
      code: 'SIGNED_DOCUMENT_REQUIRED',
    });
    await expect(
      activateContract(
        'res1',
        input,
        new TextEncoder().encode('<html>'),
        'adm',
        null
      )
    ).rejects.toMatchObject({ code: 'NOT_A_PDF' });
    expect(mockStorage.putResellerObject).not.toHaveBeenCalled();
  });

  it('refuses a Schedule A hash that is not the stored figures, and a template version mismatch', async () => {
    await expect(
      activateContract(
        'res1',
        { ...input, scheduleASha256: 'f'.repeat(64) },
        pdf,
        'adm',
        null
      )
    ).rejects.toMatchObject({ code: 'SCHEDULE_A_MISMATCH' });
    await expect(
      activateContract(
        'res1',
        { ...input, agreementTemplateVersion: 'v0' },
        pdf,
        'adm',
        null
      )
    ).rejects.toMatchObject({ code: 'TEMPLATE_VERSION_MISMATCH' });
    expect(mockStorage.putResellerObject).not.toHaveBeenCalled();
  });

  it("refuses a non-draft, another reseller's contract, a suspended reseller and a future signing date", async () => {
    mockDb['resellerContract']!['findUnique']!.mockResolvedValue({
      ...draft,
      status: 'ACTIVE',
    });
    await expect(
      activateContract('res1', input, pdf, 'adm', null)
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    mockDb['resellerContract']!['findUnique']!.mockResolvedValue({
      ...draft,
      resellerId: 'other',
    });
    await expect(
      activateContract('res1', input, pdf, 'adm', null)
    ).rejects.toMatchObject({ status: 404 });
    mockDb['resellerContract']!['findUnique']!.mockResolvedValue(draft);
    mockDb['resellerProfile']!['findUnique']!.mockResolvedValue({
      id: 'res1',
      userId: 'u',
      status: 'SUSPENDED',
    });
    await expect(
      activateContract('res1', input, pdf, 'adm', null)
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    mockDb['resellerProfile']!['findUnique']!.mockResolvedValue({
      id: 'res1',
      userId: 'u',
      status: 'ACTIVE',
    });
    await expect(
      activateContract(
        'res1',
        { ...input, signedAt: new Date(Date.now() + 86_400_000) },
        pdf,
        'adm',
        null
      )
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('409 CREATOR_HAS_LIVE_STRIPE_SUB rolls back and removes the stored PDF', async () => {
    mockDb['subscription']!['findUnique']!.mockResolvedValue({
      stripeSubscriptionId: 'sub_1',
      status: 'ACTIVE',
      expiresAt: null,
      billingProvider: null,
    });
    await expect(
      activateContract('res1', input, pdf, 'adm', null)
    ).rejects.toMatchObject({
      status: 409,
      code: 'CREATOR_HAS_LIVE_STRIPE_SUB',
    });
    expect(mockStorage.putResellerObject).toHaveBeenCalledTimes(1);
    expect(mockStorage.deleteResellerObject).toHaveBeenCalledTimes(1); // no orphan PDF
    expect(mockDb['subscription']!['upsert']).not.toHaveBeenCalled();
    expect(mockDb['resellerContract']!['update']).not.toHaveBeenCalled();
  });

  it('activates a first contract: comp PRO plan with amountUsd 0, tier PRO, profile ACTIVE, audit row', async () => {
    mockDb['subscription']!['findUnique']!.mockResolvedValue(null);
    mockDb['subscription']!['upsert']!.mockResolvedValue({ id: 'sub1' });
    mockDb['user']!['update']!.mockResolvedValue({});
    mockDb['resellerContract']!['update']!.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        ...draft,
        ...data,
        contractNumber: 'DT-RSL-2027-0001',
        createdAt: NOW,
      })
    );
    mockDb['resellerProfile']!['update']!.mockResolvedValue({});
    mockDb['resellerAuditLog']!['create']!.mockResolvedValue({});

    const result = await activateContract('res1', input, pdf, 'adm', null);

    expect(result.outcome).toBe('ACTIVE');
    const plan = mockDb['subscription']!['upsert']!.mock.calls[0]![0].create;
    expect(plan).toMatchObject({
      userId: 'user1',
      billingProvider: 'RESELLER_COMP',
      prepaidReference: 'con1',
      planType: 'MONTHLY',
      amountUsd: 0,
      status: 'ACTIVE',
      expiresAt: draft.endDate,
      stripeSubscriptionId: null,
    });
    expect(mockDb['user']!['update']).toHaveBeenCalledWith({
      where: { id: 'user1' },
      data: { tier: 'PRO' },
    });
    expect(mockDb['resellerContract']!['update']).toHaveBeenCalledWith({
      where: { id: 'con1' },
      data: expect.objectContaining({
        status: 'ACTIVE',
        signedAt: input.signedAt,
        signerName: 'Ton',
        signerEmail: 'ton@example.com',
        signedDocumentKey: expect.stringMatching(
          /^reseller-contracts\/con1\/[0-9a-f]{16}\.pdf$/
        ),
      }),
    });
    expect(mockDb['resellerProfile']!['update']).toHaveBeenCalledWith({
      where: { id: 'res1' },
      data: { status: 'ACTIVE' },
    });
  });

  it('a future renewal is SCHEDULED (the cron hands over at the end date)', async () => {
    // The draft's start date is fixed, so the clock is too: it stays in the future.
    jest.useFakeTimers({ now: NOW, advanceTimers: true });
    mockDb['resellerContract']!['findUnique']!.mockResolvedValueOnce({
      ...draft,
      renewedFromContractId: 'old',
    }).mockResolvedValueOnce({
      id: 'old',
      resellerId: 'res1',
      status: 'ACTIVE',
      endDate: new Date('2026-12-31T00:00:00.000Z'),
    });
    mockDb['resellerContract']!['update']!.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        ...draft,
        ...data,
        createdAt: NOW,
      })
    );
    mockDb['resellerAuditLog']!['create']!.mockResolvedValue({});
    const result = await activateContract('res1', input, pdf, 'adm', null);
    expect(result.outcome).toBe('SCHEDULED');
    expect(mockDb['subscription']!['upsert']).not.toHaveBeenCalled();
    expect(mockDb['resellerContract']!['update']).toHaveBeenCalledTimes(1);
  });
});

describe('serveTerminationNotice', () => {
  const stub = (over: Record<string, unknown> = {}) =>
    mockDb['resellerContract']!['findUnique']!.mockResolvedValue({
      id: 'con1',
      resellerId: 'res1',
      status: 'ACTIVE',
      terminationNoticeAt: null,
      ...over,
    });

  it('404s a contract of another reseller (no probing), 409s a repeat or a non-active contract', async () => {
    stub({ resellerId: 'other' });
    await expect(
      serveTerminationNotice('res1', 'con1', 'COMPANY', 'adm', null)
    ).rejects.toMatchObject({ status: 404 });
    stub({ terminationNoticeAt: NOW });
    await expect(
      serveTerminationNotice('res1', 'con1', 'COMPANY', 'adm', null)
    ).rejects.toMatchObject({ code: 'NOTICE_ALREADY_SERVED' });
    stub({ status: 'EXPIRED' });
    await expect(
      serveTerminationNotice('res1', 'con1', 'COMPANY', 'adm', null)
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });

  it('sets notice now and effective exactly 7 days later, conditionally', async () => {
    stub();
    mockDb['resellerContract']!['updateMany']!.mockResolvedValue({ count: 1 });
    mockDb['resellerContract']!['findUniqueOrThrow']!.mockResolvedValue({
      id: 'con1',
      contractNumber: 'DT-RSL-2027-0001',
      startDate: NOW,
      endDate: FUTURE,
      createdAt: NOW,
      eligibleCountries: [],
      wholesalePriceUsd: D('1'),
      retailPriceUsd: D('1'),
      viewBonusRatePer1kUsd: D('1'),
      viewBonusCapUsd: D('1'),
      minGeoSharePct: D('70'),
    });
    mockDb['resellerAuditLog']!['create']!.mockResolvedValue({});

    await serveTerminationNotice('res1', 'con1', 'RESELLER', 'adm', null);

    const call = mockDb['resellerContract']!['updateMany']!.mock.calls[0]![0];
    expect(call.where).toEqual({
      id: 'con1',
      status: 'ACTIVE',
      terminationNoticeAt: null,
    });
    const { terminationNoticeAt, terminationEffectiveAt, terminatingParty } =
      call.data;
    expect(terminatingParty).toBe('RESELLER');
    expect(
      terminationEffectiveAt.getTime() - terminationNoticeAt.getTime()
    ).toBe(7 * 86_400_000);
  });
});
