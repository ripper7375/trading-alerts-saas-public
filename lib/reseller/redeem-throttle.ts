/**
 * Failure throttle for `POST /api/reseller/redeem` (Reseller M2, C-02).
 *
 * What it limits: wrong, unactivated, used or withdrawn codes, i.e. guessing. A
 * successful redemption and a refusal that is not a guess (a live card plan, the
 * 365-day cap) never count. `lib/rate-limit.ts` `checkRateLimit` counts every
 * request, so a customer who redeems a code would spend the budget; it is not
 * used here.
 *
 * Limits (fixed window that starts at the first hit): 5 failures per 15 minutes
 * per user and 30 failures per 15 minutes per client address (an IPv6 address is
 * keyed by its /64 prefix, as one subscriber holds the whole /64).
 *
 * How it counts: the attempt is RESERVED first (`reserveRedeemAttempt` raises
 * both counters before the code is looked up) and given back
 * (`releaseRedeemAttempt`) when the outcome was no failure. Counting first is
 * what makes the limit hold under a parallel burst: "look, then record" lets
 * every request of the burst read a counter that is still zero (the same design
 * as `lib/auth/auth-throttle.ts`). At rest the counters hold failures only.
 *
 * Redis down: FAIL CLOSED. Every function throws `RedeemThrottleUnavailableError`
 * and the route answers 503 `RATE_LIMIT_UNAVAILABLE`; unlike sign-in, a pass code
 * is a bearer secret worth money, so no check means no redemption. The Vercel
 * Firewall rule on the route is the second line.
 *
 * Privacy: no code, and nothing derived from one, is ever put in a Redis key, a
 * log line or a FraudAlert. `recordRedeemFailure` raises a deduplicated
 * `RESELLER_CODE_GUESSING` FraudAlert (one per user per UTC hour) that holds the
 * failure count and the address only.
 *
 * @module lib/reseller/redeem-throttle
 */

import 'server-only';

import { isIP } from 'net';

import { prisma } from '@/lib/db/prisma';
import { getRedisClient } from '@/lib/redis/client';

/** Failures one user may make in a window. */
export const REDEEM_USER_FAILURE_LIMIT = 5;
/** Failures one client address (IPv6: one /64) may make in a window. */
export const REDEEM_IP_FAILURE_LIMIT = 30;
export const REDEEM_WINDOW_SECONDS = 15 * 60;
/** Failures of one user in an hour that raise a FraudAlert. */
export const REDEEM_FRAUD_ALERT_THRESHOLD = 10;
export const REDEEM_FRAUD_PATTERN = 'RESELLER_CODE_GUESSING';

/** How a code failed. Only these count as guessing. */
export type RedeemFailureKind =
  | 'INVALID'
  | 'NOT_ACTIVATED'
  | 'UNAVAILABLE'
  | 'ALREADY_REDEEMED';

/** Redis (or the counter script) failed: the route must refuse, not allow. */
export class RedeemThrottleUnavailableError extends Error {
  constructor(cause?: unknown) {
    super('Redeem throttle unavailable');
    this.name = 'RedeemThrottleUnavailableError';
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
  }
}

export const redeemThrottleKeys = {
  user: (userId: string): string => `reseller:redeem:fail:user:${userId}`,
  ip: (ipKey: string): string => `reseller:redeem:fail:ip:${ipKey}`,
  hour: (userId: string, hourBucket: string): string =>
    `reseller:redeem:fail:hour:${userId}:${hourBucket}`,
  alert: (userId: string, hourBucket: string): string =>
    `reseller:redeem:alert:${userId}:${hourBucket}`,
} as const;

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CLIENT ADDRESS KEY
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** Expands an IPv6 text address to its 8 hextets, or null. */
function ipv6Hextets(ip: string): number[] | null {
  let text = ip.toLowerCase();
  const zone = text.indexOf('%');
  if (zone !== -1) text = text.slice(0, zone);

  // An embedded IPv4 tail (::ffff:1.2.3.4) is two hextets.
  const tail = text.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (tail) {
    if (isIP(tail[2] as string) !== 4) return null;
    const octets = (tail[2] as string).split('.').map(Number);
    const high = ((octets[0] as number) << 8) | (octets[1] as number);
    const low = ((octets[2] as number) << 8) | (octets[3] as number);
    text = `${tail[1]}${high.toString(16)}:${low.toString(16)}`;
  }

  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? (halves[0] as string).split(':') : [];
  const rest =
    halves.length === 2 && halves[1] ? (halves[1] as string).split(':') : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 1) return null;
  const groups =
    halves.length === 1
      ? head
      : [...head, ...Array<string>(missing).fill('0'), ...rest];
  const values = groups.map((g) =>
    /^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN
  );
  return values.length === 8 && values.every((v) => !Number.isNaN(v))
    ? values
    : null;
}

/**
 * The Redis key part for a client address: the IPv4 address, or the first 64
 * bits of an IPv6 address; an IPv4-mapped IPv6 address is keyed as IPv4. `null`
 * for anything that is not an address (the per-address counter is then skipped;
 * the per-user one is not).
 */
export function ipThrottleKey(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const trimmed = ip.trim();
  const family = isIP(trimmed.split('%')[0] as string);
  if (family === 4) return `v4:${trimmed}`;
  if (family !== 6) return null;
  const hextets = ipv6Hextets(trimmed);
  if (!hextets) return null;
  if (hextets.slice(0, 5).every((h) => h === 0) && hextets[5] === 0xffff) {
    const a = hextets[6] as number;
    const b = hextets[7] as number;
    return `v4:${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  return `v6:${hextets
    .slice(0, 4)
    .map((h) => h.toString(16))
    .join(':')}`;
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// RESERVE / RELEASE
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export interface RedeemReservation {
  /** The counters this attempt raised: give them back when it was no failure. */
  keys: string[];
}

export type RedeemThrottleVerdict =
  | { blocked: false; reservation: RedeemReservation }
  | {
      blocked: true;
      retryAfterSeconds: number;
      reservation: RedeemReservation;
    };

const DECREMENT_IF_POSITIVE = `
local n = tonumber(redis.call('GET', KEYS[1]) or '0')
if n > 0 then return redis.call('DECR', KEYS[1]) end
return 0
`;

/**
 * Counts one attempt against the user and the address, before the code is
 * looked up. A refused attempt still raised the counters (it does not extend the
 * window). A counter without a lifetime (a lost EXPIRE) is given one.
 *
 * @throws RedeemThrottleUnavailableError on any Redis failure.
 */
export async function reserveRedeemAttempt(input: {
  userId: string;
  ip?: string | null;
}): Promise<RedeemThrottleVerdict> {
  const ipKey = ipThrottleKey(input.ip);
  const limits: Array<{ key: string; limit: number }> = [
    {
      key: redeemThrottleKeys.user(input.userId),
      limit: REDEEM_USER_FAILURE_LIMIT,
    },
  ];
  if (ipKey) {
    limits.push({
      key: redeemThrottleKeys.ip(ipKey),
      limit: REDEEM_IP_FAILURE_LIMIT,
    });
  }

  try {
    const redis = getRedisClient();
    const counted = await Promise.all(
      limits.map(async ({ key, limit }) => {
        const count = await redis.incr(key);
        let ttl = await redis.ttl(key);
        if (ttl < 0) {
          await redis.expire(key, REDEEM_WINDOW_SECONDS);
          ttl = REDEEM_WINDOW_SECONDS;
        }
        return { blocked: count > limit, ttl };
      })
    );
    const reservation = { keys: limits.map((l) => l.key) };
    const over = counted.filter((c) => c.blocked);
    if (over.length === 0) return { blocked: false, reservation };
    return {
      blocked: true,
      retryAfterSeconds: Math.max(1, ...over.map((c) => c.ttl)),
      reservation,
    };
  } catch (error) {
    throw new RedeemThrottleUnavailableError(error);
  }
}

/**
 * Gives one reservation back: the attempt was no failure (a redemption, or a
 * refusal that is not guessing). Never below zero. Best effort: a Redis error
 * here leaves the attempt counted, which is the safe side.
 */
export async function releaseRedeemAttempt(
  reservation: RedeemReservation
): Promise<void> {
  if (reservation.keys.length === 0) return;
  try {
    const redis = getRedisClient();
    await Promise.all(
      reservation.keys.map((key) => redis.eval(DECREMENT_IF_POSITIVE, 1, key))
    );
  } catch (error) {
    console.warn(
      '[RedeemThrottle] Redis unavailable during release; the attempt stays counted:',
      error instanceof Error ? error.message : String(error)
    );
  }
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// FAILURE RECORD + FRAUD ALERT
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** `YYYYMMDDHH` in UTC: the hour a failure belongs to. */
export function utcHourBucket(now: Date): string {
  return now.toISOString().slice(0, 13).replace(/[-T]/g, '');
}

/**
 * Records one failed attempt (the reservation made at the start already counts
 * it in the 15-minute counters) and raises the guessing alert at the 10th
 * failure of the user in an hour. At most one FraudAlert per user and UTC hour:
 * an atomic `SET NX` is the gate, so a burst cannot write a pile of alerts. The
 * alert holds the failure count and the address; never a code, never what was
 * typed. Best effort: a failure here is logged without detail and never changes
 * the answer the user gets.
 */
export async function recordRedeemFailure(input: {
  userId: string;
  ip?: string | null;
  kind: RedeemFailureKind;
  now?: Date;
}): Promise<void> {
  const now = input.now ?? new Date();
  const bucket = utcHourBucket(now);
  try {
    const redis = getRedisClient();
    const hourKey = redeemThrottleKeys.hour(input.userId, bucket);
    const failures = await redis.incr(hourKey);
    if (failures === 1) await redis.expire(hourKey, 2 * 60 * 60);
    if (failures < REDEEM_FRAUD_ALERT_THRESHOLD) return;

    const gate = await redis.set(
      redeemThrottleKeys.alert(input.userId, bucket),
      '1',
      'EX',
      2 * 60 * 60,
      'NX'
    );
    if (gate !== 'OK') return;

    await prisma.fraudAlert.create({
      data: {
        userId: input.userId,
        pattern: REDEEM_FRAUD_PATTERN,
        severity: 'MEDIUM',
        description: `${failures} failed reseller pass code attempts in one hour`,
        ipAddress: input.ip ?? null,
        additionalData: {
          failureCount: failures,
          windowHourUtc: bucket,
          lastFailureKind: input.kind,
        },
      },
    });
  } catch (error) {
    console.warn(
      '[RedeemThrottle] Could not record a failed attempt:',
      error instanceof Error ? error.message : String(error)
    );
  }
}
