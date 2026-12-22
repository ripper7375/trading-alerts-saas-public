/**
 * The YouTube Data API v3 and Analytics API v2 calls of View Bonus v2 M3, with plain `fetch` (no
 * SDK) so tests pass a fake. Read-only scopes only; no monetary scope.
 *
 * What the check does for one `YOUTUBE_SHORTS` video (addendum §3.3):
 *  - `videos.list`: the video must belong to the connected channel; its public view count is the
 *    upper bound;
 *  - waits 48 h after the contract window ends, because the analytics lag;
 *  - TWO `reports.query` calls (the traffic-source and country dimensions cannot be combined), both
 *    ending on the window's last day: grace-period days are never counted;
 *  - organic views = all traffic sources except `ADVERTISING`. That is the only paid source of the
 *    channel reports (`PROMOTED` is documented as unpaid; `CAMPAIGN_CARD` exists for content owners
 *    only);
 *  - the target-country share is computed here. The country report omits countries under YouTube's
 *    privacy threshold, so the denominator is the whole view count, never the listed rows alone.
 *
 * Nothing here is stored: the caller keeps the derived figures only (R10). Errors carry a short code,
 * never a token, a URL or a response body.
 *
 * Server only.
 */

import 'server-only';

import { parsePublishedPost } from './urls';
import type { YouTubeOAuthConfig } from './youtube-config';

export const YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/yt-analytics.readonly',
  'https://www.googleapis.com/auth/youtube.readonly',
] as const;

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const DATA_API = 'https://www.googleapis.com/youtube/v3';
const REPORTS_URL = 'https://youtubeanalytics.googleapis.com/v2/reports';

const TIMEOUT_MS = 10_000;
const DAY_MS = 86_400_000;
/** YouTube Analytics data lags by a day or two. */
export const ANALYTICS_LATENCY_MS = 2 * DAY_MS;
/** How long a check may stay pending before it is given up. */
export const ANALYTICS_GIVE_UP_MS = 14 * DAY_MS;
const PAID_TRAFFIC_SOURCE = 'ADVERTISING';

export type YouTubeErrorCode =
  | 'INVALID_GRANT'
  | 'UNAUTHORIZED'
  | 'SCOPES_MISSING'
  | 'NO_REFRESH_TOKEN'
  | 'NO_CHANNEL'
  | 'PROVIDER_ERROR'
  | 'NETWORK'
  | 'BAD_RESPONSE';

export class YouTubeApiError extends Error {
  constructor(
    readonly code: YouTubeErrorCode,
    readonly status?: number
  ) {
    super(`YouTube API: ${code}`);
    this.name = 'YouTubeApiError';
  }
}

export interface YouTubeDeps {
  fetch?: typeof fetch;
}

/** The video id of a `YOUTUBE_SHORTS` link, by the same rule as the duplicate-post check. */
export function youtubeVideoIdOf(publishedUrl: string): string | null {
  const parsed = parsePublishedPost('YOUTUBE_SHORTS', publishedUrl);
  return parsed.ok ? parsed.canonicalPostId : null;
}

async function call(
  url: string,
  init: RequestInit,
  deps: YouTubeDeps
): Promise<Response> {
  try {
    return await (deps.fetch ?? fetch)(url, {
      ...init,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new YouTubeApiError('NETWORK');
  }
}

async function jsonOf(response: Response): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await response.json();
    if (body && typeof body === 'object') {
      return body as Record<string, unknown>;
    }
  } catch {
    // falls through to the same refusal
  }
  throw new YouTubeApiError('BAD_RESPONSE', response.status);
}

async function getJson(
  url: URL,
  accessToken: string,
  deps: YouTubeDeps
): Promise<Record<string, unknown>> {
  const response = await call(
    url.toString(),
    { headers: { Authorization: `Bearer ${accessToken}` } },
    deps
  );
  if (!response.ok) {
    throw new YouTubeApiError(
      response.status === 401 ? 'UNAUTHORIZED' : 'PROVIDER_ERROR',
      response.status
    );
  }
  return jsonOf(response);
}

// ─── OAuth ──────────────────────────────────────────────────────────────────────

export function buildAuthorizationUrl(
  config: YouTubeOAuthConfig,
  state: string
): string {
  const url = new URL(AUTH_URL);
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', YOUTUBE_SCOPES.join(' '));
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'false');
  url.searchParams.set('state', state);
  return url.toString();
}

async function tokenRequest(
  form: Record<string, string>,
  deps: YouTubeDeps
): Promise<Record<string, unknown>> {
  const response = await call(
    TOKEN_URL,
    { method: 'POST', body: new URLSearchParams(form) },
    deps
  );
  if (!response.ok) {
    const body = await jsonOf(response).catch(
      (): Record<string, unknown> => ({})
    );
    throw new YouTubeApiError(
      body['error'] === 'invalid_grant' ? 'INVALID_GRANT' : 'PROVIDER_ERROR',
      response.status
    );
  }
  return jsonOf(response);
}

export async function exchangeAuthorizationCode(
  config: YouTubeOAuthConfig,
  code: string,
  deps: YouTubeDeps = {}
): Promise<{ accessToken: string; refreshToken: string; scopes: string }> {
  const body = await tokenRequest(
    {
      grant_type: 'authorization_code',
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
    },
    deps
  );
  const accessToken = body['access_token'];
  const refreshToken = body['refresh_token'];
  const scopes = typeof body['scope'] === 'string' ? body['scope'] : '';
  if (typeof accessToken !== 'string') {
    throw new YouTubeApiError('BAD_RESPONSE');
  }
  if (typeof refreshToken !== 'string') {
    throw new YouTubeApiError('NO_REFRESH_TOKEN');
  }
  // granular consent: the person may untick a permission
  const granted = new Set(scopes.split(' '));
  if (!YOUTUBE_SCOPES.every((scope) => granted.has(scope))) {
    throw new YouTubeApiError('SCOPES_MISSING');
  }
  return { accessToken, refreshToken, scopes };
}

export async function refreshAccessToken(
  config: YouTubeOAuthConfig,
  refreshToken: string,
  deps: YouTubeDeps = {}
): Promise<string> {
  const body = await tokenRequest(
    {
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: config.clientId,
      client_secret: config.clientSecret,
    },
    deps
  );
  if (typeof body['access_token'] !== 'string') {
    throw new YouTubeApiError('BAD_RESPONSE');
  }
  return body['access_token'];
}

/** Best effort: `false` when Google did not accept it. The caller wipes its copy either way. */
export async function revokeToken(
  token: string,
  deps: YouTubeDeps = {}
): Promise<boolean> {
  const response = await call(
    REVOKE_URL,
    { method: 'POST', body: new URLSearchParams({ token }) },
    deps
  );
  return response.ok;
}

// ─── Data API ───────────────────────────────────────────────────────────────────

interface Resource {
  id?: unknown;
  snippet?: { title?: unknown; channelId?: unknown; publishedAt?: unknown };
  statistics?: { viewCount?: unknown };
}

const firstItem = (body: Record<string, unknown>): Resource | null =>
  Array.isArray(body['items'])
    ? ((body['items'][0] as Resource | undefined) ?? null)
    : null;

export async function fetchOwnChannel(
  accessToken: string,
  deps: YouTubeDeps = {}
): Promise<{ id: string; title: string | null } | null> {
  const url = new URL(`${DATA_API}/channels`);
  url.searchParams.set('part', 'id,snippet');
  url.searchParams.set('mine', 'true');
  const item = firstItem(await getJson(url, accessToken, deps));
  if (!item || typeof item.id !== 'string') return null;
  const title = item.snippet?.title;
  return {
    id: item.id,
    title: typeof title === 'string' ? title.slice(0, 200) : null,
  };
}

async function fetchVideo(
  accessToken: string,
  videoId: string,
  deps: YouTubeDeps
): Promise<{
  channelId: string;
  publishedAt: Date;
  viewCount: number;
} | null> {
  const url = new URL(`${DATA_API}/videos`);
  url.searchParams.set('part', 'snippet,status,statistics');
  url.searchParams.set('id', videoId);
  const item = firstItem(await getJson(url, accessToken, deps));
  if (!item) return null;
  const channelId = item.snippet?.channelId;
  const publishedAt = new Date(String(item.snippet?.publishedAt));
  const viewCount = Number(item.statistics?.viewCount);
  if (
    typeof channelId !== 'string' ||
    Number.isNaN(publishedAt.getTime()) ||
    !Number.isInteger(viewCount)
  ) {
    throw new YouTubeApiError('BAD_RESPONSE');
  }
  return { channelId, publishedAt, viewCount };
}

// ─── Analytics API ──────────────────────────────────────────────────────────────

/** The Analytics API reports whole days in Pacific time. */
export function pacificDate(instant: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/** The dates of the report: publication to the last day of the CONTRACT window, never later. */
export function reportWindow(
  publishedAt: Date,
  windowDays: number
): {
  startDate: string;
  endDate: string;
  windowEndsAt: Date;
  readyAt: Date;
} {
  const windowEndsAt = new Date(publishedAt.getTime() + windowDays * DAY_MS);
  return {
    startDate: pacificDate(publishedAt),
    endDate: pacificDate(windowEndsAt),
    windowEndsAt,
    readyAt: new Date(windowEndsAt.getTime() + ANALYTICS_LATENCY_MS),
  };
}

async function queryViews(
  accessToken: string,
  videoId: string,
  dimension: 'insightTrafficSourceType' | 'country',
  range: { startDate: string; endDate: string },
  deps: YouTubeDeps
): Promise<Array<[string, number]>> {
  const url = new URL(REPORTS_URL);
  url.searchParams.set('ids', 'channel==MINE');
  url.searchParams.set('startDate', range.startDate);
  url.searchParams.set('endDate', range.endDate);
  url.searchParams.set('metrics', 'views');
  url.searchParams.set('dimensions', dimension);
  url.searchParams.set('filters', `video==${videoId}`);
  const body = await getJson(url, accessToken, deps);
  const rows = body['rows'] ?? [];
  if (!Array.isArray(rows)) throw new YouTubeApiError('BAD_RESPONSE');
  return rows.map((row: unknown): [string, number] => {
    const [key, views] = Array.isArray(row) ? row : [];
    if (typeof key !== 'string' || !Number.isInteger(views) || views < 0) {
      throw new YouTubeApiError('BAD_RESPONSE');
    }
    return [key, views as number];
  });
}

// ─── The check ──────────────────────────────────────────────────────────────────

export interface YouTubeVerifyInput {
  accessToken: string;
  videoId: string;
  /** The connected channel: the video must be on it. */
  channelId: string;
  /** As stored on the video submission: the contract window is counted from it. */
  publishedAt: Date;
  windowDays: number;
  eligibleCountries: string[];
  now: Date;
  /** When the claim was filed: a pending check is given up relative to it. */
  pendingSince: Date;
}

export type YouTubeVerification =
  | {
      status: 'VERIFIED';
      videoId: string;
      publishedAt: Date;
      organicViews: number;
      paidViewsDetected: boolean;
      /** Percent with two decimals; `null` when YouTube listed no country. */
      targetGeoSharePct: number | null;
    }
  | {
      status: 'PENDING_DATA' | 'FAILED';
      errorCode: string;
      videoId: string;
      publishedAt: Date | null;
    };

const sum = (rows: Array<[string, number]>): number =>
  rows.reduce((total, [, views]) => total + views, 0);

/** Never throws for a provider problem: that is a pending check, not a failed claim. */
export async function verifyYouTubeVideo(
  input: YouTubeVerifyInput,
  deps: YouTubeDeps = {}
): Promise<YouTubeVerification> {
  const { videoId, accessToken, now } = input;
  const contract = reportWindow(input.publishedAt, input.windowDays);
  const giveUpAt =
    Math.max(contract.readyAt.getTime(), input.pendingSince.getTime()) +
    ANALYTICS_GIVE_UP_MS;
  let publishedAt: Date | null = null;

  const stop = (
    status: 'PENDING_DATA' | 'FAILED',
    errorCode: string
  ): YouTubeVerification => ({ status, errorCode, videoId, publishedAt });
  const wait = (errorCode: string): YouTubeVerification =>
    now.getTime() > giveUpAt
      ? stop('FAILED', 'DATA_UNAVAILABLE')
      : stop('PENDING_DATA', errorCode);

  try {
    const video = await fetchVideo(accessToken, videoId, deps);
    if (!video) return stop('FAILED', 'VIDEO_NOT_FOUND');
    publishedAt = video.publishedAt;
    if (video.channelId !== input.channelId) {
      return stop('FAILED', 'OWNERSHIP_MISMATCH');
    }
    if (now < contract.readyAt) return stop('PENDING_DATA', 'AWAITING_LATENCY');

    // no view exists before the real publication, so starting there loses nothing
    const startDate = pacificDate(
      video.publishedAt < input.publishedAt
        ? video.publishedAt
        : input.publishedAt
    );
    const range = { startDate, endDate: contract.endDate };
    const [traffic, countries] = await Promise.all([
      queryViews(accessToken, videoId, 'insightTrafficSourceType', range, deps),
      queryViews(accessToken, videoId, 'country', range, deps),
    ]);

    const total = sum(traffic);
    if (traffic.length === 0 && video.viewCount > 0) {
      return wait('NO_ANALYTICS_ROWS');
    }
    const paid = sum(
      traffic.filter(([source]) => source === PAID_TRAFFIC_SOURCE)
    );
    const organicViews = total - paid;
    if (organicViews > video.viewCount) {
      return stop('FAILED', 'VIEWS_ABOVE_PUBLIC_COUNT');
    }

    const eligible = new Set(
      input.eligibleCountries.map((c) => c.toUpperCase())
    );
    const target = sum(
      countries.filter(([code]) => eligible.has(code.toUpperCase()))
    );
    const denominator = Math.max(total, sum(countries));
    return {
      status: 'VERIFIED',
      videoId,
      publishedAt: video.publishedAt,
      organicViews,
      paidViewsDetected: paid > 0,
      targetGeoSharePct:
        countries.length === 0 || denominator === 0
          ? null
          : Math.floor((target * 10_000) / denominator + 0.5) / 100,
    };
  } catch (error) {
    if (!(error instanceof YouTubeApiError)) throw error;
    return wait('PROVIDER_ERROR');
  }
}
