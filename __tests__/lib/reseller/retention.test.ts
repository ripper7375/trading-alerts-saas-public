/**
 * @jest-environment node
 */

/**
 * Reseller retention (Milestones 3 and 4): slips deleted 90 days after the decision (object first, then
 * the key, hash kept), audit addresses cleared after 90 days (tolerating the append-only trigger
 * until the retention migration is applied), and the cron route's bearer check. Milestone 4 adds
 * the Day-30 screenshots (90 days after the decision), expired Spark / Partnership Ads codes and the
 * payout details of a closed, TERMINATED reseller.
 */

jest.mock('server-only', () => ({}));
// `profile-ops` imports the admin plumbing, which reaches the NextAuth session: not under test here
jest.mock('@/lib/reseller/admin-api', () => ({
  AdminApiError: class AdminApiError extends Error {},
}));

const mockCalls: string[] = [];
const mockFindMany = jest.fn();
const mockSettlementUpdateMany = jest.fn();
const mockAuditUpdateMany = jest.fn();
const mockClaimFindMany = jest.fn();
const mockClaimCount = jest.fn();
const mockClaimUpdateMany = jest.fn();
const mockVideoUpdateMany = jest.fn();
const mockProfileUpdateMany = jest.fn();
const mockReviewUpdateMany = jest.fn();
const mockUploadFindMany = jest.fn();
const mockUploadDeleteMany = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerBonusAiReview: {
      updateMany: (...a: unknown[]) => mockReviewUpdateMany(...a),
    },
    resellerBonusEvidenceUpload: {
      findMany: (...a: unknown[]) => mockUploadFindMany(...a),
      deleteMany: (...a: unknown[]) => mockUploadDeleteMany(...a),
    },
    resellerViewBonusClaim: {
      findMany: (...a: unknown[]) => mockClaimFindMany(...a),
      count: (...a: unknown[]) => mockClaimCount(...a),
      updateMany: (...a: unknown[]) => {
        mockCalls.push('null-claim-key');
        return mockClaimUpdateMany(...a);
      },
    },
    resellerVideoSubmission: {
      updateMany: (...a: unknown[]) => mockVideoUpdateMany(...a),
    },
    resellerProfile: {
      updateMany: (...a: unknown[]) => mockProfileUpdateMany(...a),
    },
    resellerSettlement: {
      findMany: (...a: unknown[]) => mockFindMany(...a),
      updateMany: (...a: unknown[]) => {
        mockCalls.push('null-key');
        return mockSettlementUpdateMany(...a);
      },
    },
    resellerAuditLog: {
      updateMany: (...a: unknown[]) => mockAuditUpdateMany(...a),
    },
  },
}));
const mockDeleteObject = jest.fn();
jest.mock('@/lib/storage/r2', () => ({
  deleteObject: (...a: unknown[]) => {
    mockCalls.push('delete-object');
    return mockDeleteObject(...a);
  },
  putPrivateObject: jest.fn(),
  getSignedObjectUrl: jest.fn(),
}));

import { NextRequest } from 'next/server';

import { GET, POST } from '@/app/api/cron/reseller-retention/route';
import {
  RESELLER_RETENTION_DAYS,
  runResellerRetention,
} from '@/lib/reseller/retention';

const NOW = new Date('2026-12-16T00:00:00.000Z');
const DAY = 86_400_000;

beforeEach(() => {
  jest.clearAllMocks();
  mockCalls.length = 0;
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockFindMany.mockResolvedValue([]);
  mockSettlementUpdateMany.mockResolvedValue({ count: 1 });
  mockAuditUpdateMany.mockResolvedValue({ count: 0 });
  mockClaimFindMany.mockResolvedValue([]);
  mockClaimCount.mockResolvedValue(0);
  mockClaimUpdateMany.mockResolvedValue({ count: 1 });
  mockVideoUpdateMany.mockResolvedValue({ count: 0 });
  mockProfileUpdateMany.mockResolvedValue({ count: 0 });
  mockDeleteObject.mockResolvedValue(undefined);
  mockReviewUpdateMany.mockResolvedValue({ count: 0 });
  mockUploadFindMany.mockResolvedValue([]);
  mockUploadDeleteMany.mockResolvedValue({ count: 1 });
});

describe('runResellerRetention', () => {
  it('uses a 90-day cutoff from the decision, for decided settlements only', async () => {
    await runResellerRetention(NOW);
    const cutoff = new Date(NOW.getTime() - RESELLER_RETENTION_DAYS * DAY);
    expect(RESELLER_RETENTION_DAYS).toBe(90);
    const where = mockFindMany.mock.calls[0]?.[0]?.where;
    expect(where.status).toEqual({ in: ['CONFIRMED', 'REJECTED', 'REFUNDED'] });
    expect(where.proofSlipKey).toEqual({ not: null });
    expect(where.retentionPurgedAt).toBeNull();
    expect(where.AND[0]).toEqual({ verifiedAt: { lte: cutoff } });
    expect(where.AND[1]).toEqual({
      OR: [{ refundedAt: null }, { refundedAt: { lte: cutoff } }],
    });
    expect(mockAuditUpdateMany).toHaveBeenCalledWith({
      where: { ipAddress: { not: null }, createdAt: { lte: cutoff } },
      data: { ipAddress: null },
    });
  });

  it('deletes the R2 object FIRST, then nulls the key and stamps the purge, keeping the hash', async () => {
    mockFindMany.mockResolvedValue([
      { id: 's1', proofSlipKey: 'reseller-slips/RS1/0123456789abcdef.png' },
    ]);
    const result = await runResellerRetention(NOW);

    expect(mockCalls).toEqual(['delete-object', 'null-key']);
    expect(mockDeleteObject).toHaveBeenCalledWith(
      'reseller-slips/RS1/0123456789abcdef.png'
    );
    expect(mockSettlementUpdateMany).toHaveBeenCalledWith({
      where: {
        id: 's1',
        proofSlipKey: 'reseller-slips/RS1/0123456789abcdef.png',
      },
      data: { proofSlipKey: null, retentionPurgedAt: NOW },
    });
    // the SHA-256 column is never written
    expect(JSON.stringify(mockSettlementUpdateMany.mock.calls)).not.toContain(
      'Sha256'
    );
    expect(result.slipsDeleted).toBe(1);
  });

  it('keeps the key (retries tomorrow) when the object cannot be deleted', async () => {
    mockFindMany.mockResolvedValue([
      { id: 's1', proofSlipKey: 'reseller-slips/RS1/0123456789abcdef.png' },
    ]);
    mockDeleteObject.mockRejectedValue(new Error('r2 down'));
    const result = await runResellerRetention(NOW);
    expect(mockSettlementUpdateMany).not.toHaveBeenCalled();
    expect(result).toMatchObject({ slipsDeleted: 0, slipsFailed: 1 });
  });

  it('never deletes a key outside the reseller-slips prefix', async () => {
    mockFindMany.mockResolvedValue([
      { id: 's1', proofSlipKey: 'transfer-slips/other/x.png' },
    ]);
    const result = await runResellerRetention(NOW);
    expect(mockDeleteObject).not.toHaveBeenCalled();
    expect(mockSettlementUpdateMany).not.toHaveBeenCalled();
    expect(result.slipsFailed).toBe(1);
  });

  it('reports "refused" (not a crash) while the append-only trigger still blocks the address purge', async () => {
    mockAuditUpdateMany.mockRejectedValue(
      new Error('ResellerAuditLog is append-only: UPDATE refused')
    );
    const result = await runResellerRetention(NOW);
    expect(result.ipPurge).toBe('refused');
  });

  it('reports how many addresses it cleared', async () => {
    mockAuditUpdateMany.mockResolvedValue({ count: 12 });
    expect(await runResellerRetention(NOW)).toMatchObject({
      ipsCleared: 12,
      ipPurge: 'done',
    });
  });
});

describe('Milestone 4: Day-30 analytics screenshots', () => {
  const cutoff = new Date(NOW.getTime() - 90 * DAY);
  const KEY = 'reseller-analytics/vid-1/0123456789abcdef.png';

  it('selects PAID and REJECTED claims 90 days after the decision (paidAt, else reviewedAt), never an open one', async () => {
    await runResellerRetention(NOW);
    const where = mockClaimFindMany.mock.calls[0]?.[0]?.where;
    expect(where.screenshotKey).toEqual({ not: null });
    expect(where.retentionPurgedAt).toBeNull();
    expect(where.OR).toEqual([
      { status: 'PAID', paidAt: { lte: cutoff } },
      { status: 'REJECTED', reviewedAt: { lte: cutoff } },
    ]);
  });

  it('deletes the R2 object FIRST, then nulls the key and stamps the purge, keeping the hash', async () => {
    mockClaimFindMany.mockResolvedValue([{ id: 'c1', screenshotKey: KEY }]);
    const result = await runResellerRetention(NOW);

    expect(mockCalls).toEqual(['delete-object', 'null-claim-key']);
    expect(mockDeleteObject).toHaveBeenCalledWith(KEY);
    expect(mockClaimUpdateMany).toHaveBeenCalledWith({
      where: { id: 'c1', screenshotKey: KEY },
      data: { screenshotKey: null, retentionPurgedAt: NOW },
    });
    expect(JSON.stringify(mockClaimUpdateMany.mock.calls)).not.toContain(
      'Sha256'
    );
    expect(result).toMatchObject({
      screenshotsDeleted: 1,
      screenshotsFailed: 0,
    });
  });

  it('keeps the key (retries tomorrow) when the object cannot be deleted', async () => {
    mockClaimFindMany.mockResolvedValue([{ id: 'c1', screenshotKey: KEY }]);
    mockDeleteObject.mockRejectedValue(new Error('r2 down'));
    const result = await runResellerRetention(NOW);
    expect(mockClaimUpdateMany).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      screenshotsDeleted: 0,
      screenshotsFailed: 1,
    });
  });

  it('never deletes a key outside the reseller-analytics prefix', async () => {
    mockClaimFindMany.mockResolvedValue([
      { id: 'c1', screenshotKey: 'reseller-slips/RS1/0123456789abcdef.png' },
    ]);
    const result = await runResellerRetention(NOW);
    expect(mockDeleteObject).not.toHaveBeenCalled();
    expect(mockClaimUpdateMany).not.toHaveBeenCalled();
    expect(result.screenshotsFailed).toBe(1);
  });

  it('leaves a shared (content-addressed) object alone while a newer claim still needs it, but still nulls this claim', async () => {
    mockClaimFindMany.mockResolvedValue([{ id: 'c1', screenshotKey: KEY }]);
    mockClaimCount.mockResolvedValue(1);
    const result = await runResellerRetention(NOW);
    expect(mockDeleteObject).not.toHaveBeenCalled();
    expect(mockClaimUpdateMany).toHaveBeenCalledTimes(1);
    expect(result.screenshotsDeleted).toBe(1);
    // the "still needed" test looks at OTHER claims that are open or decided inside the window
    expect(mockClaimCount.mock.calls[0]?.[0]?.where).toMatchObject({
      screenshotKey: KEY,
      id: { not: 'c1' },
      retentionPurgedAt: null,
    });
  });
});

describe('Milestone 4: ad codes and payout details', () => {
  const cutoff = new Date(NOW.getTime() - 90 * DAY);

  it('nulls Spark and Partnership codes whose own expiry has passed (not the expiry date)', async () => {
    mockVideoUpdateMany
      .mockResolvedValueOnce({ count: 2 })
      .mockResolvedValueOnce({ count: 1 });
    const result = await runResellerRetention(NOW);
    expect(result.adCodesPurged).toBe(3);
    const [spark, meta] = mockVideoUpdateMany.mock.calls.map((c) => c[0]);
    expect(spark.where.sparkAdsExpiresAt).toEqual({ lte: NOW });
    expect(spark.data).toEqual({ sparkAdsAuthCodeEncrypted: null });
    expect(meta.where.metaPartnershipExpiresAt).toEqual({ lte: NOW });
    expect(meta.data).toEqual({ metaPartnershipCodeEncrypted: null });
  });

  it('clears payout details only for a TERMINATED reseller whose close is 90 days old', async () => {
    mockProfileUpdateMany.mockResolvedValue({ count: 2 });
    const result = await runResellerRetention(NOW);
    expect(result.payoutDetailsPurged).toBe(2);
    const call = mockProfileUpdateMany.mock.calls[0]?.[0];
    // the TRC-20 wallets are payout details too (Milestone 6a)
    expect(call.data).toEqual({
      payoutDetailsEncrypted: null,
      registeredTronWallet: null,
      payoutWalletTrc20: null,
    });
    expect(call.where).toMatchObject({
      status: 'TERMINATED',
      payoutDetailsEncrypted: { not: null },
    });
    // no live contract, none ended inside the window (terminatedAt, else endDate)
    expect(call.where.contracts.none.OR).toEqual([
      { status: { in: ['ACTIVE', 'SCHEDULED'] } },
      { terminatedAt: { gt: cutoff } },
      { terminatedAt: null, endDate: { gt: cutoff } },
    ]);
    // no open settlement, no unpaid claim, no payout inside the window
    expect(call.where.settlements.none.status.in).toEqual([
      'PENDING_VERIFICATION',
      'NEEDS_REVIEW',
    ]);
    expect(call.where.bonusClaims.none.OR).toEqual([
      { status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'] } },
      { paidAt: { gt: cutoff } },
    ]);
  });

  it('a failure of one purge never stops the others', async () => {
    mockVideoUpdateMany.mockRejectedValue(new Error('db'));
    mockProfileUpdateMany.mockResolvedValue({ count: 1 });
    mockAuditUpdateMany.mockResolvedValue({ count: 4 });
    const result = await runResellerRetention(NOW);
    expect(result).toMatchObject({
      adCodesPurged: 0,
      payoutDetailsPurged: 1,
      ipsCleared: 4,
    });
  });
});

describe('/api/cron/reseller-retention', () => {
  const OLD = process.env['CRON_SECRET'];
  afterEach(() => {
    if (OLD === undefined) delete process.env['CRON_SECRET'];
    else process.env['CRON_SECRET'] = OLD;
  });
  const req = (auth?: string) =>
    new NextRequest('http://localhost/api/cron/reseller-retention', {
      headers: auth ? { authorization: auth } : {},
    });

  it('503 without CRON_SECRET, 401 for a wrong or missing bearer, 200 for the right one', async () => {
    delete process.env['CRON_SECRET'];
    expect((await GET(req('Bearer x'))).status).toBe(503);

    process.env['CRON_SECRET'] = 'right-secret';
    expect((await GET(req())).status).toBe(401);
    expect((await GET(req('Bearer wrong-secret'))).status).toBe(401);
    expect((await POST(req('Bearer right-secret-and-more'))).status).toBe(401);

    const ok = await POST(req('Bearer right-secret'));
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('no-store');
    expect(await ok.json()).toMatchObject({ slipsDeleted: 0, ipPurge: 'done' });
  });
});

describe('View Bonus v2 M2: recordings and AI reviews', () => {
  const cutoff = new Date(NOW.getTime() - 90 * DAY);
  const VIDEO_KEY =
    'reseller-evidence/vid-1/11111111-1111-4111-8111-111111111111.mp4';

  it('deletes a decided recording from the EVIDENCE store, after 90 days like a screenshot', async () => {
    mockClaimFindMany.mockResolvedValue([
      { id: 'c1', screenshotKey: VIDEO_KEY, evidenceType: 'VIDEO' },
    ]);
    mockClaimCount.mockResolvedValue(0);

    const result = await runResellerRetention(NOW);

    expect(mockDeleteObject).toHaveBeenCalledWith(VIDEO_KEY, {
      store: 'evidence',
    });
    expect(mockClaimFindMany.mock.calls[0]?.[0]?.where.OR).toEqual([
      { status: 'PAID', paidAt: { lte: cutoff } },
      { status: 'REJECTED', reviewedAt: { lte: cutoff } },
    ]);
    expect(result.screenshotsDeleted).toBe(1);
  });

  it('clears the AI model output of every claim whose evidence was purged', async () => {
    mockReviewUpdateMany.mockResolvedValue({ count: 3 });

    const result = await runResellerRetention(NOW);

    const call = mockReviewUpdateMany.mock.calls[0]?.[0];
    expect(call.where).toEqual({
      purgedAt: null,
      claim: { retentionPurgedAt: { not: null } },
    });
    expect(call.data.purgedAt).toEqual(NOW);
    expect(call.data).toHaveProperty('analysisJson');
    expect(result.aiReviewsPurged).toBe(3);
  });

  it('deletes a recording nobody filed after 24 hours, object first, and keeps a filed one', async () => {
    mockUploadFindMany.mockResolvedValue([{ id: 'u1', objectKey: VIDEO_KEY }]);

    const result = await runResellerRetention(NOW);

    expect(mockUploadFindMany.mock.calls[0]?.[0]?.where).toEqual({
      consumedAt: null,
      createdAt: { lte: new Date(NOW.getTime() - DAY) },
    });
    expect(mockDeleteObject).toHaveBeenCalledWith(VIDEO_KEY, {
      store: 'evidence',
    });
    expect(mockUploadDeleteMany).toHaveBeenCalledWith({
      where: { id: 'u1', consumedAt: null },
    });
    expect(result.evidenceUploadsDeleted).toBe(1);
  });

  it('keeps the upload row when the object cannot be deleted, and refuses a key outside the prefix', async () => {
    mockUploadFindMany.mockResolvedValue([
      { id: 'u1', objectKey: 'transfer-slips/x.png' },
    ]);

    const result = await runResellerRetention(NOW);

    expect(mockDeleteObject).not.toHaveBeenCalled();
    expect(mockUploadDeleteMany).not.toHaveBeenCalled();
    expect(result.evidenceUploadsFailed).toBe(1);
  });
});
