import { headers } from 'next/headers';

import { ACCOUNT_DEACTIVATED_CODE } from '@/lib/account/deletion';
import { ACCOUNT_BANNED_CODE } from '@/lib/auth/account-suspended';
import { prisma } from '@/lib/db/prisma';
import { getRedisClient } from '@/lib/redis/client';
import { trustedCountry } from '@/lib/trial/trusted-country';

/**
 * The state of the account behind a session token, read on every session after sign-in.
 *
 * The NextAuth session is a stateless JWT (7 days): it decodes the same whether the account behind
 * it has changed or not. The `jwt` callback of `authOptions` therefore compares the token with the
 * user's current row on every session read, and throws when the session must end, which NextAuth
 * turns into "no session" and a cleared cookie. operation-service and money-service do the same for
 * their bearer tokens (`operation-service/src/auth/user-active.util.ts`,
 * `money-service/src/auth/user-active.util.ts`: keep the three in step, the contract test
 * `__tests__/lib/user-ban/session-verdict-contract.test.ts` holds them to it).
 *
 *  - User ban (UB-2a): a `BANNED` or `TERMINATED` account is refused with `ACCOUNT_BANNED`, an ADMIN
 *    excepted. Before the snapshot and the database, Redis is asked for the ban tombstone and the
 *    120 s latch (`isGateClosed`), so a replayed banned cookie costs no query.
 *  - F21: an account that confirmed a deletion is locked (`isActive = false`), later soft-deleted
 *    (`deletedAt`): its sessions end.
 *  - CODE-02A: `token.sessionVersion` (a missing claim counts as 0, the column default) must equal
 *    the row's `sessionVersion`; a security change raises the row's, which ends every older session.
 *  - `role` and `tier` are not compared but REFRESHED from the row into the token, so a demotion or a
 *    PRO expiry takes effect within the cache window without ending the session.
 *  - An ADMIN session ends 12 hours after sign-in (`token.authTime`, set by the `jwt` callback).
 *  - CODE-09: `twoFactorEnabled` rides in the same snapshot. It is not part of the session verdict (an
 *    admin without two-factor authentication must still be able to sign in and switch it on); only
 *    `requireAdmin()` and `requireAdminPage()` read it, and refuse an ADMIN whose flag is not true.
 *    money-service's `AdminGuard` does the same from its own copy of this module.
 *
 * The row is read once and cached as a snapshot for 30 s per server instance: one query per user per
 * half minute (the Prisma pool is small), and a change is felt within 30 s. Only a snapshot of an
 * active, not deleted account is cached, so a locked account is read again each time and a cancelled
 * deletion lets the user back in at once. `forgetSessionState` drops one user (the writers that raise
 * the version call it).
 *
 * Fails open on a database error: signing in needs the database anyway, and a blip must not sign
 * every user out. A missing row ends the session in production only; elsewhere it stays open for the
 * dev test accounts whose id is made up when the upsert fails.
 *
 * CODE-02C: a second, per-device snapshot. Every sign-in writes a `UserSession` row and puts its id
 * on the token as `sid`; `getDeviceSessionState` reads that row (cached 30 s per `sid`, active rows
 * only) and `judgeDeviceSession` ends the session when the row is revoked, gone or somebody else's.
 * "Gone" counts as revoked on purpose: a purge of revoked rows must not bring their tokens back. A
 * token without `sid` (minted before the deploy) is judged by the account's `sessionVersion`
 * alone; a database error lets the token through, as above.
 * `revokeSession` calls `forgetDeviceSession`, so the instance that revoked a device refuses it at once.
 *
 * WS-12b: `{ touch: true }` also records the use of the device (D-21): `lastActiveAt`, at most once
 * every 5 minutes. Only the `jwt` callback asks for it. For an ADMIN a lookup that fails (this one
 * or the account's) is not "ok": the callback marks the session `adminUnverified` (D-18). The pure
 * judges below still answer "ok" for `'error'`.
 *
 * WS-22: at most `MAX_ACTIVE_DEVICES` devices of one account stay signed in (`enforceDeviceCap`).
 * A sign-in whose row cannot be written, or whose limit cannot be applied, is refused (D-18b).
 * operation-service has its own copy of the limit over the same table: keep the two in step.
 */
const ACTIVE_CACHE_TTL_MS = 30_000;
const ACTIVE_CACHE_MAX_ENTRIES = 10_000;

/** A device's `lastActiveAt` is written again once it is older than this (WS-12b). */
export const DEVICE_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

/** The most devices one account stays signed in on, whatever the role (WS-22, D-19). */
export const MAX_ACTIVE_DEVICES = 2;

/** An ADMIN session ends this long after sign-in (D-5). */
export const ADMIN_SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;

export const SESSION_REVOKED_CODE = 'SESSION_REVOKED';
export const SESSION_EXPIRED_CODE = 'SESSION_EXPIRED';
/** The refusal of a banned and of a terminated account: one code, so neither says more. */
export { ACCOUNT_BANNED_CODE };

/** Redis keys of the ban tombstone (no TTL) and the latch (120 s); the ban service writes them. */
export const BAN_KEY_PREFIX = 'ub:ban:';
export const LATCH_KEY_PREFIX = 'ub:latch:';
/** How long one instance keeps a gate answer, closed or open. */
export const GATE_CACHE_TTL_MS = 2_000;
/** The longest a session read waits for Redis before it goes on to the database. */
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

const snapshots = new Map<string, { state: SessionState; until: number }>();

/** Add to a snapshot map, dropping expired entries (then the oldest) once it is full. */
function remember<T extends { until: number }>(
  map: Map<string, T>,
  key: string,
  entry: T,
  now: number
): void {
  if (map.size >= ACTIVE_CACHE_MAX_ENTRIES) {
    for (const [existing, held] of map) {
      if (held.until <= now) map.delete(existing);
    }
    // Still full of live entries: drop the oldest insertion rather than grow without bound.
    if (map.size >= ACTIVE_CACHE_MAX_ENTRIES) {
      const oldest = map.keys().next();
      if (!oldest.done) map.delete(oldest.value);
    }
  }
  map.set(key, entry);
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
  const now = Date.now();
  const cached = gateSnapshots.get(userId);
  if (cached && cached.until > now) return cached.closed;

  let closed = false;
  try {
    const client = getRedisClient();
    // A client that lost its server holds commands until it is back: do not wait in an outage.
    const { status } = client;
    if (status === 'close' || status === 'reconnecting' || status === 'end') {
      throw new Error('not connected');
    }
    const found = await withinDeadline(
      client.exists(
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
      console.error(
        '[Auth] ban gate unavailable, using the database:',
        error instanceof Error ? error.message : 'Unknown error'
      );
    }
  }

  remember(
    gateSnapshots,
    userId,
    { closed, until: now + GATE_CACHE_TTL_MS },
    now
  );
  return closed;
}

export async function getSessionState(userId: string): Promise<SessionLookup> {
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
    console.error(
      '[Auth] session state lookup failed, letting the session through:',
      error instanceof Error ? error.message : 'Unknown error'
    );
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

  remember(snapshots, userId, { state, until: now + ACTIVE_CACHE_TTL_MS }, now);
  return state;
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
  /** The row's `lastActiveAt` as last read or written by this instance. */
  lastActiveAt: number;
}

/** The active device rows seen in the last 30 s, by `sid`; a revoked row is never held. */
const deviceSnapshots = new Map<string, DeviceSnapshot>();

/**
 * Record that the device was used, if the last record is older than the interval. The condition is
 * repeated in the `where`, so two instances write once and a revoked row is never touched. A failed
 * write is logged and changes no answer.
 */
async function touchDevice(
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
    // So the other reads of this cache window write nothing.
    snapshot.lastActiveAt = now;
  } catch (error) {
    console.error(
      '[Auth] could not record the use of a device:',
      error instanceof Error ? error.message : 'Unknown error'
    );
  }
}

export async function getDeviceSessionState(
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
      console.error(
        '[Auth] device session lookup failed:',
        error instanceof Error ? error.message : 'Unknown error'
      );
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
    remember(deviceSnapshots, sid, snapshot, now);
  }

  if (options.touch) await touchDevice(sid, snapshot, now);
  return { isActive: true };
}

/**
 * Is the device this token was minted for still signed in? (CODE-02C.) Pure, like `judgeSession`:
 * the caller reads the row with `getDeviceSessionState` and throws the code. A token with no `sid`
 * has no device to check.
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

/**
 * Is this token still the session of its account? Pure: the caller reads the row with
 * `getSessionState` and acts on the verdict (throw the code, and refresh role and tier from `state`).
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
      options.production ??
      Reflect.get(process.env, 'NODE_ENV') === 'production';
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

/**
 * Is this user still allowed in at all? (F21.) The answer of `getSessionState` reduced to a yes or
 * no for a caller that has no token to compare: false only for a locked, deleted or banned account.
 */
export async function isUserActive(userId: string): Promise<boolean> {
  const lookup = await getSessionState(userId);
  if (lookup === 'banned') return false;
  if (lookup === 'missing' || lookup === 'error') return true;
  return lookup.isActive && !lookup.deletedAt && !isAccountBarred(lookup);
}

/** Forget one user's snapshot and gate answer: the next read asks Redis, then the database. */
export function forgetSessionState(userId: string): void {
  snapshots.delete(userId);
  gateSnapshots.delete(userId);
}

/** Forget one device's snapshot: the next read of its `sid` goes to the database. */
export function forgetDeviceSession(sid: string): void {
  deviceSnapshots.delete(sid);
}

/** How long a device row is kept after it was written or last tracked (30 days). */
export const DEVICE_SESSION_ROW_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** User agent, address and country of the request being served, or `null` outside a request. */
async function readRequestMeta(): Promise<{
  userAgent: string;
  ipAddress: string;
  country: string | null;
} | null> {
  try {
    const requestHeaders = await headers();
    return {
      userAgent: requestHeaders.get('user-agent') || '',
      ipAddress:
        requestHeaders.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        requestHeaders.get('x-real-ip') ||
        'Unknown',
      country: trustedCountry(requestHeaders),
    };
  } catch {
    return null;
  }
}

/**
 * Start the device session of a sign-in (CODE-02C): one `UserSession` row, whose id the `jwt`
 * callback puts on the token as `sid`. Revoking the row ends the token (see above).
 *
 * The row holds no session token: the cookie rotates and is a credential, the `sid` is not. The
 * device details come from the request being served (the raw user agent and address, which the
 * sessions list names the device from, and the country the platform reports); outside a request,
 * or when it cannot be read, the row is written without them and `trackSession` fills them in
 * when the device lists its sessions.
 *
 * Lives here, not in `session-tracker.ts`, because `auth-options.ts` already imports this module:
 * the tracker carries English display strings that the translation-coverage scan of the compulsory
 * pages would otherwise reach through `auth-options.ts`.
 *
 * @param userId - The user who signed in
 * @returns The new row's id (the `sid`)
 */
export async function startSession(userId: string): Promise<string> {
  const meta = await readRequestMeta();

  const session = await prisma.userSession.create({
    data: {
      userId,
      userAgent: meta?.userAgent ?? null,
      ipAddress: meta?.ipAddress ?? null,
      country: meta?.country ?? null,
      expiresAt: new Date(Date.now() + DEVICE_SESSION_ROW_TTL_MS),
    },
    select: { id: true },
  });

  return session.id;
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
 *
 * @param userId - The user who signed in
 * @param currentSid - The `sid` of this sign-in's row, never evicted by its own run
 * @returns The rows this run signed out
 */
export async function enforceDeviceCap(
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

/**
 * End the device of a session that signed out by itself (CODE-02C). The row is revoked like
 * `revokeSession` does for "log out this device", so the sessions list does not keep a device that
 * is gone, and a copy of its cookie stops working too. Only the user's own row is touched.
 *
 * @param sessionId - The `sid` of the token that signed out
 * @param userId - The user the token belongs to
 */
export async function endSession(
  sessionId: string,
  userId: string
): Promise<void> {
  await prisma.userSession.updateMany({
    where: { id: sessionId, userId },
    data: { isActive: false },
  });
  forgetDeviceSession(sessionId);
}

/** Test seam: forget every cached answer. */
export function clearUserActiveCache(): void {
  snapshots.clear();
  deviceSnapshots.clear();
  gateSnapshots.clear();
  gateFailureLogged = false;
}
