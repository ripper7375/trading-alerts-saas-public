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
const mockSampleFindMany = jest.fn();
const mockSampleUpdateMany = jest.fn();
const mockIdentityDelete = jest.fn();
const mockQueryRaw = jest.fn();
const mockExecuteRaw = jest.fn();
const mockReviewDeleteMany = jest.fn();
const mockReviewAggregate = jest.fn();
const mockProfileUpdate = jest.fn();
const mockCaseFindMany = jest.fn();
const mockCaseUpdateMany = jest.fn();
jest.mock('@/lib/db/prisma', () => {
  const prisma: Record<string, unknown> = {
    $queryRaw: (...a: unknown[]) => mockQueryRaw(...a),
    $executeRaw: (...a: unknown[]) => mockExecuteRaw(...a),
    $transaction: (cb: (tx: unknown) => unknown) => cb(prisma),
    resellerReview: {
      deleteMany: (...a: unknown[]) => mockReviewDeleteMany(...a),
      aggregate: (...a: unknown[]) => mockReviewAggregate(...a),
    },
    sampleCode: {
      findMany: (...a: unknown[]) => mockSampleFindMany(...a),
      updateMany: (...a: unknown[]) => mockSampleUpdateMany(...a),
    },
    // present so a test can prove the purge never touches it
    verifiedIdentity: {
      delete: (...a: unknown[]) => mockIdentityDelete(...a),
      deleteMany: (...a: unknown[]) => mockIdentityDelete(...a),
      update: (...a: unknown[]) => mockIdentityDelete(...a),
      updateMany: (...a: unknown[]) => mockIdentityDelete(...a),
    },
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
      update: (...a: unknown[]) => mockProfileUpdate(...a),
    },
    resellerSettlement: {
      findMany: (...a: unknown[]) => mockFindMany(...a),
      updateMany: (...a: unknown[]) => {
        mockCalls.push('null-key');
        return mockSettlementUpdateMany(...a);
      },
    },
    resellerProblemCase: {
      findMany: (...a: unknown[]) => mockCaseFindMany(...a),
      updateMany: (...a: unknown[]) => mockCaseUpdateMany(...a),
    },
    resellerAuditLog: {
      updateMany: (...a: unknown[]) => mockAuditUpdateMany(...a),
    },
  };
  return { prisma };
});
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
  mockSampleFindMany.mockResolvedValue([]);
  mockSampleUpdateMany.mockResolvedValue({ count: 0 });
  mockCaseFindMany.mockResolvedValue([]);
  mockCaseUpdateMany.mockResolvedValue({ count: 1 });
  // no reviews of deleted accounts (the first query) and nothing to lock
  mockQueryRaw.mockResolvedValue([]);
  mockExecuteRaw.mockResolvedValue(0);
});

describe('free sample redeemer hashes (D-3 / P-2: purged 90 days after redemption)', () => {
  const cutoff = new Date(NOW.getTime() - 90 * DAY);

  it('takes the oldest 200 rows redeemed at or before the cutoff that still hold a hash', async () => {
    await runResellerRetention(NOW);
    expect(mockSampleFindMany).toHaveBeenCalledWith({
      where: {
        redeemedAt: { lte: cutoff },
        OR: [
          { redeemerIpHash: { not: null } },
          { redeemerDeviceHash: { not: null } },
          { redeemerFpHash: { not: null } },
          { redeemerOsFamily: { not: null } },
          { redeemerIpPrefixHash: { not: null } },
        ],
      },
      select: { id: true },
      orderBy: { redeemedAt: 'asc' },
      take: 200,
    });
    expect(mockSampleUpdateMany).not.toHaveBeenCalled();
  });

  it('nulls every redeemer value and nothing else, and leaves VerifiedIdentity alone', async () => {
    mockSampleFindMany.mockResolvedValue([{ id: 'sc1' }, { id: 'sc2' }]);
    mockSampleUpdateMany.mockResolvedValue({ count: 2 });

    const result = await runResellerRetention(NOW);

    expect(mockSampleUpdateMany.mock.calls).toEqual([
      [
        {
          where: { id: { in: ['sc1', 'sc2'] }, redeemedAt: { lte: cutoff } },
          data: {
            redeemerIpHash: null,
            redeemerDeviceHash: null,
            redeemerFpHash: null,
            redeemerOsFamily: null,
            redeemerIpPrefixHash: null,
          },
        },
      ],
    ]);
    expect(result).toMatchObject({
      sampleHashesPurged: 2,
      sampleHashesFailed: 0,
    });
    expect(mockIdentityDelete).not.toHaveBeenCalled();
  });

  it('still purges when the audit address purge is refused and R2 is down', async () => {
    mockSampleFindMany.mockResolvedValue([{ id: 'sc1' }]);
    mockSampleUpdateMany.mockResolvedValue({ count: 1 });
    mockFindMany.mockResolvedValue([
      { id: 's1', proofSlipKey: 'reseller-slips/RS1/0123456789abcdef.png' },
    ]);
    mockDeleteObject.mockRejectedValue(new Error('r2 down'));
    mockAuditUpdateMany.mockRejectedValue(
      new Error('ResellerAuditLog is append-only: UPDATE refused')
    );

    const result = await runResellerRetention(NOW);

    expect(result).toMatchObject({
      sampleHashesPurged: 1,
      slipsFailed: 1,
      ipPurge: 'refused',
    });
  });

  it('runs even when an earlier unguarded read would fail the run', async () => {
    mockSampleFindMany.mockResolvedValue([{ id: 'sc1' }]);
    mockSampleUpdateMany.mockResolvedValue({ count: 1 });
    mockFindMany.mockRejectedValue(new Error('settlement read failed'));

    await expect(runResellerRetention(NOW)).rejects.toThrow(
      'settlement read failed'
    );
    expect(mockSampleUpdateMany).toHaveBeenCalledTimes(1);
  });

  it('counts a failed write and carries on with the rest of the run', async () => {
    mockSampleFindMany.mockResolvedValue([{ id: 'sc1' }, { id: 'sc2' }]);
    mockSampleUpdateMany.mockRejectedValue(new Error('db down'));
    mockAuditUpdateMany.mockResolvedValue({ count: 3 });

    const result = await runResellerRetention(NOW);

    expect(result).toMatchObject({
      sampleHashesPurged: 0,
      sampleHashesFailed: 2,
      ipsCleared: 3,
    });
  });

  it('reports a failed read as one failure', async () => {
    mockSampleFindMany.mockRejectedValue(new Error('db down'));
    const result = await runResellerRetention(NOW);
    expect(result).toMatchObject({
      sampleHashesPurged: 0,
      sampleHashesFailed: 1,
    });
  });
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

describe('reviews of deleted accounts (D15, D24)', () => {
  const sqlOf = (call: unknown[]) => (call[0] as string[]).join('?');

  it('removes their reviews, lowers the totals under the lock, and their attempts', async () => {
    mockQueryRaw.mockResolvedValueOnce([
      { id: 'rev-1', resellerId: 'res-1' },
      { id: 'rev-2', resellerId: 'res-1' },
      { id: 'rev-3', resellerId: 'res-2' },
    ]);
    mockReviewDeleteMany
      .mockResolvedValueOnce({ count: 2 })
      .mockResolvedValueOnce({ count: 1 });
    mockReviewAggregate.mockResolvedValue({
      _count: { _all: 1 },
      _sum: { rating: 4 },
    });
    mockExecuteRaw.mockResolvedValue(3);

    const result = await runResellerRetention(NOW);

    expect(result).toMatchObject({ reviewsDeleted: 3, attemptsDeleted: 3 });
    const select = sqlOf(mockQueryRaw.mock.calls[0]!);
    // deleted accounts only: a deactivated one (24 h grace) keeps its review
    expect(select).toContain('"deletedAt" IS NOT NULL');
    expect(select).not.toContain('isActive');
    expect(mockReviewDeleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['rev-1', 'rev-2'] } },
    });
    expect(sqlOf(mockQueryRaw.mock.calls[1]!)).toContain('FOR UPDATE');
    expect(mockProfileUpdate).toHaveBeenCalledWith({
      where: { id: 'res-1' },
      data: { ratingCount: 1, ratingSum: 4, ratingRank: 0 },
    });
    expect(mockProfileUpdate).toHaveBeenCalledTimes(2);
    const removed = sqlOf(mockExecuteRaw.mock.calls[0]!);
    expect(removed).toContain('DELETE FROM "ResellerCodeAttempt"');
    expect(removed).toContain('"deletedAt" IS NOT NULL');
  });

  it('does nothing on a second run', async () => {
    const result = await runResellerRetention(NOW);
    expect(result).toMatchObject({ reviewsDeleted: 0, attemptsDeleted: 0 });
    expect(mockReviewDeleteMany).not.toHaveBeenCalled();
  });

  it('never touches claim data or code reports (D19), and a failure stops nothing else', async () => {
    mockQueryRaw.mockRejectedValueOnce(new Error('db'));
    mockAuditUpdateMany.mockResolvedValue({ count: 7 });
    const result = await runResellerRetention(NOW);
    expect(result).toMatchObject({ reviewsDeleted: 0, ipsCleared: 7 });
    for (const file of ['retention.ts', 'review-retention.ts']) {
      const source = require('fs').readFileSync(
        `lib/reseller/${file}`,
        'utf8'
      ) as string;
      expect(source).not.toMatch(/resellerCodeReport|claimedByUserId/);
    }
  });
});

describe('problem case slips (90 days after the case closed)', () => {
  const KEY = 'reseller-problem-slips/case-1/0123456789abcdef.png';

  it('looks only at closed cases older than 90 days', async () => {
    await runResellerRetention(NOW);
    const cutoff = new Date(NOW.getTime() - RESELLER_RETENTION_DAYS * DAY);
    expect(mockCaseFindMany.mock.calls[0]?.[0]?.where).toEqual({
      slipKey: { not: null },
      OR: [
        {
          status: { in: ['RESOLVED', 'GRANTED', 'REJECTED'] },
          OR: [{ decidedAt: { lte: cutoff } }, { resolvedAt: { lte: cutoff } }],
        },
        // abandoned: never appealed, long after it could have been
        {
          status: 'OPEN',
          slipUploadedAt: { lte: cutoff },
          appealFrom: { lte: cutoff },
        },
      ],
    });
  });

  it('deletes the image and keeps the hash', async () => {
    mockCaseFindMany.mockResolvedValue([{ id: 'case-1', slipKey: KEY }]);
    const result = await runResellerRetention(NOW);
    expect(mockDeleteObject).toHaveBeenCalledWith(KEY);
    expect(mockCaseUpdateMany).toHaveBeenCalledWith({
      where: { id: 'case-1', slipKey: KEY },
      data: { slipKey: null, slipPurgedAt: NOW },
    });
    expect(result).toMatchObject({
      problemSlipsDeleted: 1,
      problemSlipsFailed: 0,
    });
  });

  it('keeps the key when the image cannot be deleted, to try again', async () => {
    mockCaseFindMany.mockResolvedValue([{ id: 'case-1', slipKey: KEY }]);
    mockDeleteObject.mockRejectedValue(new Error('down'));
    const result = await runResellerRetention(NOW);
    expect(mockCaseUpdateMany).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      problemSlipsDeleted: 0,
      problemSlipsFailed: 1,
    });
  });
});

describe('problem cases of deleted accounts', () => {
  const KEY = 'reseller-problem-slips/case-7/0123456789abcdef.png';

  it('removes the slip and the message as soon as the account is deleted', async () => {
    mockQueryRaw.mockImplementation(async (sql: TemplateStringsArray) =>
      sql.join('').includes('ResellerProblemCase')
        ? [{ id: 'case-7', slipKey: KEY }]
        : []
    );
    await runResellerRetention(NOW);
    expect(mockDeleteObject).toHaveBeenCalledWith(KEY);
    expect(mockCaseUpdateMany).toHaveBeenCalledWith({
      where: { id: 'case-7' },
      data: { slipKey: null, slipPurgedAt: NOW, appealMessage: null },
    });
  });
});
