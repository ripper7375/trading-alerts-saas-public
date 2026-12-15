import { Logger } from '@nestjs/common';

import { ACCOUNT_DEACTIVATED_CODE } from '../account-deletion/account-deletion.constants';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * The state of the account behind a session token, read on every request after the token decodes.
 *
 * The NextAuth access token is a stateless JWE: it keeps decoding until it expires, and says nothing
 * about the account behind it. JwtAuthGuard and the realtime handshake compare it with the user's
 * current row, so a change to the account is felt on the next request instead of when the token
 * expires. Same rules as the monolith's `lib/auth/user-active.ts` for the NextAuth `jwt` callback
 * (and as money-service's copy: keep the three in step):
 *
 *  - F21: a locked (`isActive = false`) or soft-deleted (`deletedAt`) account is refused.
 *  - CODE-02A: `token.sessionVersion` (a missing claim counts as 0, the column default) must equal
 *    the row's `sessionVersion`.
 *  - `role` and `tier` are not compared but REFRESHED from the row: the guard overwrites them on the
 *    request, so a demotion or a PRO expiry takes effect within the cache window.
 *  - An ADMIN session ends 12 hours after sign-in (`token.authTime`).
 *
 * The row is read once and cached as a snapshot for 30 s per process: one query per user per half
 * minute. Only a snapshot of an active, not deleted account is cached, so a locked account is read
 * again each time (rare, and a cancelled deletion lets the user back in at once).
 *
 * Fails open on a database error: the guard used to be database-free, and a blip must not sign every
 * user out. A missing row is refused in production only (F58 documents a flaky id lookup for an
 * existing row; elsewhere the dev test ids have no row).
 *
 * CODE-02C (WS-12b): a second, per-device snapshot. A token may name its device row in
 * `user_sessions` as `sid`; `getDeviceSessionState` reads that row (cached 30 s per `sid`, active
 * rows only) and `judgeDeviceSession` refuses a row that is revoked, gone or somebody else's. A
 * lookup error is never cached. For an ADMIN, a lookup that fails (this one or the account's) is a
 * refusal (503, D-18); a USER is let through. That rule is the callers': the pure judges say "ok".
 * `{ touch: true }` also records the use of the device (D-21): `lastActiveAt`, at most once every
 * 5 minutes. Only JwtAuthGuard asks for it.
 *
 * WS-22: at most `MAX_ACTIVE_DEVICES` devices of one account stay signed in (`enforceDeviceCap`).
 * The monolith has its own copy of the limit over the same table: keep the two in step.
 */
const ACTIVE_CACHE_TTL_MS = 30_000;
const ACTIVE_CACHE_MAX_ENTRIES = 10_000;

/** The most devices one account stays signed in on, whatever the role (WS-22, D-19). */
export const MAX_ACTIVE_DEVICES = 2;

/** An ADMIN session ends this long after sign-in (D-5). */
export const ADMIN_SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;

export const SESSION_REVOKED_CODE = 'SESSION_REVOKED';
export const SESSION_EXPIRED_CODE = 'SESSION_EXPIRED';
/** A lookup failed, so the request is neither allowed nor the session ended (503, never 401). */
export const SESSION_CHECK_UNAVAILABLE_CODE = 'SESSION_CHECK_UNAVAILABLE';

/** How long a device row is kept after it was written or last used (30 days). */
export const DEVICE_SESSION_ROW_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** A device's `lastActiveAt` is written again once it is older than this. */
export const DEVICE_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export interface SessionState {
  isActive: boolean;
  deletedAt: Date | null;
  sessionVersion: number;
  role: string;
  tier: string;
}

/** The row's state, `'missing'` when there is no such user, `'error'` when the lookup failed. */
export type SessionLookup = SessionState | 'missing' | 'error';

export type SessionVerdict =
  | { ok: true; state: SessionState | null }
  | {
      ok: false;
      code:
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
} as const;

const logger = new Logger('UserActiveCheck');
const snapshots = new Map<string, { state: SessionState; until: number }>();

export async function getSessionState(
  prisma: Pick<PrismaService, 'user'>,
  userId: string
): Promise<SessionLookup> {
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
    };
  } catch (error) {
    logger.error('session state lookup failed, letting the request through', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return 'error';
  }

  if (!state.isActive || state.deletedAt) {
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
  if (lookup === 'error') return { ok: true, state: null };

  if (lookup === 'missing') {
    const production =
      options.production ?? process.env['NODE_ENV'] === 'production';
    return production
      ? { ok: false, code: ACCOUNT_DEACTIVATED_CODE }
      : { ok: true, state: null };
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

/**
 * Is this user still allowed in at all? (F21.) The answer of `getSessionState` reduced to a yes or
 * no for a caller that has no token to compare: false only for a locked or deleted account.
 */
export async function isUserActive(
  prisma: Pick<PrismaService, 'user'>,
  userId: string
): Promise<boolean> {
  const lookup = await getSessionState(prisma, userId);
  if (lookup === 'missing' || lookup === 'error') return true;
  return lookup.isActive && !lookup.deletedAt;
}

export interface DeviceSessionState {
  isActive: boolean;
}

/** The device row's state, `'missing'` when there is no such row (for this user), `'error'` when the lookup failed. */
export type DeviceSessionLookup = DeviceSessionState | 'missing' | 'error';

export type DeviceSessionVerdict =
  | { ok: true }
  | { ok: false; code: typeof SESSION_REVOKED_CODE };

interface DeviceSnapshot {
  userId: string;
  until: number;
  /** The row's `lastActiveAt` as last read or written by this process. */
  lastActiveAt: number;
}

/** The active device rows seen in the last 30 s, by `sid`; a revoked row is never held. */
const deviceSnapshots = new Map<string, DeviceSnapshot>();

/**
 * Record that the device was used, if the last record is older than the interval. The condition is
 * repeated in the `where`, so two processes write once and a revoked row is never touched. A failed
 * write is logged and changes no answer.
 */
async function touchDevice(
  prisma: Pick<PrismaService, 'userSession'>,
  sid: string,
  snapshot: DeviceSnapshot,
  now: number
): Promise<void> {
  if (now - snapshot.lastActiveAt <= DEVICE_TOUCH_INTERVAL_MS) return;
  try {
    await prisma.userSession.updateMany({
      where: {
        id: sid,
        userId: snapshot.userId,
        isActive: true,
        lastActiveAt: { lt: new Date(now - DEVICE_TOUCH_INTERVAL_MS) },
      },
      data: {
        lastActiveAt: new Date(now),
        expiresAt: new Date(now + DEVICE_SESSION_ROW_TTL_MS),
      },
    });
    // So the other requests of this cache window write nothing.
    snapshot.lastActiveAt = now;
  } catch (error) {
    logger.error('could not record the use of a device', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
}

export async function getDeviceSessionState(
  prisma: Pick<PrismaService, 'userSession'>,
  userId: string,
  sid: string,
  options: { touch?: boolean } = {}
): Promise<DeviceSessionLookup> {
  const now = Date.now();
  let snapshot = deviceSnapshots.get(sid);

  if (!snapshot || snapshot.until <= now || snapshot.userId !== userId) {
    let row: { userId: string; isActive: boolean; lastActiveAt: Date } | null;
    try {
      row = await prisma.userSession.findUnique({
        where: { id: sid },
        select: { userId: true, isActive: true, lastActiveAt: true },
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

    snapshot = {
      userId,
      until: now + ACTIVE_CACHE_TTL_MS,
      lastActiveAt: row.lastActiveAt.getTime(),
    };
    if (deviceSnapshots.size >= ACTIVE_CACHE_MAX_ENTRIES) {
      for (const [key, entry] of deviceSnapshots) {
        if (entry.until <= now) deviceSnapshots.delete(key);
      }
      if (deviceSnapshots.size >= ACTIVE_CACHE_MAX_ENTRIES) {
        const oldest = deviceSnapshots.keys().next();
        if (!oldest.done) deviceSnapshots.delete(oldest.value);
      }
    }
    deviceSnapshots.set(sid, snapshot);
  }

  if (options.touch) await touchDevice(prisma, sid, snapshot, now);
  return { isActive: true };
}

/**
 * Is the device this token was minted for still signed in? Pure, like `judgeSession`: the caller
 * reads the row with `getDeviceSessionState`. A token with no `sid` has no device to check.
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

/** Forget one device's snapshot: the next read of its `sid` goes to the database. */
export function forgetDeviceSession(sid: string): void {
  deviceSnapshots.delete(sid);
}

/** A device the two-device limit signed out. */
export interface EvictedDevice {
  id: string;
  userAgent: string | null;
}

/**
 * Keep at most `MAX_ACTIVE_DEVICES` devices signed in (WS-22, D-19, D-20): the device of this
 * sign-in and the most recently used others. The rest are revoked and their refresh tokens
 * deleted. Revoked and expired rows do not count. A run whose own row is no longer active changes
 * nothing: a later sign-in already evicted it. Throws when the limit cannot be applied, and the
 * caller refuses the sign-in (D-18b).
 */
export async function enforceDeviceCap(
  prisma: Pick<PrismaService, '$transaction'>,
  userId: string,
  currentSid: string
): Promise<EvictedDevice[]> {
  const evicted = await prisma.$transaction(async (tx) => {
    // The lock on the account row makes the sign-ins of one account run this one after another.
    // It lives as long as the transaction, so it is safe with transaction pooling.
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR UPDATE`;

    const current = await tx.userSession.findFirst({
      where: { id: currentSid, userId, isActive: true },
      select: { id: true },
    });
    if (!current) return [];

    const surplus = await tx.userSession.findMany({
      where: {
        userId,
        isActive: true,
        expiresAt: { gt: new Date() },
        id: { not: currentSid },
      },
      orderBy: [
        { lastActiveAt: 'desc' },
        { createdAt: 'desc' },
        { id: 'desc' },
      ],
      skip: MAX_ACTIVE_DEVICES - 1,
      select: { id: true, userAgent: true },
    });
    if (surplus.length === 0) return [];

    const ids = surplus.map((row) => row.id);
    await tx.userSession.updateMany({
      where: { id: { in: ids } },
      data: { isActive: false },
    });
    // The tokens are read AFTER the rows are ended: a rotation may have bound a newer one since
    // the rows were listed, and from here on none can (the rows are locked until the commit, and
    // only an active row is bound).
    const ended = await tx.userSession.findMany({
      where: { id: { in: ids } },
      select: { sessionToken: true },
    });
    const hashes = ended.flatMap((row) => row.sessionToken ?? []);
    if (hashes.length > 0) {
      await tx.refreshToken.deleteMany({
        where: { hashedToken: { in: hashes } },
      });
    }
    return surplus;
  });

  // After the commit: a read before it would still see the row active and cache that.
  return evicted.map(({ id, userAgent }) => {
    forgetDeviceSession(id);
    return { id, userAgent };
  });
}

/** Forget one user's snapshot: the next read goes to the database. */
export function forgetSessionState(userId: string): void {
  snapshots.delete(userId);
}

/** Test seam: forget every cached answer. */
export function clearUserActiveCache(): void {
  snapshots.clear();
  deviceSnapshots.clear();
}
