import 'server-only';

import { randomUUID } from 'crypto';

import jwt from 'jsonwebtoken';

import { getRedisClient } from '@/lib/redis/client';

/**
 * The two-stage tokens of a 2FA sign-in (CODE-01A).
 *
 * 1. CHALLENGE (`2fa_challenge`, 5 minutes): the password was right and a code is due. It proves
 *    nothing else; no session can be made from it.
 * 2. COMPLETION (`2fa_verified`, 60 seconds, one use): the code was right. Only the verify step
 *    mints it, only the completion step (`authorize()` here, `AuthService.login()` in
 *    operation-service) accepts it, and each completion works once.
 *
 * operation-service has the same contract in `operation-service/src/auth/two-factor-token.util.ts`:
 * a challenge minted by one stack is checked by the other, against ONE Redis, so the purposes, the
 * issuer, the lifetimes and the key formats below must not drift. Both stacks have a test that
 * asserts the same literals.
 *
 * Redis down: the code and completion steps fail CLOSED (`TwoFactorUnavailableError`, decision
 * D-1); the callers answer 503 or refuse the sign-in.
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
 * The payout step-up (CODE-06B): a 120-second token that opens ONE money-service call that moves
 * payout money (an admin approving or executing a batch) or changes where it goes (an affiliate
 * adding or removing a Wise recipient; Remittance Agent admin and agent writes, D-5). The monolith
 * mints it after a fresh TOTP code (admin, and a remittance agent with 2FA on) or
 * the current password plus a TOTP code when 2FA is on (affiliate, decision D9-4);
 * `money-service/src/auth/step-up.guard.ts` verifies it with `NEXTAUTH_SECRET`, checks the caller
 * is the subject and spends its `jti` in Redis. Not a sign-in token: no sign-in step accepts it,
 * and money-service accepts no sign-in token.
 */
export const TWO_FACTOR_PAYOUT_STEP_UP = 'payout_stepup';
export const PAYOUT_STEP_UP_TTL_SECONDS = 120;
export const PAYOUT_STEP_UP_AUDIENCE_APPROVAL = 'money-service:payout-approval';
export const PAYOUT_STEP_UP_AUDIENCE_WISE_RECIPIENT =
  'money-service:wise-recipient';
/** Remittance Agent (D-5): an admin's privileged remittance writes, and nothing else. */
export const PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN =
  'money-service:remittance-admin';
/** Remittance Agent (D-5): an agent's rail-account changes and withdrawal requests. */
export const PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_AGENT =
  'money-service:remittance-agent';
/** The header the browser sends the token in; the monolith's proxy routes forward it. */
export const PAYOUT_STEP_UP_HEADER = 'X-Payout-Step-Up';
/** Wrong or right, the 6th step-up attempt of one user inside the window is refused. */
export const PAYOUT_STEP_UP_ATTEMPT_LIMIT = 5;
export const PAYOUT_STEP_UP_ATTEMPT_WINDOW_SECONDS = 15 * 60;

/**
 * The User Ban step-up (order UB-3, UB3-7): a 120-second, one-use token that opens ONE
 * operation-service call which terminates a banned account or undoes that. The monolith mints it
 * after a fresh TOTP code, behind the same per-user attempt budget as the payout step-up;
 * `operation-service/src/user-ban/step-up.guard.ts` verifies it with `NEXTAUTH_SECRET`, checks the
 * caller is the subject and spends its `jti`. Both stacks have a test that asserts these literals.
 */
export const TWO_FACTOR_USER_BAN_STEP_UP = 'user_ban_stepup';
export const USER_BAN_STEP_UP_AUDIENCE = 'operation-service:user-ban';
export const USER_BAN_STEP_UP_TTL_SECONDS = 120;
/** How long a spent token stays marked, under the key operation-service uses too. */
export const USER_BAN_STEP_UP_USED_TTL_SECONDS = 300;
export const userBanStepUpKeys = {
  used: (jti: string): string => `userban-stepup:used:${jti}`,
} as const;
/** The clock difference allowed, as the guard of operation-service allows it. */
const USER_BAN_STEP_UP_CLOCK_TOLERANCE_SECONDS = 10;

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
  stepUpAttempts: (userId: string): string =>
    `payout-stepup:attempts:${userId}`,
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

export type PayoutStepUpAudience =
  | typeof PAYOUT_STEP_UP_AUDIENCE_APPROVAL
  | typeof PAYOUT_STEP_UP_AUDIENCE_WISE_RECIPIENT
  | typeof PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN
  | typeof PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_AGENT;

/** A payout step-up token for one user and one audience; every token has its own `jti`. */
export function signPayoutStepUp(input: {
  userId: string;
  audience: PayoutStepUpAudience;
}): string {
  return jwt.sign(
    { purpose: TWO_FACTOR_PAYOUT_STEP_UP, jti: randomUUID() },
    getSecret(),
    {
      algorithm: 'HS256',
      expiresIn: PAYOUT_STEP_UP_TTL_SECONDS,
      issuer: TWO_FACTOR_ISSUER,
      subject: input.userId,
      audience: input.audience,
    }
  );
}

/** A User Ban step-up token for one admin; every token has its own `jti`. */
export function signUserBanStepUp(input: { userId: string }): string {
  return jwt.sign(
    { purpose: TWO_FACTOR_USER_BAN_STEP_UP, jti: randomUUID() },
    getSecret(),
    {
      algorithm: 'HS256',
      expiresIn: USER_BAN_STEP_UP_TTL_SECONDS,
      issuer: TWO_FACTOR_ISSUER,
      subject: input.userId,
      audience: USER_BAN_STEP_UP_AUDIENCE,
    }
  );
}

/**
 * For the changes the monolith makes itself (the User Ban settings and kill switch): checks a User
 * Ban step-up token as `operation-service/src/user-ban/step-up.guard.ts` does, and spends it on the
 * same key, so one token opens one thing in either stack. False for any token that is not this
 * admin's, alive and unused; `TwoFactorUnavailableError` when Redis cannot answer.
 */
export async function consumeUserBanStepUp(input: {
  token: string;
  userId: string;
}): Promise<boolean> {
  const secret = getSecret();
  let decoded: string | jwt.JwtPayload;
  try {
    decoded = jwt.verify(input.token, secret, {
      algorithms: ['HS256'],
      issuer: TWO_FACTOR_ISSUER,
      audience: USER_BAN_STEP_UP_AUDIENCE,
      clockTolerance: USER_BAN_STEP_UP_CLOCK_TOLERANCE_SECONDS,
    });
  } catch {
    return false;
  }
  if (typeof decoded === 'string') return false;

  const { sub, jti, exp, iat } = decoded;
  if (
    decoded['purpose'] !== TWO_FACTOR_USER_BAN_STEP_UP ||
    sub !== input.userId ||
    typeof jti !== 'string' ||
    jti === '' ||
    typeof exp !== 'number' ||
    typeof iat !== 'number' ||
    exp - iat > USER_BAN_STEP_UP_TTL_SECONDS
  ) {
    return false;
  }
  return consumeOnce(
    userBanStepUpKeys.used(jti),
    USER_BAN_STEP_UP_USED_TTL_SECONDS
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

async function withRedis<T>(
  run: (redis: ReturnType<typeof getRedisClient>) => Promise<T>
): Promise<T> {
  try {
    return await run(getRedisClient());
  } catch (error) {
    throw new TwoFactorUnavailableError(error);
  }
}

/** True for the first caller of a key, false for every later one (`SET ... NX`). */
export function consumeOnce(
  key: string,
  ttlSeconds: number = CHALLENGE_USED_TTL_SECONDS
): Promise<boolean> {
  return withRedis(
    async (redis) =>
      (await redis.set(key, '1', 'EX', ttlSeconds, 'NX')) === 'OK'
  );
}

export function isConsumed(key: string): Promise<boolean> {
  return withRedis(async (redis) => (await redis.exists(key)) === 1);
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
  key: string,
  limit: number,
  windowSeconds: number
): Promise<AttemptVerdict> {
  return withRedis(async (redis) => {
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
 * Counts one step-up attempt of a user and says whether the budget is used up (5 per 15 minutes).
 * A right check gives the budget back with `clearStepUpAttempts`. Fails CLOSED when Redis is down:
 * unlike the sign-in counters, a step-up that cannot be metered must not run, because it is what
 * stands between a stolen session and the payout.
 */
export function reserveStepUpAttempt(userId: string): Promise<AttemptVerdict> {
  return reserveWindowedAttempt(
    twoFactorKeys.stepUpAttempts(userId),
    PAYOUT_STEP_UP_ATTEMPT_LIMIT,
    PAYOUT_STEP_UP_ATTEMPT_WINDOW_SECONDS
  );
}

/** Forgets the step-up failures of a user (the check succeeded). */
export function clearStepUpAttempts(userId: string): Promise<void> {
  return withRedis(async (redis) => {
    await redis.del(twoFactorKeys.stepUpAttempts(userId));
  });
}

/**
 * Counts one code attempt of a user and says whether the budget of wrong codes is used up.
 * COUNTED FIRST, as `reserveStepUpAttempt`, so parallel requests on several challenges cannot all
 * look at a counter still under the limit; a right code gives the budget back with
 * `clearUserTwoFactorFailures`. Fails CLOSED when Redis is down.
 */
export async function reserveUserTwoFactorAttempt(
  userId: string
): Promise<boolean> {
  return (await reserveUserTwoFactorAttemptWithVerdict(userId)).blocked;
}

/** The same attempt, on the same counter, with the seconds left when it is refused. */
export function reserveUserTwoFactorAttemptWithVerdict(
  userId: string
): Promise<AttemptVerdict> {
  return reserveWindowedAttempt(
    twoFactorKeys.userFailures(userId),
    USER_TWO_FACTOR_FAILURE_LIMIT,
    USER_TWO_FACTOR_FAILURE_WINDOW_SECONDS
  );
}

/**
 * Forgets the wrong codes of a user (a right code was given). Not best-effort: like
 * `clearStepUpAttempts`, a Redis failure here fails the step.
 */
export function clearUserTwoFactorFailures(userId: string): Promise<void> {
  return withRedis(async (redis) => {
    await redis.del(twoFactorKeys.userFailures(userId));
  });
}

/**
 * Counts one attempt of a user to switch 2FA off and says whether the budget is used up. A right
 * password and code give the budget back with `clearDisableTwoFactorAttempts`. Fails CLOSED when
 * Redis is down.
 */
export function reserveDisableTwoFactorAttempt(
  userId: string
): Promise<AttemptVerdict> {
  return reserveWindowedAttempt(
    twoFactorKeys.disableAttempts(userId),
    DISABLE_TWO_FACTOR_ATTEMPT_LIMIT,
    DISABLE_TWO_FACTOR_ATTEMPT_WINDOW_SECONDS
  );
}

/** Forgets the failed switch-off attempts of a user. Not best-effort: a Redis failure throws. */
export function clearDisableTwoFactorAttempts(userId: string): Promise<void> {
  return withRedis(async (redis) => {
    await redis.del(twoFactorKeys.disableAttempts(userId));
  });
}

/**
 * Counts one password attempt of a user to replace the backup codes and says whether the budget is
 * used up. A right password gives it back with `clearBackupCodesAttempts`. Fails CLOSED when Redis
 * is down.
 */
export function reserveBackupCodesAttempt(
  userId: string
): Promise<AttemptVerdict> {
  return reserveWindowedAttempt(
    twoFactorKeys.backupCodesAttempts(userId),
    BACKUP_CODES_ATTEMPT_LIMIT,
    BACKUP_CODES_ATTEMPT_WINDOW_SECONDS
  );
}

/** Forgets the failed password attempts of a user. Not best-effort: a Redis failure throws. */
export function clearBackupCodesAttempts(userId: string): Promise<void> {
  return withRedis(async (redis) => {
    await redis.del(twoFactorKeys.backupCodesAttempts(userId));
  });
}

/**
 * Counts one current-password attempt of a user to change the password and says whether the budget
 * is used up. A right password gives it back with `clearPasswordChangeAttempts`. Fails CLOSED when
 * Redis is down.
 */
export function reservePasswordChangeAttempt(
  userId: string
): Promise<AttemptVerdict> {
  return reserveWindowedAttempt(
    twoFactorKeys.passwordChangeAttempts(userId),
    PASSWORD_CHANGE_ATTEMPT_LIMIT,
    PASSWORD_CHANGE_ATTEMPT_WINDOW_SECONDS
  );
}

/** Forgets the failed password-change attempts of a user. Not best-effort: a Redis failure throws. */
export function clearPasswordChangeAttempts(userId: string): Promise<void> {
  return withRedis(async (redis) => {
    await redis.del(twoFactorKeys.passwordChangeAttempts(userId));
  });
}

/** Counts one code attempt against a challenge; returns the count including this one. */
export function registerAttempt(challengeJti: string): Promise<number> {
  return withRedis(async (redis) => {
    const key = twoFactorKeys.attempts(challengeJti);
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, ATTEMPTS_KEY_TTL_SECONDS);
    }
    return count;
  });
}
