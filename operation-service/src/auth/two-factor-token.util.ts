import { randomUUID } from 'crypto';

import type Redis from 'ioredis';
import jwt from 'jsonwebtoken';

/**
 * The two-stage tokens of a 2FA sign-in (CODE-01A).
 *
 * 1. CHALLENGE (`2fa_challenge`, 5 minutes): the password was right and a code is due. It proves
 *    nothing else; no session can be made from it.
 * 2. COMPLETION (`2fa_verified`, 60 seconds, one use): the code was right. Only the verify step
 *    mints it, only the completion step (`AuthService.login()` here, `authorize()` in the
 *    monolith) accepts it, and each completion works once.
 *
 * The monolith has the same contract in `lib/auth/two-factor-token.ts`: a challenge minted by one
 * stack is checked by the other, against ONE Redis, so the purposes, the issuer, the lifetimes and
 * the key formats below must not drift. Both stacks have a test that asserts the same literals.
 *
 * Redis down: the code and completion steps fail CLOSED (`TwoFactorUnavailableError`, decision
 * D-1); the callers answer 503.
 */

export const TWO_FACTOR_CHALLENGE = '2fa_challenge';
export const TWO_FACTOR_VERIFIED = '2fa_verified';
export const TWO_FACTOR_ISSUER = 'davintrade-2fa';

export const CHALLENGE_TTL_SECONDS = 300;
export const COMPLETION_TTL_SECONDS = 60;
/** How long the attempt counter of one challenge lives: as long as the challenge. */
export const ATTEMPTS_KEY_TTL_SECONDS = 300;
/** How long a spent challenge stays marked: past its own lifetime. */
export const CHALLENGE_USED_TTL_SECONDS = 300;
/** How long a spent completion stays marked: past its own lifetime and any clock skew. */
export const COMPLETION_USED_TTL_SECONDS = 120;
/** A TOTP code is valid for about 90 seconds across the window either side. */
export const TOTP_REPLAY_TTL_SECONDS = 90;
/** Wrong or right, the 6th code presented against one challenge burns it. */
export const MAX_CODE_ATTEMPTS = 5;
/**
 * The wrong codes (TOTP or backup) ONE user gets across all challenges and both stacks before
 * every further code is refused until the window ends. Only a right code gives the budget back:
 * a right password does not, or whoever knows the password could try codes without end.
 */
export const USER_TWO_FACTOR_FAILURE_LIMIT = 10;
export const USER_TWO_FACTOR_FAILURE_WINDOW_SECONDS = 15 * 60;
/**
 * The attempts ONE user gets to switch 2FA off (current password + TOTP code) before every
 * further one is refused until the window ends (WS-8b Deviation 8(d)). Its own counter: a typo
 * on the settings page never locks the sign-in, and a used-up sign-in budget never locks the
 * settings. Only a right password AND code give it back.
 */
export const DISABLE_TWO_FACTOR_ATTEMPT_LIMIT = 5;
export const DISABLE_TWO_FACTOR_ATTEMPT_WINDOW_SECONDS = 15 * 60;
/**
 * The password attempts ONE user gets to replace the backup codes before every further one is
 * refused until the window ends. Its own counter, as for the switch-off above. Only a right
 * password gives it back.
 */
export const BACKUP_CODES_ATTEMPT_LIMIT = 5;
export const BACKUP_CODES_ATTEMPT_WINDOW_SECONDS = 15 * 60;
/**
 * The current-password attempts ONE user gets to change the password before every further one is
 * refused until the window ends. Its own counter, apart from the 2FA ones. Only a right current
 * password gives it back.
 */
export const PASSWORD_CHANGE_ATTEMPT_LIMIT = 5;
export const PASSWORD_CHANGE_ATTEMPT_WINDOW_SECONDS = 15 * 60;

/**
 * The authenticator codes ONE suspended user gets with an appeal before every further one is
 * refused until the window ends (order UB-4). Its own counter: the account cannot sign in, so it
 * shares nothing with the sign-in budget. Only a right code gives it back.
 */
export const APPEAL_CODE_ATTEMPT_LIMIT = 5;
export const APPEAL_CODE_ATTEMPT_WINDOW_SECONDS = 15 * 60;

export const twoFactorKeys = {
  attempts: (challengeJti: string): string => `2fa:attempts:${challengeJti}`,
  used: (jti: string): string => `2fa:used:${jti}`,
  totp: (userId: string, code: string): string => `2fa:totp:${userId}:${code}`,
  userFailures: (userId: string): string => `2fa:fail:${userId}`,
  disableAttempts: (userId: string): string => `2fa:disable:fail:${userId}`,
  backupCodesAttempts: (userId: string): string =>
    `2fa:backup-codes:fail:${userId}`,
  passwordChangeAttempts: (userId: string): string =>
    `password-change:fail:${userId}`,
  appealCodeAttempts: (userId: string): string => `ub:rl:appeal-code:${userId}`,
} as const;

export type TwoFactorPurpose =
  | typeof TWO_FACTOR_CHALLENGE
  | typeof TWO_FACTOR_VERIFIED;

export interface TwoFactorTokenClaims {
  userId: string;
  /** Set on a challenge. */
  email?: string;
  jti: string;
  /** Set on a completion: the jti of the challenge it completes. */
  chal?: string;
}

/** The Redis commands the 2FA markers need; `RedisService.getClient()` satisfies it. */
export type TwoFactorRedis = Pick<
  Redis,
  'set' | 'exists' | 'incr' | 'expire' | 'ttl' | 'del'
>;

/** Redis could not answer; the 2FA state is unknown, so the step must not go ahead. */
export class TwoFactorUnavailableError extends Error {
  readonly reason: unknown;

  constructor(reason?: unknown) {
    super('Two-factor state is unavailable');
    this.name = 'TwoFactorUnavailableError';
    this.reason = reason;
  }
}

function getSecret(): string {
  const secret = process.env['NEXTAUTH_SECRET'];
  if (!secret) {
    throw new Error('NEXTAUTH_SECRET not configured');
  }
  return secret;
}

export function signChallenge(input: {
  userId: string;
  email: string;
}): string {
  return jwt.sign(
    { purpose: TWO_FACTOR_CHALLENGE, email: input.email, jti: randomUUID() },
    getSecret(),
    {
      algorithm: 'HS256',
      expiresIn: CHALLENGE_TTL_SECONDS,
      issuer: TWO_FACTOR_ISSUER,
      subject: input.userId,
    }
  );
}

export function signCompletion(input: {
  userId: string;
  challengeJti: string;
}): string {
  return jwt.sign(
    {
      purpose: TWO_FACTOR_VERIFIED,
      chal: input.challengeJti,
      jti: randomUUID(),
    },
    getSecret(),
    {
      algorithm: 'HS256',
      expiresIn: COMPLETION_TTL_SECONDS,
      issuer: TWO_FACTOR_ISSUER,
      subject: input.userId,
    }
  );
}

/**
 * The claims of a token of the expected purpose. Throws for anything else: another purpose
 * (including the `2fa_verification` of an earlier version), another secret, issuer or algorithm, an expired
 * token, no `jti`, no `sub`.
 */
export function verifyTwoFactorToken(
  token: string,
  expectedPurpose: TwoFactorPurpose
): TwoFactorTokenClaims {
  const decoded = jwt.verify(token, getSecret(), {
    algorithms: ['HS256'],
    issuer: TWO_FACTOR_ISSUER,
  });
  if (typeof decoded === 'string') {
    throw new Error('Invalid two-factor token');
  }

  const { purpose, jti, sub, email, chal } = decoded as {
    purpose?: unknown;
    jti?: unknown;
    sub?: unknown;
    email?: unknown;
    chal?: unknown;
  };
  if (
    purpose !== expectedPurpose ||
    typeof jti !== 'string' ||
    jti === '' ||
    typeof sub !== 'string' ||
    sub === ''
  ) {
    throw new Error('Invalid two-factor token');
  }

  return {
    userId: sub,
    jti,
    ...(typeof email === 'string' ? { email } : {}),
    ...(typeof chal === 'string' ? { chal } : {}),
  };
}

async function withRedis<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw new TwoFactorUnavailableError(error);
  }
}

/** True for the first caller of a key, false for every later one (`SET ... NX`). */
export function consumeOnce(
  redis: TwoFactorRedis,
  key: string,
  ttlSeconds: number = CHALLENGE_USED_TTL_SECONDS
): Promise<boolean> {
  return withRedis(
    async () => (await redis.set(key, '1', 'EX', ttlSeconds, 'NX')) === 'OK'
  );
}

export function isConsumed(
  redis: TwoFactorRedis,
  key: string
): Promise<boolean> {
  return withRedis(async () => (await redis.exists(key)) === 1);
}

/**
 * Counts one code attempt of a user and says whether the budget of wrong codes is used up.
 * COUNTED FIRST, so parallel requests on several challenges cannot all look at a counter still
 * under the limit; a right code gives the budget back with `clearUserTwoFactorFailures`. Fails
 * CLOSED when Redis is down.
 */
export async function reserveUserTwoFactorAttempt(
  redis: TwoFactorRedis,
  userId: string
): Promise<boolean> {
  return (await reserveUserTwoFactorAttemptWithVerdict(redis, userId)).blocked;
}

/** The same attempt, on the same counter, with the seconds left when it is refused. */
export function reserveUserTwoFactorAttemptWithVerdict(
  redis: TwoFactorRedis,
  userId: string
): Promise<AttemptVerdict> {
  return reserveWindowedAttempt(
    redis,
    twoFactorKeys.userFailures(userId),
    USER_TWO_FACTOR_FAILURE_LIMIT,
    USER_TWO_FACTOR_FAILURE_WINDOW_SECONDS
  );
}

/** Forgets the wrong codes of a user (a right code was given). Not best-effort. */
export function clearUserTwoFactorFailures(
  redis: TwoFactorRedis,
  userId: string
): Promise<void> {
  return withRedis(async () => {
    await redis.del(twoFactorKeys.userFailures(userId));
  });
}

export interface AttemptVerdict {
  blocked: boolean;
  /** Seconds until the window ends; 0 when not blocked. */
  retryAfterSeconds: number;
}

/**
 * Counts one attempt in a fixed window and says whether it is past the limit. The attempt is
 * COUNTED FIRST, so a parallel burst cannot all look at a counter still under the limit. A counter
 * with no lifetime (new, or one that lost its EXPIRE) is given one, so a blip cannot lock for good;
 * the window is not extended afterwards. Fails CLOSED when Redis is down
 * (`TwoFactorUnavailableError`).
 */
function reserveWindowedAttempt(
  redis: TwoFactorRedis,
  key: string,
  limit: number,
  windowSeconds: number
): Promise<AttemptVerdict> {
  return withRedis(async () => {
    const count = await redis.incr(key);
    let ttl = await redis.ttl(key);
    if (ttl < 0) {
      await redis.expire(key, windowSeconds);
      ttl = windowSeconds;
    }
    const blocked = count > limit;
    return { blocked, retryAfterSeconds: blocked ? Math.max(1, ttl) : 0 };
  });
}

/**
 * Counts one attempt of a user to switch 2FA off and says whether the budget is used up. A right
 * password and code give the budget back with `clearDisableTwoFactorAttempts`. Fails CLOSED when
 * Redis is down.
 */
export function reserveDisableTwoFactorAttempt(
  redis: TwoFactorRedis,
  userId: string
): Promise<AttemptVerdict> {
  return reserveWindowedAttempt(
    redis,
    twoFactorKeys.disableAttempts(userId),
    DISABLE_TWO_FACTOR_ATTEMPT_LIMIT,
    DISABLE_TWO_FACTOR_ATTEMPT_WINDOW_SECONDS
  );
}

/** Forgets the failed switch-off attempts of a user. Not best-effort: a Redis failure throws. */
export function clearDisableTwoFactorAttempts(
  redis: TwoFactorRedis,
  userId: string
): Promise<void> {
  return withRedis(async () => {
    await redis.del(twoFactorKeys.disableAttempts(userId));
  });
}

/**
 * Counts one code attempt with an appeal and says whether the budget is used up; a right code
 * gives it back with `clearAppealCodeAttempts`. Fails CLOSED when Redis is down.
 */
export function reserveAppealCodeAttempt(
  redis: TwoFactorRedis,
  userId: string
): Promise<AttemptVerdict> {
  return reserveWindowedAttempt(
    redis,
    twoFactorKeys.appealCodeAttempts(userId),
    APPEAL_CODE_ATTEMPT_LIMIT,
    APPEAL_CODE_ATTEMPT_WINDOW_SECONDS
  );
}

/** Forgets the wrong appeal codes of a user. Not best-effort: a Redis failure throws. */
export function clearAppealCodeAttempts(
  redis: TwoFactorRedis,
  userId: string
): Promise<void> {
  return withRedis(async () => {
    await redis.del(twoFactorKeys.appealCodeAttempts(userId));
  });
}

/**
 * Counts one password attempt of a user to replace the backup codes and says whether the budget is
 * used up. A right password gives it back with `clearBackupCodesAttempts`. Fails CLOSED when Redis
 * is down.
 */
export function reserveBackupCodesAttempt(
  redis: TwoFactorRedis,
  userId: string
): Promise<AttemptVerdict> {
  return reserveWindowedAttempt(
    redis,
    twoFactorKeys.backupCodesAttempts(userId),
    BACKUP_CODES_ATTEMPT_LIMIT,
    BACKUP_CODES_ATTEMPT_WINDOW_SECONDS
  );
}

/** Forgets the failed password attempts of a user. Not best-effort: a Redis failure throws. */
export function clearBackupCodesAttempts(
  redis: TwoFactorRedis,
  userId: string
): Promise<void> {
  return withRedis(async () => {
    await redis.del(twoFactorKeys.backupCodesAttempts(userId));
  });
}

/**
 * Counts one current-password attempt of a user to change the password and says whether the budget
 * is used up. A right password gives it back with `clearPasswordChangeAttempts`. Fails CLOSED when
 * Redis is down.
 */
export function reservePasswordChangeAttempt(
  redis: TwoFactorRedis,
  userId: string
): Promise<AttemptVerdict> {
  return reserveWindowedAttempt(
    redis,
    twoFactorKeys.passwordChangeAttempts(userId),
    PASSWORD_CHANGE_ATTEMPT_LIMIT,
    PASSWORD_CHANGE_ATTEMPT_WINDOW_SECONDS
  );
}

/** Forgets the failed password-change attempts of a user. Not best-effort: a Redis failure throws. */
export function clearPasswordChangeAttempts(
  redis: TwoFactorRedis,
  userId: string
): Promise<void> {
  return withRedis(async () => {
    await redis.del(twoFactorKeys.passwordChangeAttempts(userId));
  });
}

/** Counts one code attempt against a challenge; returns the count including this one. */
export function registerAttempt(
  redis: TwoFactorRedis,
  challengeJti: string
): Promise<number> {
  return withRedis(async () => {
    const key = twoFactorKeys.attempts(challengeJti);
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, ATTEMPTS_KEY_TTL_SECONDS);
    }
    return count;
  });
}
