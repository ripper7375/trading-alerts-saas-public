/**
 * @jest-environment node
 */

/**
 * Reseller admin DTOs (Milestone 3, C-11): payout and tax details are only ever MASKED, the
 * ciphertext columns and private R2 keys never reach a response.
 */

import { encryptPaymentDetails } from '@/lib/affiliate/payment-details-crypto';
import {
  RESELLER_PROFILE_SELECT,
  maskAccount,
  serializeResellerAudit,
  serializeResellerCode,
  serializeResellerContract,
  serializeResellerProfile,
  serializeResellerSettlement,
  type ResellerProfileRow,
} from '@/lib/reseller/serializers';

const D = (s: string) => ({ toString: () => s, toFixed: () => s });
const NOW = new Date('2026-12-16T00:00:00.000Z');

function profile(over: Partial<ResellerProfileRow> = {}): ResellerProfileRow {
  return {
    id: 'res1',
    userId: 'user1',
    partnerHandle: 'TON',
    nextCodeSequence: 3,
    fullLegalName: 'Ton Creator',
    entityName: null,
    country: 'TH',
    primaryChannelUrl: 'https://www.tiktok.com/@ton',
    primaryPlatform: 'TIKTOK',
    contactEmail: 'ton@example.com',
    messagingChannel: 'LINE',
    messagingHandle: 'ton',
    utmUrl: 'https://davintrade.com/?utm_source=ton',
    payoutMethod: 'SKRILL',
    payoutDetailsEncrypted: encryptPaymentDetails({
      account: 'secret.person@gmail.com',
    }),
    payoutDetailsUpdatedAt: NOW,
    taxDocStatus: 'PENDING',
    taxIdEncrypted: encryptPaymentDetails({ taxId: '123-45-6789' }),
    taxDocKey: 'reseller-tax-docs/res1/0123456789abcdef.pdf',
    status: 'ACTIVE',
    complianceStrikes: 0,
    suspendedAt: null,
    suspensionReason: null,
    notes: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  };
}

describe('maskAccount', () => {
  it('masks an e-mail and a plain id', () => {
    expect(maskAccount('secret.person@gmail.com')).toBe('s***@g***.com');
    expect(maskAccount('1234567890')).toBe('••••7890');
    expect(maskAccount('abc')).toBe('••••');
  });
});

describe('serializeResellerProfile', () => {
  const dto = serializeResellerProfile(profile());
  const json = JSON.stringify(dto);

  it('shows masked payout and tax values only', () => {
    expect(dto.payoutDetailsMasked).toBe('s***@g***.com');
    expect(dto.taxIdMasked).toBe('••••6789');
    expect(json).not.toContain('secret.person');
    expect(json).not.toContain('123-45');
  });

  it('carries no ciphertext column, no spread of the row and no object key', () => {
    expect(Object.keys(dto)).not.toContain('payoutDetailsEncrypted');
    expect(Object.keys(dto)).not.toContain('taxIdEncrypted');
    expect(Object.keys(dto)).not.toContain('taxDocKey');
    expect(json).not.toMatch(/v1:[0-9a-f]{24}:/); // the ciphertext format
    expect(json).not.toContain('reseller-tax-docs/');
    expect(dto.hasTaxDocument).toBe(true);
  });

  it('says nothing is on file for null columns, and "on file" for an unreadable one', () => {
    const none = serializeResellerProfile(
      profile({
        payoutDetailsEncrypted: null,
        taxIdEncrypted: null,
        taxDocKey: null,
      })
    );
    expect(none.payoutDetailsMasked).toBeNull();
    expect(none.taxIdMasked).toBeNull();
    expect(none.hasTaxDocument).toBe(false);
    const broken = serializeResellerProfile(
      profile({ payoutDetailsEncrypted: 'v1:garbage' })
    );
    expect(broken.payoutDetailsMasked).toBe('••••');
  });

  it('the select asks for the ciphertext only so it can be masked here', () => {
    expect(RESELLER_PROFILE_SELECT.payoutDetailsEncrypted).toBe(true);
    expect(RESELLER_PROFILE_SELECT.taxIdEncrypted).toBe(true);
  });
});

describe('the other DTOs hide private keys and addresses', () => {
  it('contract: signed document key becomes a boolean', () => {
    const dto = serializeResellerContract({
      id: 'c1',
      contractNumber: 'DT-RSL-2026-0001',
      resellerId: 'res1',
      startDate: NOW,
      endDate: NOW,
      status: 'ACTIVE',
      pricingMode: 'CONTRACT_LOCKED',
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
      eligibleCountries: ['TH', 7],
      governingJurisdiction: 'Wyoming',
      localCourtVenue: 'Bangkok',
      agreementTemplateVersion: 'v3.1',
      agreementLanguage: 'EN',
      scheduleASha256: 'a'.repeat(64),
      signerName: 'Ton',
      signerEmail: 'ton@example.com',
      signedAt: NOW,
      signedDocumentKey: 'reseller-contracts/c1/0123456789abcdef.pdf',
      compProGrantedAt: null,
      compProRevokedAt: null,
      renewedFromContractId: null,
      addendumRef: null,
      activatedAt: NOW,
      terminationNoticeAt: null,
      terminationEffectiveAt: null,
      terminatingParty: null,
      terminatedAt: null,
      terminationReason: null,
      createdAt: NOW,
    });
    expect(dto.hasSignedDocument).toBe(true);
    expect(dto.eligibleCountries).toEqual(['TH']);
    expect(JSON.stringify(dto)).not.toContain('reseller-contracts/');
  });

  describe('contract: the Schedule A summary for the admin screen', () => {
    const contractRow = (over: Record<string, unknown> = {}) =>
      ({
        id: 'c1',
        contractNumber: 'DT-RSL-2026-0001',
        resellerId: 'res1',
        startDate: new Date('2027-01-01T00:00:00.000Z'),
        endDate: new Date('2027-12-31T00:00:00.000Z'),
        status: 'DRAFT',
        pricingMode: 'CONTRACT_LOCKED',
        wholesalePriceUsd: D('8'),
        retailPriceUsd: D('20.5'),
        codeDurationDays: 30,
        initialBatchSize: 5,
        maxUnpaidCodes: 10,
        pendingCodeTtlDays: 30,
        remittanceSlaHours: 48,
        viewBonusRatePer1kUsd: D('1.00'),
        viewBonusCapUsd: D('50.00'),
        viewBonusWindowDays: 30,
        minGeoSharePct: D('70.00'),
        eligibleCountries: ['TH', 'my', 7],
        governingJurisdiction: 'Wyoming',
        localCourtVenue: 'Bangkok',
        agreementTemplateVersion: 'v3.1',
        agreementLanguage: 'EN',
        scheduleASha256: 'a'.repeat(64),
        signerName: null,
        signerEmail: null,
        signedAt: null,
        signedDocumentKey: null,
        compProGrantedAt: null,
        compProRevokedAt: null,
        renewedFromContractId: null,
        addendumRef: null,
        activatedAt: null,
        terminationNoticeAt: null,
        terminationEffectiveAt: null,
        terminatingParty: null,
        terminatedAt: null,
        terminationReason: null,
        createdAt: NOW,
        ...over,
      }) as never;

    it('is formatScheduleASummary of the stored figures, in canonical form', () => {
      const dto = serializeResellerContract(contractRow());
      const byLabel = Object.fromEntries(
        dto.scheduleASummary.map((l) => [l.label, l.value])
      );
      expect(dto.scheduleASummary).toHaveLength(17);
      expect(byLabel['Term']).toBe('2027-01-01 to 2027-12-31 (UTC)');
      expect(byLabel['Wholesale price per code']).toBe('USD 8.00');
      expect(byLabel['Retail MSRP floor']).toBe('USD 20.50');
      expect(byLabel['Eligible countries']).toBe('MY, TH');
      expect(byLabel['Template']).toBe('v3.1 (EN)');
      expect(dto.scheduleASha256).toBe('a'.repeat(64));
    });

    it('is empty (never an error) when the stored figures are not a valid Schedule A', () => {
      const dto = serializeResellerContract(
        contractRow({ endDate: new Date('2026-01-01T00:00:00.000Z') })
      );
      expect(dto.scheduleASummary).toEqual([]);
    });
  });

  it('settlement: slip key becomes a boolean', () => {
    const dto = serializeResellerSettlement({
      id: 's1',
      reference: 'RS23456789AB',
      resellerId: 'res1',
      contractId: 'c1',
      paymentMethod: 'WISE',
      externalTransactionRef: 'W-1',
      codeCount: 5,
      unitWholesalePriceUsd: D('20.00'),
      totalAmountUsd: D('100.00'),
      currency: 'USD',
      priceSource: 'CONTRACT_LOCKED',
      amountReceivedUsd: null,
      receivedCurrency: null,
      status: 'PENDING_VERIFICATION',
      needsReviewReason: null,
      proofSlipKey: 'reseller-slips/RS23456789AB/0123456789abcdef.png',
      proofSlipSha256: 'b'.repeat(64),
      retentionPurgedAt: null,
      paidAt: null,
      verifiedBy: null,
      verifiedAt: null,
      rejectReason: null,
      refundedAt: null,
      refundReason: null,
      refundNotes: null,
      notes: null,
      createdAt: NOW,
    });
    expect(dto.hasSlip).toBe(true);
    expect(JSON.stringify(dto)).not.toContain('reseller-slips/');
    expect(JSON.stringify(dto)).not.toContain('b'.repeat(64));
  });

  it('code: no redeemer identity; audit: no ip address', () => {
    const code = serializeResellerCode({
      id: 'k1',
      code: 'DAVIN-TON-ABCDEFGHJK',
      sequenceLabel: 'TON-001',
      contractId: 'c1',
      batchId: 'b1',
      status: 'REDEEMED',
      durationDays: 30,
      pendingExpiresAt: NOW,
      soldReportedAt: null,
      settlementId: 's1',
      unlockedAt: NOW,
      redeemedAt: NOW,
      redeemerCountry: 'TH',
      revokedAt: null,
      revokeReason: null,
      expiredAt: null,
      createdAt: NOW,
      // extra fields a careless select might carry must not be spread
      ...({ redeemedByUserId: 'user-x', subscriptionId: 'sub-x' } as object),
    });
    expect(JSON.stringify(code)).not.toMatch(/user-x|sub-x|redeemedByUserId/);
    const audit = serializeResellerAudit({
      id: 'a1',
      actorId: 'adm',
      actorRole: 'ADMIN',
      action: 'X',
      entityType: 'T',
      entityId: 'e',
      metadata: null,
      createdAt: NOW,
      ...({ ipAddress: '203.0.113.9' } as object),
    });
    expect(JSON.stringify(audit)).not.toContain('203.0.113.9');
  });
});

// ─── Milestone 4: video and bonus claim DTOs ─────────────────────────────────────────────────────

import {
  RESELLER_BONUS_CLAIM_SELECT,
  RESELLER_VIDEO_SELECT,
  serializeResellerBonusClaim,
  serializeResellerVideo,
  type ResellerBonusClaimRow,
  type ResellerVideoRow,
} from '@/lib/reseller/serializers';

describe('serializeResellerVideo (Milestone 4)', () => {
  const row = (over: Partial<ResellerVideoRow> = {}): ResellerVideoRow => ({
    id: 'vid-1',
    resellerId: 'res1',
    contractId: 'con1',
    platform: 'TIKTOK',
    title: 'Gold basics',
    captionText: null,
    draftUrl: 'https://example.com/draft',
    publishedUrl: null,
    publishedAt: null,
    status: 'PUBLISHED',
    prePublishApproved: true,
    checkEducationalFraming: true,
    checkNoProfitGuarantee: true,
    checkNoExactSlCalls: true,
    checkNoFakeBalancesOrAi: true,
    checkCommercialDisclosed: true,
    checkAge18PlusTargeted: true,
    checkUtmLinkPlaced: true,
    reviewedBy: 'admin-1',
    reviewedAt: NOW,
    reviewNotes: null,
    sparkAdsRequestedAt: NOW,
    sparkAdsAuthCodeEncrypted: encryptPaymentDetails({
      code: 'SPARK-SECRET-123',
    }),
    sparkAdsExpiresAt: NOW,
    metaPartnershipCodeEncrypted: encryptPaymentDetails({
      code: 'META-SECRET-456',
    }),
    metaPartnershipExpiresAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  });

  it('carries booleans and expiry dates for the ad codes, never the ciphertext or the plaintext', () => {
    const dto = serializeResellerVideo(row());
    expect(dto).toMatchObject({
      hasSparkAdsCode: true,
      hasMetaPartnershipCode: true,
      sparkAdsExpiresAt: NOW.toISOString(),
      metaPartnershipExpiresAt: NOW.toISOString(),
    });
    const text = JSON.stringify(dto);
    expect(text).not.toContain('SECRET');
    expect(text).not.toMatch(/v1:|Encrypted/);
    expect(Object.keys(dto)).not.toEqual(
      expect.arrayContaining(['sparkAdsAuthCodeEncrypted'])
    );
  });

  it('says false once the retention job has nulled a code', () => {
    const dto = serializeResellerVideo(
      row({
        sparkAdsAuthCodeEncrypted: null,
        metaPartnershipCodeEncrypted: null,
      })
    );
    expect(dto.hasSparkAdsCode).toBe(false);
    expect(dto.hasMetaPartnershipCode).toBe(false);
  });

  it('the select loads exactly the DTO source fields (no spread of the row)', () => {
    expect(Object.keys(RESELLER_VIDEO_SELECT).sort()).toEqual(
      Object.keys(row()).sort()
    );
  });
});

describe('serializeResellerBonusClaim (Milestone 4)', () => {
  const claim = (
    over: Partial<ResellerBonusClaimRow> = {}
  ): ResellerBonusClaimRow => ({
    id: 'clm-1',
    videoSubmissionId: 'vid-1',
    resellerId: 'res1',
    contractId: 'con1',
    analyticsCapturedAt: NOW,
    screenshotKey: 'reseller-analytics/vid-1/0123456789abcdef.png',
    retentionPurgedAt: null,
    reportedOrganicViews: 12_000,
    verifiedOrganicViews: 11_500,
    targetGeoSharePct: D('72.50'),
    geoVerified: true,
    botCheckPassed: true,
    ratePer1kUsd: D('1.50'),
    capUsd: D('30.00'),
    calculatedBonusUsd: D('16.50'),
    status: 'APPROVED',
    reviewedBy: 'admin-1',
    reviewedAt: NOW,
    rejectReason: null,
    payoutDueAt: NOW,
    payoutMethod: null,
    payoutReference: null,
    paidAt: null,
    paidBy: null,
    createdAt: NOW,
    videoSubmission: { title: 'Gold basics', platform: 'TIKTOK' },
    ...over,
  });

  it('turns the R2 key into hasScreenshot and never shows the key', () => {
    const dto = serializeResellerBonusClaim(claim());
    expect(dto).toMatchObject({
      hasScreenshot: true,
      screenshotPurged: false,
      calculatedBonusUsd: '16.50',
      targetGeoSharePct: '72.50',
      ratePer1kUsd: '1.50',
      capUsd: '30.00',
      videoTitle: 'Gold basics',
    });
    expect(JSON.stringify(dto)).not.toMatch(
      /reseller-analytics|screenshotKey|Sha256/
    );
  });

  it('marks a purged screenshot and keeps money as strings', () => {
    const dto = serializeResellerBonusClaim(
      claim({
        screenshotKey: null,
        retentionPurgedAt: NOW,
        calculatedBonusUsd: null,
      })
    );
    expect(dto).toMatchObject({
      hasScreenshot: false,
      screenshotPurged: true,
      calculatedBonusUsd: null,
    });
    expect(typeof dto.capUsd).toBe('string');
  });

  it('the select asks for the key only to build the boolean, and never for the hash', () => {
    expect(RESELLER_BONUS_CLAIM_SELECT).not.toHaveProperty('screenshotSha256');
    expect(RESELLER_BONUS_CLAIM_SELECT).toHaveProperty('screenshotKey');
  });
});
