/**
 * @jest-environment node
 */

/**
 * View Bonus v2 M3: how the YouTube API check joins the AI pre-screen. Prisma, the model and
 * Google are fakes; the triage is real. Pins what is written on the review, the pending-data retry
 * (without asking the model again) and the cases where nothing may be stored.
 */

jest.mock('server-only', () => ({}));

const mockAiEnabled = jest.fn(() => true);
jest.mock('@/lib/reseller/evidence-gates', () => ({
  isAiVideoReviewEnabled: () => mockAiEnabled(),
  isVideoEvidenceEnabled: () => true,
}));
jest.mock('@/lib/reseller/bonus-ops', () => ({
  loadEvidenceForReview: async () => ({ key: 'k', mime: 'video/mp4' }),
}));
jest.mock('@/lib/reseller/storage', () => ({
  streamEvidence: async () => [new Uint8Array([1])],
}));

const mockReview = {
  updateMany: jest.fn(),
  findUnique: jest.fn(),
  findMany: jest.fn(),
};
const mockClaim = { findUnique: jest.fn(), findMany: jest.fn() };
const mockConnection = { findFirst: jest.fn() };
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    get resellerBonusAiReview() {
      return mockReview;
    },
    get resellerViewBonusClaim() {
      return mockClaim;
    },
    get resellerPlatformConnection() {
      return mockConnection;
    },
  },
}));

const mockDisconnect = jest.fn();
jest.mock('@/lib/reseller/youtube-connection-ops', () => ({
  YOUTUBE_PLATFORM: 'YOUTUBE_SHORTS',
  disconnectYouTube: (...a: unknown[]) => mockDisconnect(...a),
}));
jest.mock('@/lib/reseller/youtube-config', () => ({
  isYouTubeApiEnabled: () =>
    process.env['RESELLER_YOUTUBE_API_ENABLED'] === 'true',
  youtubeOAuthConfig: () => ({}),
  decryptYouTubeToken: () => 'refresh',
}));
const mockRefresh = jest.fn();
const mockVerify = jest.fn();
jest.mock('@/lib/reseller/youtube-api', () => {
  const actual = jest.requireActual('@/lib/reseller/youtube-api');
  return {
    ...actual,
    refreshAccessToken: (...a: unknown[]) => mockRefresh(...a),
    verifyYouTubeVideo: (...a: unknown[]) => mockVerify(...a),
  };
});

import {
  processBonusAiReview,
  retryPendingYouTubeVerifications,
} from '@/lib/reseller/ai-video-review';
import type { VideoReviewModel } from '@/lib/reseller/ai-video-model';
import { YouTubeApiError } from '@/lib/reseller/youtube-api';
import { verifyClaimWithYouTube } from '@/lib/reseller/youtube-verification';

const NOW = new Date('2026-12-20T00:00:00.000Z');
const PUBLISHED = new Date('2026-11-01T18:00:00.000Z');

const reading = {
  platformShown: 'YOUTUBE_SHORTS',
  interfaceShown: 'DESKTOP_BROWSER',
  accountHandle: null,
  matchesSubmittedPost: 'YES',
  reloadObserved: true,
  organicViews: 1000,
  countryShares: [{ countryCode: 'TH', percent: 80 }],
  paidOrAdViewsDetected: false,
  tamperSignals: [],
  instructionLikeTextSeen: false,
  postPublishedDate: '2026-11-01',
  recordingDate: '2026-12-02',
  durationSeconds: 10,
  confidence: 0.97,
  notes: '',
};

const model: VideoReviewModel = {
  analyze: jest.fn(async () => ({
    text: JSON.stringify(reading),
    modelName: 'fake',
  })),
};

const claimRow = {
  resellerId: 'r1',
  status: 'SUBMITTED',
  createdAt: new Date('2026-12-02T00:00:00.000Z'),
  bonusGeoMode: 'VIEWS_AND_GEO',
  ratePer1kUsd: '1.00',
  capUsd: '20.00',
  videoSubmission: {
    platform: 'YOUTUBE_SHORTS',
    title: 't',
    captionText: null,
    publishedUrl: 'https://youtube.com/shorts/dQw4w9WgXcQ',
    publishedAt: PUBLISHED,
  },
  contract: {
    eligibleCountries: ['TH'],
    minGeoSharePct: '70.00',
    viewBonusWindowDays: 30,
  },
};

const verified = {
  status: 'VERIFIED',
  videoId: 'dQw4w9WgXcQ',
  publishedAt: PUBLISHED,
  organicViews: 1000,
  paidViewsDetected: false,
  targetGeoSharePct: 80,
};

const written = (): Array<Record<string, unknown>> =>
  mockReview.updateMany.mock.calls.map((c) => c[0].data);
const run = () =>
  processBonusAiReview('claim1', {
    model,
    now: () => NOW,
    random: () => 0.99,
  });

beforeEach(() => {
  jest.clearAllMocks();
  process.env['RESELLER_YOUTUBE_API_ENABLED'] = 'true';
  mockAiEnabled.mockReturnValue(true);
  mockClaim.findUnique.mockResolvedValue(claimRow);
  mockClaim.findMany.mockResolvedValue([]);
  mockReview.updateMany.mockResolvedValue({ count: 1 });
  mockReview.findUnique.mockResolvedValue({ attempts: 1 });
  mockConnection.findFirst.mockResolvedValue({
    externalChannelId: 'UC1',
    refreshTokenEncrypted: 'v1:x',
  });
  mockRefresh.mockResolvedValue('access');
  mockVerify.mockResolvedValue(verified);
});

describe('the check beside the pre-screen', () => {
  it('writes the derived fields only and lets a desktop recording be GREEN', async () => {
    await expect(run()).resolves.toBe('done');
    expect(written()).toContainEqual({
      apiStatus: 'VERIFIED',
      verificationSource: 'YOUTUBE_API_AND_VIDEO',
      apiVideoId: 'dQw4w9WgXcQ',
      apiPublishedAt: PUBLISHED,
      apiOrganicViews: 1000,
      apiTargetGeoSharePct: '80.00',
      apiPaidViewsDetected: false,
      apiVerifiedAt: NOW,
      apiErrorCode: null,
    });
    expect(written()).toContainEqual(
      expect.objectContaining({ status: 'DONE', triageLane: 'GREEN' })
    );
    // the contract's window, not the grace period, is what is asked for
    expect(mockVerify.mock.calls[0][0]).toMatchObject({
      windowDays: 30,
      channelId: 'UC1',
      publishedAt: PUBLISHED,
    });
  });

  it('keeps a pending claim AMBER without failing it', async () => {
    mockVerify.mockResolvedValue({
      status: 'PENDING_DATA',
      errorCode: 'AWAITING_LATENCY',
      videoId: 'dQw4w9WgXcQ',
      publishedAt: PUBLISHED,
    });
    await expect(run()).resolves.toBe('done');
    expect(written()).toContainEqual(
      expect.objectContaining({
        apiStatus: 'PENDING_DATA',
        apiOrganicViews: null,
        apiVerifiedAt: null,
      })
    );
    expect(written()).toContainEqual(
      expect.objectContaining({ status: 'DONE', triageLane: 'AMBER' })
    );
  });

  it('does nothing while the switch is off', async () => {
    delete process.env['RESELLER_YOUTUBE_API_ENABLED'];
    await run();
    expect(mockVerify).not.toHaveBeenCalled();
    expect(mockConnection.findFirst).not.toHaveBeenCalled();
    expect(written().some((d) => 'apiStatus' in d)).toBe(false);
  });

  it('still checks when the AI pre-screen is off', async () => {
    mockAiEnabled.mockReturnValue(false);
    await expect(run()).resolves.toBe('failed');
    expect(written()).toContainEqual(
      expect.objectContaining({ apiStatus: 'VERIFIED' })
    );
  });

  it('leaves another platform untouched', async () => {
    mockClaim.findUnique.mockResolvedValue({
      ...claimRow,
      videoSubmission: { ...claimRow.videoSubmission, platform: 'TIKTOK' },
    });
    await expect(verifyClaimWithYouTube('claim1', NOW)).resolves.toBeNull();
    expect(mockReview.updateMany).not.toHaveBeenCalled();
  });

  it('is SKIPPED without a connected channel', async () => {
    mockConnection.findFirst.mockResolvedValue(null);
    await expect(verifyClaimWithYouTube('claim1', NOW)).resolves.toMatchObject({
      status: 'SKIPPED',
      errorCode: 'NOT_CONNECTED',
    });
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it('disconnects at once when Google says the grant is gone', async () => {
    mockRefresh.mockRejectedValue(new YouTubeApiError('INVALID_GRANT'));
    await expect(verifyClaimWithYouTube('claim1', NOW)).resolves.toMatchObject({
      status: 'SKIPPED',
      errorCode: 'AUTH_REVOKED',
    });
    expect(mockDisconnect).toHaveBeenCalledWith(
      'r1',
      { actorId: 'reseller-youtube', actorRole: 'SYSTEM_CRON' },
      NOW
    );
  });

  it('stores no figure if the channel was disconnected meanwhile', async () => {
    mockConnection.findFirst
      .mockResolvedValueOnce({
        externalChannelId: 'UC1',
        refreshTokenEncrypted: 'v1:x',
      })
      .mockResolvedValueOnce(null);
    await verifyClaimWithYouTube('claim1', NOW);
    expect(written()).toEqual([
      expect.objectContaining({
        apiStatus: 'SKIPPED',
        apiErrorCode: 'DISCONNECTED',
        apiOrganicViews: null,
        apiVideoId: null,
      }),
    ]);
  });
});

describe('retrying pending checks', () => {
  const row = {
    claimId: 'claim1',
    status: 'DONE',
    updatedAt: new Date('2026-12-19T00:00:00.000Z'),
    analysisJson: {
      ...reading,
      reasons: ['API_PENDING_DATA'],
      auditSampled: false,
    },
  };
  const retry = () =>
    retryPendingYouTubeVerifications({ now: () => NOW, random: () => 0.99 });

  beforeEach(() => mockReview.findMany.mockResolvedValue([row]));

  it('sorts the claim again from the stored reading, without the model', async () => {
    await expect(retry()).resolves.toBe(1);
    expect(model.analyze).not.toHaveBeenCalled();
    expect(mockReview.updateMany).toHaveBeenLastCalledWith({
      where: { claimId: 'claim1', status: 'DONE', apiStatus: 'VERIFIED' },
      data: {
        triageLane: 'GREEN',
        extractedGeoPct: '80.00',
        analysisJson: expect.objectContaining({ reasons: [] }),
      },
    });
  });

  it('leaves a still-pending claim at its lane', async () => {
    mockVerify.mockResolvedValue({
      status: 'PENDING_DATA',
      errorCode: 'NO_ANALYTICS_ROWS',
      videoId: 'dQw4w9WgXcQ',
      publishedAt: PUBLISHED,
    });
    await retry();
    expect(written().some((d) => 'triageLane' in d)).toBe(false);
  });

  it('skips a row another run already took', async () => {
    mockReview.updateMany.mockResolvedValue({ count: 0 });
    await expect(retry()).resolves.toBe(0);
    expect(mockVerify).not.toHaveBeenCalled();
  });

  it('asks only for undecided claims that are pending', async () => {
    await retry();
    expect(mockReview.findMany.mock.calls[0][0].where).toEqual({
      apiStatus: 'PENDING_DATA',
      status: { in: ['DONE', 'FAILED'] },
      claim: { status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } },
    });
  });

  it('is a no-op while the switch is off', async () => {
    delete process.env['RESELLER_YOUTUBE_API_ENABLED'];
    await expect(retry()).resolves.toBe(0);
    expect(mockReview.findMany).not.toHaveBeenCalled();
  });
});
