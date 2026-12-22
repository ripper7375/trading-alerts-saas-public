/**
 * A reseller's YouTube connection (View Bonus v2 M3): connect, disconnect, the status the portal
 * shows and the daily cleanup.
 *
 * Rules held here:
 *  - the CSRF `state` is random, single-use, 10 minutes, and bound to the reseller who started;
 *  - only the refresh token is kept, encrypted; it is wiped the moment the connection ends, whether
 *    or not Google accepted the revoke;
 *  - when a connection ends, every stored API figure of that reseller goes with it, and so do the
 *    channel id and title. What stays on a decided claim is our own decision record (source,
 *    status, time, the approved views). No YouTube data goes into the append-only audit log;
 *  - API figures are not kept longer than 30 days (YouTube API Services policy III.E.4), and the
 *    authorization is re-checked before the 30 days run out.
 *
 * Nothing here logs a token, a code or a state. Server only.
 */

import 'server-only';

import { randomBytes } from 'crypto';

import { prisma } from '@/lib/db/prisma';
import { getRedisClient } from '@/lib/redis/client';

import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import {
  YouTubeApiError,
  buildAuthorizationUrl,
  exchangeAuthorizationCode,
  fetchOwnChannel,
  refreshAccessToken,
  revokeToken,
} from './youtube-api';
import {
  decryptYouTubeToken,
  encryptYouTubeToken,
  isYouTubeApiUsable,
  youtubeOAuthConfig,
} from './youtube-config';

export const YOUTUBE_PLATFORM = 'YOUTUBE_SHORTS';
const STATE_PREFIX = 'reseller:youtube:oauth:';
const STATE_TTL_SECONDS = 10 * 60;
const STATE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const DAY_MS = 86_400_000;
/** The authorization is re-checked before YouTube's 30 days. */
const REVERIFY_AFTER_MS = 25 * DAY_MS;
const API_DATA_MAX_AGE_MS = 30 * DAY_MS;
/** A claim window without a grace cutoff (legacy contracts) is held open this long. */
const LEGACY_GRACE_DAYS = 30;
/** The single reject grace of D14. */
const REJECT_GRACE_DAYS = 7;
const MAINTENANCE_BATCH = 500;

const OPEN_CLAIMS = ['SUBMITTED', 'UNDER_REVIEW'];
const DECIDED_CLAIMS = ['APPROVED', 'PAID', 'REJECTED'];
const LIVE_CONTRACTS = ['ACTIVE', 'SCHEDULED', 'DRAFT'];

/** The columns that hold something YouTube told us. */
const NO_API_FIGURES = {
  apiVideoId: null,
  apiPublishedAt: null,
  apiOrganicViews: null,
  apiTargetGeoSharePct: null,
  apiPaidViewsDetected: null,
} as const;

export interface ConnectionActor {
  actorId: string;
  actorRole: 'RESELLER' | 'SYSTEM_CRON';
  ipAddress?: string | null;
}

const openClaimsOf = (resellerId: string) => ({
  resellerId,
  status: { in: [...OPEN_CLAIMS] },
});

const keyOf = (resellerId: string) => ({
  resellerId_platform: { resellerId, platform: YOUTUBE_PLATFORM },
});

/** Mints the state and answers Google's consent URL. */
export async function startYouTubeConnect(resellerId: string): Promise<string> {
  const config = youtubeOAuthConfig();
  const state = randomBytes(32).toString('base64url');
  await getRedisClient().set(
    `${STATE_PREFIX}${state}`,
    resellerId,
    'EX',
    STATE_TTL_SECONDS
  );
  return buildAuthorizationUrl(config, state);
}

/** Reads and deletes in one transaction: a replayed or foreign state is refused. */
export async function consumeOAuthState(
  state: string,
  resellerId: string
): Promise<boolean> {
  if (!STATE_PATTERN.test(state)) return false;
  const key = `${STATE_PREFIX}${state}`;
  const replies = await getRedisClient().multi().get(key).del(key).exec();
  return replies?.[0]?.[1] === resellerId;
}

/** Exchanges the code, reads the channel and stores the connection. */
export async function completeYouTubeConnect(
  resellerId: string,
  code: string,
  ipAddress: string | null,
  now: Date = new Date()
): Promise<void> {
  const config = youtubeOAuthConfig();
  const tokens = await exchangeAuthorizationCode(config, code);
  const channel = await fetchOwnChannel(tokens.accessToken);
  if (!channel) {
    await revokeToken(tokens.refreshToken).catch(() => false);
    throw new YouTubeApiError('NO_CHANNEL');
  }

  const existing = await prisma.resellerPlatformConnection.findUnique({
    where: keyOf(resellerId),
    select: { externalChannelId: true },
  });
  if (existing && existing.externalChannelId !== channel.id) {
    // figures of the other channel are not this authorization's
    await clearYouTubeApiData(resellerId);
  }

  const data = {
    externalChannelId: channel.id,
    externalChannelTitle: channel.title,
    refreshTokenEncrypted: encryptYouTubeToken(tokens.refreshToken),
    scopes: tokens.scopes,
    connectedAt: now,
    revokedAt: null,
  };
  await prisma.resellerPlatformConnection.upsert({
    where: keyOf(resellerId),
    create: { resellerId, platform: YOUTUBE_PLATFORM, ...data },
    update: data,
  });

  // claims filed while no channel was connected are checked by the next recovery run
  const waiting = { claim: openClaimsOf(resellerId), apiStatus: 'SKIPPED' };
  await prisma.resellerBonusAiReview.updateMany({
    where: { ...waiting, triageLane: 'GREEN' },
    data: { triageLane: 'AMBER' },
  });
  await prisma.resellerBonusAiReview.updateMany({
    where: waiting,
    data: { apiStatus: 'PENDING_DATA', apiErrorCode: null },
  });

  await writeResellerAudit(prisma, {
    resellerId,
    actorId: resellerId,
    actorRole: 'RESELLER',
    action: RESELLER_ADMIN_ACTION.YOUTUBE_CONNECTED,
    entityType: 'ResellerProfile',
    entityId: resellerId,
    ipAddress,
  });
}

/**
 * Removes every API figure of one reseller. An undecided claim loses its verification with it, and
 * a GREEN that rested on the API goes to AMBER.
 */
export async function clearYouTubeApiData(resellerId: string): Promise<void> {
  const open = openClaimsOf(resellerId);
  await prisma.resellerBonusAiReview.updateMany({
    where: { claim: open, apiStatus: 'VERIFIED', triageLane: 'GREEN' },
    data: { triageLane: 'AMBER' },
  });
  await prisma.resellerBonusAiReview.updateMany({
    where: {
      claim: open,
      apiStatus: { in: ['VERIFIED', 'PENDING_DATA', 'FAILED'] },
    },
    data: {
      apiStatus: 'SKIPPED',
      apiErrorCode: 'DISCONNECTED',
      apiVerifiedAt: null,
      verificationSource: 'VIDEO_AI',
    },
  });
  await prisma.resellerBonusAiReview.updateMany({
    where: { claim: { resellerId } },
    data: { ...NO_API_FIGURES },
  });
}

/** Revokes at Google (best effort), wipes the token and the figures. `false`: nothing was live. */
export async function disconnectYouTube(
  resellerId: string,
  actor: ConnectionActor,
  now: Date = new Date()
): Promise<boolean> {
  const connection = await prisma.resellerPlatformConnection.findUnique({
    where: keyOf(resellerId),
    select: { id: true, refreshTokenEncrypted: true, revokedAt: true },
  });
  if (!connection) return false;

  if (connection.refreshTokenEncrypted) {
    try {
      await revokeToken(decryptYouTubeToken(connection.refreshTokenEncrypted));
    } catch {
      console.error('[reseller-youtube] could not revoke at Google', {
        resellerId,
      });
    }
  }
  const live = connection.revokedAt === null;
  if (live || connection.refreshTokenEncrypted) {
    await prisma.resellerPlatformConnection.updateMany({
      where: { id: connection.id },
      data: {
        refreshTokenEncrypted: null,
        revokedAt: now,
        externalChannelId: '',
        externalChannelTitle: null,
      },
    });
  }
  await clearYouTubeApiData(resellerId);
  if (live) {
    await writeResellerAudit(prisma, {
      resellerId,
      actorId: actor.actorId,
      actorRole: actor.actorRole,
      action: RESELLER_ADMIN_ACTION.YOUTUBE_DISCONNECTED,
      entityType: 'ResellerProfile',
      entityId: resellerId,
      ipAddress: actor.ipAddress ?? null,
    });
  }
  return live;
}

export type YouTubeStatus =
  | { enabled: false }
  | { enabled: true; connected: boolean; channelTitle: string | null };

/** What the portal card shows. Never a token, a channel id or a scope list. */
export async function getYouTubeStatus(
  resellerId: string
): Promise<YouTubeStatus> {
  if (!isYouTubeApiUsable()) return { enabled: false };
  const connection = await prisma.resellerPlatformConnection.findUnique({
    where: keyOf(resellerId),
    select: {
      externalChannelTitle: true,
      revokedAt: true,
      refreshTokenEncrypted: true,
    },
  });
  const connected = Boolean(
    connection &&
      connection.revokedAt === null &&
      connection.refreshTokenEncrypted
  );
  return {
    enabled: true,
    connected,
    channelTitle: connected ? (connection?.externalChannelTitle ?? null) : null,
  };
}

/** Whether a partnership that ended still has something the API may be asked about. */
async function nothingLeftToClaim(
  resellerId: string,
  now: Date
): Promise<boolean> {
  const open = await prisma.resellerViewBonusClaim.count({
    where: openClaimsOf(resellerId),
  });
  if (open > 0) return false;
  const videos = await prisma.resellerVideoSubmission.findMany({
    where: {
      resellerId,
      platform: YOUTUBE_PLATFORM,
      publishedAt: { not: null },
    },
    select: {
      publishedAt: true,
      contract: {
        select: { viewBonusWindowDays: true, viewBonusGraceDays: true },
      },
    },
    orderBy: { publishedAt: 'desc' },
    take: MAINTENANCE_BATCH,
  });
  return videos.every((video) => {
    if (!video.publishedAt) return true;
    const days =
      video.contract.viewBonusWindowDays +
      (video.contract.viewBonusGraceDays ?? LEGACY_GRACE_DAYS) +
      REJECT_GRACE_DAYS;
    return video.publishedAt.getTime() + days * DAY_MS < now.getTime();
  });
}

/** Contract breach, termination and account deletion end the connection (addendum §3.3). */
async function connectionMustEnd(
  connection: {
    resellerId: string;
    reseller: { userId: string; status: string };
  },
  now: Date
): Promise<boolean> {
  if (connection.reseller.status === 'TERMINATED') return true;
  const owner = await prisma.user.findUnique({
    where: { id: connection.reseller.userId },
    select: { deletedAt: true, isActive: true },
  });
  if (!owner || owner.deletedAt !== null || !owner.isActive) return true;

  const contracts = await prisma.resellerContract.findMany({
    where: { resellerId: connection.resellerId },
    select: { status: true },
  });
  if (contracts.length === 0) return false;
  if (contracts.some((c) => LIVE_CONTRACTS.includes(c.status))) return false;
  if (contracts.some((c) => c.status === 'TERMINATED_BREACH')) return true;
  return nothingLeftToClaim(connection.resellerId, now);
}

export interface YouTubeMaintenance {
  disconnected: number;
  verified: number;
  failed: number;
}

/**
 * The daily pass (from `/api/cron/reseller-retention`): ends connections that must end, re-checks
 * authorizations nearing 30 days and drops API figures that may no longer be kept.
 */
export async function maintainYouTubeConnections(
  now: Date = new Date()
): Promise<YouTubeMaintenance> {
  const result: YouTubeMaintenance = {
    disconnected: 0,
    verified: 0,
    failed: 0,
  };
  const cron: ConnectionActor = {
    actorId: 'reseller-retention',
    actorRole: 'SYSTEM_CRON',
  };
  const connections = await prisma.resellerPlatformConnection.findMany({
    where: { refreshTokenEncrypted: { not: null } },
    select: {
      id: true,
      resellerId: true,
      updatedAt: true,
      refreshTokenEncrypted: true,
      reseller: { select: { userId: true, status: true } },
    },
    orderBy: { updatedAt: 'asc' },
    take: MAINTENANCE_BATCH,
  });

  for (const connection of connections) {
    try {
      if (await connectionMustEnd(connection, now)) {
        await disconnectYouTube(connection.resellerId, cron, now);
        result.disconnected += 1;
        continue;
      }
      const age = now.getTime() - connection.updatedAt.getTime();
      if (age < REVERIFY_AFTER_MS || !isYouTubeApiUsable()) continue;
      const accessToken = await refreshAccessToken(
        youtubeOAuthConfig(),
        decryptYouTubeToken(connection.refreshTokenEncrypted as string)
      );
      const channel = await fetchOwnChannel(accessToken);
      await prisma.resellerPlatformConnection.updateMany({
        where: { id: connection.id },
        data: {
          updatedAt: now,
          ...(channel ? { externalChannelTitle: channel.title } : {}),
        },
      });
      result.verified += 1;
    } catch (error) {
      if (error instanceof YouTubeApiError && error.code === 'INVALID_GRANT') {
        await disconnectYouTube(connection.resellerId, cron, now);
        result.disconnected += 1;
        continue;
      }
      result.failed += 1;
      console.error('[reseller-youtube] could not maintain a connection', {
        resellerId: connection.resellerId,
        kind: error instanceof Error ? error.name : 'unknown',
      });
    }
  }

  await expireApiData(now);
  return result;
}

async function expireApiData(now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - API_DATA_MAX_AGE_MS);
  const decided = { status: { in: [...DECIDED_CLAIMS] } };
  await prisma.resellerBonusAiReview.updateMany({
    where: { apiVerifiedAt: { lte: cutoff }, claim: decided },
    data: { ...NO_API_FIGURES },
  });
  await prisma.resellerBonusAiReview.updateMany({
    where: {
      apiVerifiedAt: null,
      apiVideoId: { not: null },
      updatedAt: { lte: cutoff },
      claim: decided,
    },
    data: { ...NO_API_FIGURES },
  });
  // an undecided claim that old is checked again rather than judged on stale figures
  const stale = {
    apiVerifiedAt: { lte: cutoff },
    claim: { status: { in: [...OPEN_CLAIMS] } },
  };
  await prisma.resellerBonusAiReview.updateMany({
    where: { ...stale, triageLane: 'GREEN' },
    data: { triageLane: 'AMBER' },
  });
  await prisma.resellerBonusAiReview.updateMany({
    where: stale,
    data: {
      ...NO_API_FIGURES,
      apiStatus: 'PENDING_DATA',
      apiErrorCode: null,
      apiVerifiedAt: null,
      verificationSource: 'VIDEO_AI',
    },
  });
  // a check that was still running while its connection ended
  await prisma.resellerBonusAiReview.updateMany({
    where: {
      apiVideoId: { not: null },
      claim: {
        reseller: {
          platformConnections: { some: { revokedAt: { not: null } } },
        },
      },
    },
    data: { ...NO_API_FIGURES },
  });
}
