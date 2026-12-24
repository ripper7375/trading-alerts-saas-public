import { Logger } from '@nestjs/common';

import type { PrismaService } from '../prisma/prisma.service';

/**
 * The state of the account behind a session token, read on every request after the token decodes.
 *
 * Copy of operation-service's `src/auth/user-active.util.ts` (which mirrors the monolith's
 * `lib/auth/user-active.ts`): keep the three in step, the root contract test
 * `__tests__/lib/user-ban/session-verdict-contract.test.ts` holds them to it. The NextAuth access token is a stateless JWE
 * that keeps decoding until it expires and says nothing about the account behind it, so
 * JwtAuthGuard compares it with the user's current row on every request:
 *
 *  - a locked (`isActive = false`) or soft-deleted (`deletedAt`) account is refused,
 *  - a `BANNED` or `TERMINATED` account is refused with `ACCOUNT_BANNED`, an ADMIN excepted; Redis
 *    is asked for the ban tombstone and the 120 s latch before the database (`isGateClosed`),
 *  - `token.sessionVersion` (a missing claim counts as 0, the column default) must equal the row's
 *    `sessionVersion`,
 *  - `role` and `tier` are not compared but REFRESHED from the row: the guard overwrites them on the
 *    request, so AdminGuard and the tier checks see the current values within the cache window,
 *  - an ADMIN session ends 12 hours after sign-in (`token.authTime`),
 *  - CODE-09: `twoFactorEnabled` rides in the same snapshot. It is not part of the session verdict;
 *    only AdminGuard reads it, and refuses an ADMIN whose flag is not true.
 *
 * The row is read once and cached as a snapshot for 30 s per process: one query per user per half
 * minute. Only a snapshot of an active, not deleted account is cached, so a locked account is read
 * again each time.
 *
 * A database error answers `'error'`; JwtAuthGuard turns it into a 503 (WS-12b, D-18: this service
 * moves money, so it fails closed, and a 503 signs nobody out). A missing row is refused in
 * production only; elsewhere the dev test ids have no row.
 *
 * WS-12b (CODE-02C): a second, per-device snapshot. A token may name its device row in
 * `user_sessions` as `sid`; `getDeviceSessionState` reads that row (cached 30 s per `sid`, active
 * rows only) and `judgeDeviceSession` refuses a row that is revoked, gone or somebody else's. This
 * service never writes the table: the other two record activity.
 */
const ACTIVE_CACHE_TTL_MS = 30_000;
const ACTIVE_CACHE_MAX_ENTRIES = 10_000;

/** An ADMIN session ends this long after sign-in (D-5). */
export const ADMIN_SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;

export const ACCOUNT_DEACTIVATED_CODE = 'ACCOUNT_DEACTIVATED';
export const SESSION_REVOKED_CODE = 'SESSION_REVOKED';
export const SESSION_EXPIRED_CODE = 'SESSION_EXPIRED';
/** A lookup failed, so the request is neither allowed nor the session ended (503). */
export const SESSION_CHECK_UNAVAILABLE_CODE = 'SESSION_CHECK_UNAVAILABLE';
/** The refusal of a banned and of a terminated account: one code, so neither says more. */
export const ACCOUNT_BANNED_CODE = 'ACCOUNT_BANNED';

/** Redis keys of the ban tombstone (no TTL) and the latch (120 s); the ban service writes them. */
export const BAN_KEY_PREFIX = 'ub:ban:';
export const LATCH_KEY_PREFIX = 'ub:latch:';
/** How long one process keeps a gate answer, closed or open. */
export const GATE_CACHE_TTL_MS = 2_000;
/** The longest a request waits for Redis before it goes on to the database. */
export const GATE_TIMEOUT_MS = 300;

/** Is this `User.accountStatus` one that shuts an account? Anything else is not. */
export function isBarredStatus(accountStatus: string | undefined): boolean {
  return accountStatus === 'BANNED' || accountStatus === 'TERMINATED';
}

/** Is the account refused for its status? An ADMIN never is (design §8.6). */
export function isAccountBarred(account: {
  role: string;
  accountStatus?: string;
}): boolean {
  return account.role !== 'ADMIN' && isBarredStatus(account.accountStatus);
}

export interface SessionState {
  isActive: boolean;
  deletedAt: Date | null;
  sessionVersion: number;
  role: string;
  tier: string;
  twoFactorEnabled: boolean;
  /** Always read by `getSessionState`; absent only where a caller builds a state by hand. */
  accountStatus?: string;
}

/**
 * The row's state, `'missing'` when there is no such user, `'error'` when the lookup failed,
 * `'banned'` when the Redis gate is closed (the database was not asked).
 */
export type SessionLookup = SessionState | 'missing' | 'error' | 'banned';

export type SessionVerdict =
  | { ok: true; state: SessionState | null }
  | {
      ok: false;
      code:
        | typeof ACCOUNT_BANNED_CODE
        | typeof ACCOUNT_DEACTIVATED_CODE
        | typeof SESSION_REVOKED_CODE
        | typeof SESSION_EXPIRED_CODE;
    };

const SESSION_STATE_SELECT = {
  isActive: true,
  deletedAt: true,
  sessionVersion: true,
  role: true,
  tier: true,
  twoFactorEnabled: true,
  accountStatus: true,
} as const;

const logger = new Logger('UserActiveCheck');
const snapshots = new Map<string, { state: SessionState; until: number }>();

/** What the gate needs of an ioredis client. */
export interface GateRedis {
  status?: string;
  exists(...keys: string[]): Promise<number>;
}

/** Set by `RedisService` when the service starts; without one the gate is open. */
let gateRedis: GateRedis | undefined;

export function setGateRedis(client: GateRedis | undefined): void {
  gateRedis = client;
}

/** The last gate answer per user, `GATE_CACHE_TTL_MS` long. */
const gateSnapshots = new Map<string, { closed: boolean; until: number }>();
/** One line per Redis outage, not one per request. */
let gateFailureLogged = false;

/** `work`, or a rejection after `ms`. `AbortSignal.timeout` keeps running under faked timers. */
function withinDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    AbortSignal.timeout(ms).addEventListener(
      'abort',
      () => reject(new Error(`no answer within ${ms} ms`)),
      { once: true }
    );
    work.then(resolve, reject);
  });
}

/**
 * Is this user's ban tombstone or latch set in Redis? Asked before any database read. Redis down or
 * slow is "no": the database is the source of truth and is read next.
 */
export async function isGateClosed(userId: string): Promise<boolean> {
  if (!gateRedis) return false;
  const now = Date.now();
  const cached = gateSnapshots.get(userId);
  if (cached && cached.until > now) return cached.closed;

  let closed = false;
  try {
    // A client that lost its server holds commands until it is back: do not wait in an outage.
    const { status } = gateRedis;
    if (status === 'close' || status === 'reconnecting' || status === 'end') {
      throw new Error('not connected');
    }
    const found = await withinDeadline(
      gateRedis.exists(
        `${BAN_KEY_PREFIX}${userId}`,
        `${LATCH_KEY_PREFIX}${userId}`
      ),
      GATE_TIMEOUT_MS
    );
    closed = typeof found === 'number' && found > 0;
    gateFailureLogged = false;
  } catch (error) {
    if (!gateFailureLogged) {
      gateFailureLogged = true;
      logger.error('ban gate unavailable, using the database', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  if (gateSnapshots.size >= ACTIVE_CACHE_MAX_ENTRIES) {
    for (const [key, entry] of gateSnapshots) {
      if (entry.until <= now) gateSnapshots.delete(key);
    }
    if (gateSnapshots.size >= ACTIVE_CACHE_MAX_ENTRIES) {
      const oldest = gateSnapshots.keys().next();
      if (!oldest.done) gateSnapshots.delete(oldest.value);
    }
  }
  gateSnapshots.set(userId, { closed, until: now + GATE_CACHE_TTL_MS });
  return closed;
}

export async function getSessionState(
  prisma: Pick<PrismaService, 'user'>,
  userId: string
): Promise<SessionLookup> {
  if (await isGateClosed(userId)) return 'banned';

  const now = Date.now();
  const cached = snapshots.get(userId);
  if (cached && cached.until > now) return cached.state;

  let state: SessionState;
  try {
    const row = await prisma.user.findUnique({
      where: { id: userId },
      select: SESSION_STATE_SELECT,
    });
    if (!row) return 'missing';
    state = {
      isActive: row.isActive,
      deletedAt: row.deletedAt,
      sessionVersion: row.sessionVersion,
      role: row.role,
      tier: row.tier,
      twoFactorEnabled: row.twoFactorEnabled,
      accountStatus: row.accountStatus,
    };
  } catch (error) {
    logger.error('session state lookup failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return 'error';
  }

  if (
    !state.isActive ||
    state.deletedAt ||
    isBarredStatus(state.accountStatus)
  ) {
    snapshots.delete(userId);
    return state;
  }

  if (snapshots.size >= ACTIVE_CACHE_MAX_ENTRIES) {
    for (const [key, entry] of snapshots) {
      if (entry.until <= now) snapshots.delete(key);
    }
    // Still full of live entries: drop the oldest insertion rather than grow without bound.
    if (snapshots.size >= ACTIVE_CACHE_MAX_ENTRIES) {
      const oldest = snapshots.keys().next();
      if (!oldest.done) snapshots.delete(oldest.value);
    }
  }
  snapshots.set(userId, { state, until: now + ACTIVE_CACHE_TTL_MS });
  return state;
}

/**
 * Is this token still the session of its account? Pure: the caller reads the row with
 * `getSessionState` and acts on the verdict (refuse with the code, or take role and tier from
 * `state`).
 */
export function judgeSession(
  claims: { sessionVersion?: unknown; authTime?: unknown },
  lookup: SessionLookup,
  options: { nowMs?: number; production?: boolean } = {}
): SessionVerdict {
  if (lookup === 'banned') return { ok: false, code: ACCOUNT_BANNED_CODE };
  if (lookup === 'error') return { ok: true, state: null };

  if (lookup === 'missing') {
    const production =
      options.production ?? process.env['NODE_ENV'] === 'production';
    return production
      ? { ok: false, code: ACCOUNT_DEACTIVATED_CODE }
      : { ok: true, state: null };
  }

  // Before the deactivation and version checks: a terminated account is also inactive.
  if (isAccountBarred(lookup)) {
    return { ok: false, code: ACCOUNT_BANNED_CODE };
  }

  if (!lookup.isActive || lookup.deletedAt) {
    return { ok: false, code: ACCOUNT_DEACTIVATED_CODE };
  }

  const claimedVersion =
    typeof claims.sessionVersion === 'number' ? claims.sessionVersion : 0;
  if (claimedVersion !== lookup.sessionVersion) {
    return { ok: false, code: SESSION_REVOKED_CODE };
  }

  if (lookup.role === 'ADMIN') {
    const nowSeconds = Math.floor((options.nowMs ?? Date.now()) / 1000);
    const { authTime } = claims;
    if (
      typeof authTime !== 'number' ||
      !Number.isFinite(authTime) ||
      nowSeconds - authTime > ADMIN_SESSION_MAX_AGE_SECONDS
    ) {
      return { ok: false, code: SESSION_EXPIRED_CODE };
    }
  }

  return { ok: true, state: lookup };
}

export interface DeviceSessionState {
  isActive: boolean;
}

/** The device row's state, `'missing'` when there is no such row (for this user), `'error'` when the lookup failed. */
export type DeviceSessionLookup = DeviceSessionState | 'missing' | 'error';

export type DeviceSessionVerdict =
  | { ok: true }
  | { ok: false; code: typeof SESSION_REVOKED_CODE };

/** The active device rows seen in the last 30 s, by `sid`; a revoked row is never held. */
const deviceSnapshots = new Map<string, { userId: string; until: number }>();

export async function getDeviceSessionState(
  prisma: Pick<PrismaService, 'userSession'>,
  userId: string,
  sid: string
): Promise<DeviceSessionLookup> {
  const now = Date.now();
  const cached = deviceSnapshots.get(sid);
  if (cached && cached.until > now && cached.userId === userId) {
    return { isActive: true };
  }

  let row: { userId: string; isActive: boolean } | null;
  try {
    row = await prisma.userSession.findUnique({
      where: { id: sid },
      select: { userId: true, isActive: true },
    });
  } catch (error) {
    logger.error('device session lookup failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return 'error';
  }

  // A row of somebody else is no row of this user's: the token names a device it cannot own.
  if (!row || row.userId !== userId) {
    deviceSnapshots.delete(sid);
    return 'missing';
  }
  if (!row.isActive) {
    deviceSnapshots.delete(sid);
    return { isActive: false };
  }

  if (deviceSnapshots.size >= ACTIVE_CACHE_MAX_ENTRIES) {
    for (const [key, entry] of deviceSnapshots) {
      if (entry.until <= now) deviceSnapshots.delete(key);
    }
    if (deviceSnapshots.size >= ACTIVE_CACHE_MAX_ENTRIES) {
      const oldest = deviceSnapshots.keys().next();
      if (!oldest.done) deviceSnapshots.delete(oldest.value);
    }
  }
  deviceSnapshots.set(sid, { userId, until: now + ACTIVE_CACHE_TTL_MS });
  return { isActive: true };
}

/**
 * Is the device this token was minted for still signed in? Pure, like `judgeSession`. A token with
 * no `sid` has no device to check. The guard answers an `'error'` lookup itself (503).
 */
export function judgeDeviceSession(
  claims: { sid?: unknown },
  lookup: DeviceSessionLookup
): DeviceSessionVerdict {
  if (typeof claims.sid !== 'string' || claims.sid === '') return { ok: true };
  if (lookup === 'error') return { ok: true };
  if (lookup === 'missing' || !lookup.isActive) {
    return { ok: false, code: SESSION_REVOKED_CODE };
  }
  return { ok: true };
}

/** Forget one user's snapshot: the next read goes to the database. */
export function forgetSessionState(userId: string): void {
  snapshots.delete(userId);
  gateSnapshots.delete(userId);
}

/** Test seam: forget every cached answer. */
export function clearUserActiveCache(): void {
  snapshots.clear();
  deviceSnapshots.clear();
  gateSnapshots.clear();
  gateFailureLogged = false;
}
