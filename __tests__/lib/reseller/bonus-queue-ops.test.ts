/**
 * @jest-environment node
 */

/**
 * The admin triage queue (View Bonus v2 M2): lanes, Retry, the batch drift check, and the batch
 * proxy route that forwards only what passed it.
 */

jest.mock('server-only', () => ({}));

const mockAi = jest.fn(() => true);
jest.mock('@/lib/reseller/evidence-gates', () => ({
  isAiVideoReviewEnabled: () => mockAi(),
  isVideoEvidenceEnabled: () => true,
}));
jest.mock('@/lib/auth/session', () => ({
  requireAdmin: jest.fn().mockResolvedValue({ user: { id: 'admin-1' } }),
}));
const mockForward = jest.fn();
jest.mock('@/lib/money-service/write-routes', () => ({
  MoneyServiceError: class MoneyServiceError extends Error {},
  forwardWriteRequestToMoneyService: (...a: unknown[]) => mockForward(...a),
}));

const mockClaim = { findMany: jest.fn(), findUnique: jest.fn() };
const mockReview = { upsert: jest.fn() };
const mockAudit = { create: jest.fn() };
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerViewBonusClaim: {
      findMany: (...a: unknown[]) => mockClaim.findMany(...a),
      findUnique: (...a: unknown[]) => mockClaim.findUnique(...a),
    },
    resellerBonusAiReview: {
      upsert: (...a: unknown[]) => mockReview.upsert(...a),
    },
    resellerAuditLog: { create: (...a: unknown[]) => mockAudit.create(...a) },
  },
}));

import { NextRequest } from 'next/server';

import { POST } from '@/app/api/admin/resellers/bonus-claims/batch-decide/route';
import {
  checkBatchAgainstReviews,
  laneOf,
  retryBonusAiReview,
} from '@/lib/reseller/bonus-queue-ops';

const decimal = (s: string) => ({ toString: () => s });
const NOW = new Date('2027-02-16T09:00:00.000Z');

const green = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  evidenceType: 'VIDEO',
  bonusGeoMode: 'VIEWS_AND_GEO',
  aiReview: {
    status: 'DONE',
    triageLane: 'GREEN',
    extractedViews: 12_000,
    extractedGeoPct: decimal('75.50'),
    ...over,
  },
});
const row = (claimId: string, over: Record<string, unknown> = {}) => ({
  claimId,
  expectedViews: 12_000,
  expectedTargetGeoSharePct: 75.5,
  expectedBotCheckPassed: true,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockAi.mockReturnValue(true);
  mockReview.upsert.mockResolvedValue({});
  mockAudit.create.mockResolvedValue({});
});

describe('laneOf', () => {
  it('puts screenshot claims in MANUAL and unfinished reviews in PENDING', () => {
    expect(laneOf({ evidenceType: 'IMAGE', aiReview: null })).toBe('MANUAL');
    expect(laneOf({ evidenceType: 'VIDEO', aiReview: null })).toBe('PENDING');
    expect(
      laneOf({
        evidenceType: 'VIDEO',
        aiReview: { status: 'QUEUED', triageLane: 'GREEN' },
      })
    ).toBe('PENDING');
    expect(
      laneOf({
        evidenceType: 'VIDEO',
        aiReview: { status: 'FAILED', triageLane: 'AMBER' },
      })
    ).toBe('AMBER');
  });
});

describe('checkBatchAgainstReviews', () => {
  it('passes GREEN claims whose figures still match, and names why each other one is skipped', async () => {
    mockClaim.findMany.mockResolvedValue([
      green('ok'),
      green('amber', { triageLane: 'AMBER' }),
      green('views', { extractedViews: 13_000 }),
      green('geo', { extractedGeoPct: decimal('61.00') }),
      { ...green('image'), evidenceType: 'IMAGE', aiReview: null },
      green('running', { status: 'PROCESSING' }),
    ]);

    const result = await checkBatchAgainstReviews(
      ['ok', 'amber', 'views', 'geo', 'image', 'running', 'gone'].map((id) =>
        row(id)
      )
    );

    expect(result.forward.map((r) => r.claimId)).toEqual(['ok']);
    expect(result.skipped).toEqual([
      { claimId: 'amber', code: 'NOT_GREEN' },
      { claimId: 'views', code: 'AI_VALUES_CHANGED' },
      { claimId: 'geo', code: 'AI_VALUES_CHANGED' },
      { claimId: 'image', code: 'NOT_GREEN' },
      { claimId: 'running', code: 'NOT_GREEN' },
      { claimId: 'gone', code: 'NOT_FOUND' },
    ]);
  });

  it('requires the share for VIEWS_AND_GEO and not for VIEWS_ONLY', async () => {
    mockClaim.findMany.mockResolvedValue([
      green('a'),
      { ...green('b'), bonusGeoMode: 'VIEWS_ONLY' },
    ]);
    const noShare = (id: string) => ({
      claimId: id,
      expectedViews: 12_000,
      expectedBotCheckPassed: true,
    });

    const result = await checkBatchAgainstReviews([noShare('a'), noShare('b')]);

    expect(result.forward.map((r) => r.claimId)).toEqual(['b']);
  });
});

describe('retryBonusAiReview', () => {
  const claim = (over: Record<string, unknown> = {}) => ({
    id: 'c1',
    resellerId: 'res-1',
    status: 'SUBMITTED',
    evidenceType: 'VIDEO',
    retentionPurgedAt: null,
    aiReview: { status: 'FAILED', updatedAt: NOW },
    ...over,
  });

  it('resets the review, clears the old verdict and audits', async () => {
    mockClaim.findUnique.mockResolvedValue(claim());

    await retryBonusAiReview('c1', 'admin-1', null, NOW);

    const call = mockReview.upsert.mock.calls[0]?.[0];
    expect(call.where).toEqual({ claimId: 'c1' });
    expect(call.update).toMatchObject({
      status: 'QUEUED',
      attempts: 0,
      triageLane: null,
      extractedViews: null,
    });
    expect(mockAudit.create.mock.calls[0]?.[0].data.action).toBe(
      'BONUS_AI_RETRIED'
    );
  });

  it.each([
    ['unknown', null, 'NOT_FOUND'],
    [
      'a screenshot claim',
      claim({ evidenceType: 'IMAGE' }),
      'AI_REVIEW_NOT_APPLICABLE',
    ],
    [
      'a decided claim',
      claim({ status: 'APPROVED' }),
      'AI_REVIEW_NOT_APPLICABLE',
    ],
    [
      'purged evidence',
      claim({ retentionPurgedAt: NOW }),
      'AI_REVIEW_NOT_APPLICABLE',
    ],
    [
      'a live run',
      claim({ aiReview: { status: 'PROCESSING', updatedAt: NOW } }),
      'AI_REVIEW_IN_PROGRESS',
    ],
  ])('refuses %s', async (_name, value, code) => {
    mockClaim.findUnique.mockResolvedValue(value);
    await expect(
      retryBonusAiReview('c1', 'a', null, NOW)
    ).rejects.toMatchObject({
      code,
    });
    expect(mockReview.upsert).not.toHaveBeenCalled();
  });

  it('refuses while the AI is switched off', async () => {
    mockAi.mockReturnValue(false);
    await expect(
      retryBonusAiReview('c1', 'a', null, NOW)
    ).rejects.toMatchObject({
      code: 'AI_REVIEW_DISABLED',
    });
  });
});

describe('POST /api/admin/resellers/bonus-claims/batch-decide', () => {
  const request = (body: unknown, headers: Record<string, string> = {}) =>
    new NextRequest(
      'http://localhost/api/admin/resellers/bonus-claims/batch-decide',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'idem-1',
          'x-payout-step-up': 'tok',
          ...headers,
        },
        body: JSON.stringify(body),
      }
    );

  it('forwards only what passed the drift check, with the step-up token and key, and merges skipped', async () => {
    mockClaim.findMany.mockResolvedValue([
      green('ok'),
      green('stale', { extractedViews: 1 }),
    ]);
    mockForward.mockResolvedValue({
      approved: [{ claimId: 'ok' }],
      skipped: [{ claimId: 'x', code: 'CLAIM_STATE_INVALID' }],
    });

    const response = await POST(
      request({ action: 'APPROVE', claims: [row('ok'), row('stale')] })
    );

    expect(await response.json()).toEqual({
      approved: [{ claimId: 'ok' }],
      skipped: [
        { claimId: 'stale', code: 'AI_VALUES_CHANGED' },
        { claimId: 'x', code: 'CLAIM_STATE_INVALID' },
      ],
    });
    const [forwarded, path] = mockForward.mock.calls[0] as [
      NextRequest,
      string,
    ];
    expect(path).toBe('/v1/reseller/bonus-claims/batch-decide');
    expect(forwarded.headers.get('Idempotency-Key')).toBe('idem-1');
    expect(forwarded.headers.get('X-Payout-Step-Up')).toBe('tok');
    expect(JSON.parse(await forwarded.text())).toEqual({
      action: 'APPROVE',
      claims: [row('ok')],
    });
  });

  it('calls nothing downstream when every row is stale', async () => {
    mockClaim.findMany.mockResolvedValue([green('a', { triageLane: 'RED' })]);

    const response = await POST(
      request({ action: 'APPROVE', claims: [row('a')] })
    );

    expect(await response.json()).toEqual({
      approved: [],
      skipped: [{ claimId: 'a', code: 'NOT_GREEN' }],
    });
    expect(mockForward).not.toHaveBeenCalled();
  });

  it.each([
    ['PAY', { action: 'PAY', claims: [row('a')] }, {}],
    [
      '51 rows',
      {
        action: 'APPROVE',
        claims: Array.from({ length: 51 }, (_, i) => row(`c${i}`)),
      },
      {},
    ],
    [
      'no Idempotency-Key',
      { action: 'APPROVE', claims: [row('a')] },
      { 'idempotency-key': '' },
    ],
  ])('refuses %s with 400 and forwards nothing', async (_n, body, headers) => {
    const response = await POST(request(body, headers));
    expect(response.status).toBe(400);
    expect(mockForward).not.toHaveBeenCalled();
  });
});
