/**
 * The YouTube API check of one View Bonus claim (M3): the database side of `youtube-api.ts`. It
 * writes ONLY the `api*` columns of `ResellerBonusAiReview` (derived figures, never an API payload),
 * never the claim and never money, and answers what the triage needs.
 *
 * Applies to an undecided `YOUTUBE_SHORTS` claim while the feature is on. It never throws: a problem
 * on our side or Google's is `PENDING_DATA`, which the recovery cron and the admin's Retry pick up.
 *
 * Server only.
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import type { ApiEvidence } from './ai-video-triage';
import { stringList } from './bonus-terms';
import {
  ANALYTICS_GIVE_UP_MS,
  YouTubeApiError,
  refreshAccessToken,
  reportWindow,
  verifyYouTubeVideo,
  youtubeVideoIdOf,
  type YouTubeVerification,
} from './youtube-api';
import {
  decryptYouTubeToken,
  isYouTubeApiEnabled,
  youtubeOAuthConfig,
} from './youtube-config';
import { YOUTUBE_PLATFORM, disconnectYouTube } from './youtube-connection-ops';

const OPEN_CLAIMS = ['SUBMITTED', 'UNDER_REVIEW'];

type Outcome =
  | YouTubeVerification
  | { status: 'SKIPPED'; errorCode: string; videoId: null; publishedAt: null };

const skipped = (errorCode: string): Outcome => ({
  status: 'SKIPPED',
  errorCode,
  videoId: null,
  publishedAt: null,
});

async function record(
  claimId: string,
  outcome: Outcome,
  now: Date
): Promise<ApiEvidence> {
  const verified = outcome.status === 'VERIFIED' ? outcome : null;
  const errorCode = outcome.status === 'VERIFIED' ? null : outcome.errorCode;
  await prisma.resellerBonusAiReview.updateMany({
    where: { claimId, purgedAt: null },
    data: {
      apiStatus: outcome.status,
      verificationSource: verified ? 'YOUTUBE_API_AND_VIDEO' : 'VIDEO_AI',
      apiVideoId: outcome.videoId || null,
      apiPublishedAt: outcome.publishedAt,
      apiOrganicViews: verified?.organicViews ?? null,
      apiTargetGeoSharePct: verified?.targetGeoSharePct?.toFixed(2) ?? null,
      apiPaidViewsDetected: verified?.paidViewsDetected ?? null,
      apiVerifiedAt: verified ? now : null,
      apiErrorCode: errorCode,
    },
  });
  return {
    status: outcome.status,
    errorCode,
    publishedAt: outcome.publishedAt,
    organicViews: verified?.organicViews ?? null,
    targetGeoSharePct: verified?.targetGeoSharePct ?? null,
    paidViewsDetected: verified?.paidViewsDetected ?? null,
  };
}

function liveConnection(resellerId: string) {
  return prisma.resellerPlatformConnection.findFirst({
    where: {
      resellerId,
      platform: YOUTUBE_PLATFORM,
      revokedAt: null,
      refreshTokenEncrypted: { not: null },
    },
    select: { externalChannelId: true, refreshTokenEncrypted: true },
  });
}

async function check(claimId: string, now: Date): Promise<ApiEvidence | null> {
  const claim = await prisma.resellerViewBonusClaim.findUnique({
    where: { id: claimId },
    select: {
      resellerId: true,
      status: true,
      createdAt: true,
      videoSubmission: {
        select: { platform: true, publishedUrl: true, publishedAt: true },
      },
      contract: {
        select: { eligibleCountries: true, viewBonusWindowDays: true },
      },
    },
  });
  if (
    !claim ||
    claim.videoSubmission.platform !== YOUTUBE_PLATFORM ||
    !OPEN_CLAIMS.includes(claim.status)
  ) {
    return null;
  }

  const connection = await liveConnection(claim.resellerId);
  if (!connection?.refreshTokenEncrypted) {
    return record(claimId, skipped('NOT_CONNECTED'), now);
  }

  const { publishedUrl, publishedAt } = claim.videoSubmission;
  const videoId = youtubeVideoIdOf(publishedUrl ?? '');
  if (!videoId || !publishedAt) {
    return record(
      claimId,
      {
        status: 'FAILED',
        errorCode: 'NO_VIDEO_ID',
        videoId: videoId ?? '',
        publishedAt: null,
      },
      now
    );
  }
  const unfinished = (errorCode: string): Outcome => {
    const { readyAt } = reportWindow(
      publishedAt,
      claim.contract.viewBonusWindowDays
    );
    const giveUpAt =
      Math.max(readyAt.getTime(), claim.createdAt.getTime()) +
      ANALYTICS_GIVE_UP_MS;
    return {
      status: now.getTime() > giveUpAt ? 'FAILED' : 'PENDING_DATA',
      errorCode,
      videoId,
      publishedAt: null,
    };
  };

  let accessToken: string;
  try {
    accessToken = await refreshAccessToken(
      youtubeOAuthConfig(),
      decryptYouTubeToken(connection.refreshTokenEncrypted)
    );
  } catch (error) {
    if (error instanceof YouTubeApiError && error.code === 'INVALID_GRANT') {
      // revoked at Google: the token and every figure go at once
      await disconnectYouTube(
        claim.resellerId,
        { actorId: 'reseller-youtube', actorRole: 'SYSTEM_CRON' },
        now
      );
      return record(claimId, skipped('AUTH_REVOKED'), now);
    }
    return record(
      claimId,
      unfinished(
        error instanceof YouTubeApiError ? 'PROVIDER_ERROR' : 'NOT_CONFIGURED'
      ),
      now
    );
  }

  const outcome = await verifyYouTubeVideo({
    accessToken,
    videoId,
    channelId: connection.externalChannelId,
    publishedAt,
    windowDays: claim.contract.viewBonusWindowDays,
    eligibleCountries: stringList(claim.contract.eligibleCountries),
    now,
    pendingSince: claim.createdAt,
  });

  // the reseller may have disconnected while Google was answering
  const still = await liveConnection(claim.resellerId);
  if (still?.externalChannelId !== connection.externalChannelId) {
    return record(claimId, skipped('DISCONNECTED'), now);
  }
  return record(claimId, outcome, now);
}

/** `null`: no API check applies, and the review is left as it is. */
export async function verifyClaimWithYouTube(
  claimId: string,
  now: Date = new Date()
): Promise<ApiEvidence | null> {
  if (!isYouTubeApiEnabled()) return null;
  try {
    return await check(claimId, now);
  } catch (error) {
    console.error('[reseller-youtube] could not check a claim', {
      claimId,
      kind: error instanceof Error ? error.name : 'unknown',
    });
    return {
      status: 'PENDING_DATA',
      errorCode: 'CHECK_ERROR',
      publishedAt: null,
      organicViews: null,
      targetGeoSharePct: null,
      paidViewsDetected: null,
    };
  }
}
