/**
 * Meta Conversions API sender and its retry queue (order TA-T3, plan §6.3/§6.7).
 *
 * The e-mail is normalised and hashed here, at send time. A failed send is queued in Redis WITHOUT
 * the e-mail hash and without the client address, so neither is kept anywhere. `app_ingest` cannot
 * read `<MARKETING_DB>`, so the queue is the only record of what to retry, and the withdrawal key
 * `tracking:withdrawn:<visitor token>` is what stops a retry after consent is withdrawn.
 *
 * Callers check consent on the request first. Nothing here throws to them except
 * `drainCapiRetries` and the withdrawal helpers, which fail when Redis does.
 */
import 'server-only';

import { createHash } from 'crypto';

import { getRedisClient } from '@/lib/redis/client';
import type { TrackableEventName } from '@/lib/tracking/events';
import {
  describeDbError,
  markCapi,
  type CapiStatus,
} from '@/lib/tracking/server/marketing-db';

/** v21.0, the plan's floor, is removed on 2027-01-21. */
export const GRAPH_API_VERSION = 'v26.0';

export const CAPI_MAX_ATTEMPTS = 5;
export const CAPI_RETRY_KEY = 'capi:retry';

/** Meta refuses a web event older than 7 days. */
const WINDOW_SECONDS = 7 * 24 * 60 * 60;
const SEND_TIMEOUT_MS = 5_000;
/** Wait after the 1st, 2nd, 3rd and 4th failure. */
const BACKOFF_MS = [5, 30, 120, 720].map((minutes) => minutes * 60_000);
const DRAIN_BATCH = 50;
/** The cron route has 60 s; jobs not reached stay queued. */
const DRAIN_BUDGET_MS = 45_000;

export interface CapiEventInput {
  eventName: TrackableEventName;
  eventId: string;
  eventSourceUrl: string;
  clientIp?: string;
  userAgent?: string;
  fbp?: string;
  fbc?: string;
  externalIdHash?: string;
  /** Raw address; only its hash leaves this module. */
  email?: string;
  countryCode?: string;
  valueUsd?: number;
  currency?: string;
}

export interface CapiEvent {
  event_name: string;
  event_time: number;
  event_id: string;
  action_source: 'website';
  event_source_url: string;
  user_data: {
    external_id?: string[];
    em?: string[];
    country?: string[];
    client_ip_address?: string;
    client_user_agent?: string;
    fbp?: string;
    fbc?: string;
  };
  custom_data?: { value?: number; currency?: string };
}

export type CapiOutcome = CapiStatus | 'NOT_CONFIGURED';

interface RetryJob {
  visitorToken: string;
  attempts: number;
  event: CapiEvent;
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function config(): { pixelId: string; accessToken: string } | null {
  const pixelId = process.env['NEXT_PUBLIC_META_PIXEL_ID']?.trim();
  const accessToken = process.env['META_CAPI_ACCESS_TOKEN']?.trim();
  return pixelId && accessToken ? { pixelId, accessToken } : null;
}

export function isCapiConfigured(): boolean {
  return config() !== null;
}

export function buildCapiEvent(
  input: CapiEventInput,
  now: number = Date.now()
): CapiEvent {
  const email = input.email?.trim().toLowerCase();
  const userData: CapiEvent['user_data'] = {
    ...(input.externalIdHash && { external_id: [input.externalIdHash] }),
    ...(email && { em: [sha256Hex(email)] }),
    ...(input.countryCode && {
      country: [sha256Hex(input.countryCode.toLowerCase())],
    }),
    ...(input.clientIp && { client_ip_address: input.clientIp }),
    ...(input.userAgent && { client_user_agent: input.userAgent }),
    ...(input.fbp && { fbp: input.fbp }),
    ...(input.fbc && { fbc: input.fbc }),
  };
  const customData: NonNullable<CapiEvent['custom_data']> = {
    ...(input.valueUsd !== undefined && { value: input.valueUsd }),
    ...(input.currency && { currency: input.currency }),
  };
  return {
    event_name: input.eventName,
    event_time: Math.floor(now / 1000),
    event_id: input.eventId,
    action_source: 'website',
    event_source_url: input.eventSourceUrl,
    user_data: userData,
    ...(Object.keys(customData).length > 0 && { custom_data: customData }),
  };
}

const withdrawnKey = (visitorToken: string): string =>
  `tracking:withdrawn:${visitorToken}`;

export async function markWithdrawn(visitorToken: string): Promise<void> {
  await getRedisClient().set(
    withdrawnKey(visitorToken),
    '1',
    'EX',
    WINDOW_SECONDS
  );
}

export async function clearWithdrawal(visitorToken: string): Promise<void> {
  await getRedisClient().del(withdrawnKey(visitorToken));
}

export async function isWithdrawn(visitorToken: string): Promise<boolean> {
  return (await getRedisClient().exists(withdrawnKey(visitorToken))) === 1;
}

/** `null` when Meta accepted the event, else a short reason with no token and no Meta message. */
async function post(
  event: CapiEvent,
  { pixelId, accessToken }: { pixelId: string; accessToken: string }
): Promise<string | null> {
  const testCode = process.env['META_TEST_EVENT_CODE']?.trim();
  try {
    const response = await fetch(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${encodeURIComponent(pixelId)}/events`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // the token goes in the body: URLs are logged, bodies are not
        body: JSON.stringify({
          data: [event],
          ...(testCode && { test_event_code: testCode }),
          access_token: accessToken,
        }),
        cache: 'no-store',
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      }
    );
    if (response.ok) return null;
    const body = (await response.json().catch(() => null)) as {
      error?: { type?: string; code?: number };
    } | null;
    return [`HTTP ${response.status}`, body?.error?.type, body?.error?.code]
      .filter(Boolean)
      .join(' ');
  } catch (error) {
    return error instanceof Error ? error.name : 'send failed';
  }
}

async function mark(
  eventId: string,
  status: CapiStatus,
  error: string | null
): Promise<void> {
  try {
    await markCapi(eventId, status, error);
  } catch (dbError) {
    console.warn(
      '[capi] could not record the outcome:',
      describeDbError(dbError)
    );
  }
}

async function enqueue(job: RetryJob, now: number): Promise<void> {
  const redis = getRedisClient();
  const delay =
    BACKOFF_MS[job.attempts - 1] ?? BACKOFF_MS[BACKOFF_MS.length - 1]!;
  await redis.zadd(CAPI_RETRY_KEY, now + delay, JSON.stringify(job));
  await redis.expire(CAPI_RETRY_KEY, WINDOW_SECONDS);
}

/** First send of a consented event: records the outcome and queues a failure. Never throws. */
export async function sendAndMarkCapi(
  input: CapiEventInput,
  visitorToken: string,
  now: number = Date.now()
): Promise<CapiOutcome> {
  const settings = config();
  if (!settings) return 'NOT_CONFIGURED';

  // The request itself carried consent, so an unreadable key does not block this send. A retry has
  // no request to rely on and does stop (see drainCapiRetries).
  const withdrawn = await isWithdrawn(visitorToken).catch(() => false);
  if (withdrawn) {
    await mark(input.eventId, 'SKIPPED_NO_CONSENT', null);
    return 'SKIPPED_NO_CONSENT';
  }

  const event = buildCapiEvent(input, now);
  const failure = await post(event, settings);
  if (failure === null) {
    await mark(input.eventId, 'SENT', null);
    return 'SENT';
  }

  await mark(input.eventId, 'FAILED', failure);
  const { em: _em, client_ip_address: _ip, ...userData } = event.user_data;
  try {
    await enqueue(
      { visitorToken, attempts: 1, event: { ...event, user_data: userData } },
      now
    );
  } catch (error) {
    console.warn('[capi] retry queue unavailable:', describeDbError(error));
  }
  return 'FAILED';
}

function parseJob(member: string): RetryJob | null {
  try {
    const job = JSON.parse(member) as RetryJob;
    return job?.visitorToken && job.event?.event_id ? job : null;
  } catch {
    return null;
  }
}

export interface DrainSummary {
  sent: number;
  failed: number;
  skipped: number;
  expired: number;
}

export async function drainCapiRetries(
  now: number = Date.now()
): Promise<DrainSummary> {
  const summary: DrainSummary = { sent: 0, failed: 0, skipped: 0, expired: 0 };
  const settings = config();
  if (!settings) return summary;

  const redis = getRedisClient();
  const members = await redis.zrangebyscore(
    CAPI_RETRY_KEY,
    0,
    now,
    'LIMIT',
    0,
    DRAIN_BATCH
  );
  const startedAt = Date.now();

  for (const member of members) {
    if (Date.now() - startedAt > DRAIN_BUDGET_MS) break;

    const job = parseJob(member);
    if (!job || now - job.event.event_time * 1000 >= WINDOW_SECONDS * 1000) {
      await redis.zrem(CAPI_RETRY_KEY, member);
      summary.expired += 1;
      continue;
    }

    // before the claim: if Redis cannot answer, the job stays queued and nothing is sent
    const withdrawn = await isWithdrawn(job.visitorToken);
    // removing it is the claim, so two overlapping runs cannot both send
    if (!(await redis.zrem(CAPI_RETRY_KEY, member))) continue;

    if (withdrawn) {
      await mark(job.event.event_id, 'SKIPPED_NO_CONSENT', null);
      summary.skipped += 1;
      continue;
    }

    const failure = await post(job.event, settings);
    if (failure === null) {
      await mark(job.event.event_id, 'SENT', null);
      summary.sent += 1;
      continue;
    }
    await mark(job.event.event_id, 'FAILED', failure);
    summary.failed += 1;
    const attempts = job.attempts + 1;
    if (attempts < CAPI_MAX_ATTEMPTS) await enqueue({ ...job, attempts }, now);
  }
  return summary;
}
