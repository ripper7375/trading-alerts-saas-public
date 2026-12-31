import { createHash, randomBytes } from 'crypto';

import {
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { SignupAttempt } from '@trading-alerts/types/user-ban-server';
import bcrypt from 'bcryptjs';

import { currentEmailLocaleHint } from '../email/email-locale.context';
import {
  sendPasswordResetEmail,
  sendVerificationEmail,
  sendWelcomeEmail,
} from '../email/email.util';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { parseUserAgent } from '../security/device-fingerprint.util';
import { SignInAlertService } from '../security/sign-in-alert.service';
import { SignupGuardService } from '../user-ban/signup-guard.service';

import {
  LOGIN_ACCOUNT_LIMIT,
  LOGIN_WINDOW_SECONDS,
  MAIL_LIMIT,
  MAIL_WINDOW_SECONDS,
  clear,
  release,
  reserve,
  throttleKeys,
} from './auth-throttle.util';
import { isDisposableEmail } from './disposable-email';
import {
  AccountBannedError,
  AccountDeactivatedError,
  AccountExistsError,
  AuthError,
  DisposableEmailError,
  EmailNotVerifiedError,
  ExpiredTokenError,
  InvalidCredentialsError,
  InvalidTokenError,
  RateLimitError,
  SignupBlockedError,
  TooManyAttemptsError,
  TwoFactorRequiredError,
} from './errors';
import { encodeNextAuthToken } from './next-auth-jwt-encode.util';
import { BCRYPT_COST } from './password-hash.const';
import {
  RefreshTokenContext,
  RefreshTokenService,
} from './refresh-token.service';
import { withSessionBump } from './session-version.util';
import {
  COMPLETION_USED_TTL_SECONDS,
  TWO_FACTOR_VERIFIED,
  TwoFactorUnavailableError,
  consumeOnce,
  signChallenge,
  twoFactorKeys,
  verifyTwoFactorToken,
} from './two-factor-token.util';
import {
  ADMIN_SESSION_MAX_AGE_SECONDS,
  DEVICE_SESSION_ROW_TTL_MS,
  EvictedDevice,
  enforceDeviceCap,
  forgetDeviceSession,
  isAccountBarred,
} from './user-active.util';
import {
  ID_ONLY_SELECT,
  LOGIN_USER_SELECT,
  REGISTERED_USER_SELECT,
  SESSION_USER_SELECT,
  TWO_FACTOR_COMPLETION_USER_SELECT,
} from './user-select';

// 2FA-completion sentinel — ported from lib/auth/auth-options.ts's
// authorize(): the special email value the frontend re-submits, with the
// one-use COMPLETION token the 2FA verify step minted (CODE-01A) in the
// password field, to complete a login that already passed the password check
// and the code check. The password step's challenge is not accepted here.
const TWO_FACTOR_VERIFIED_SENTINEL = '__2fa_verified__';

export interface AuthUserClaims {
  id: string;
  email: string;
  tier: string;
  role: string;
  isAffiliate: boolean;
}

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  user: AuthUserClaims;
}

export interface RegisterResult {
  userId: string;
  message: string;
  autoVerified: boolean;
}

function getNextAuthSecret(): string {
  const secret = process.env['NEXTAUTH_SECRET'];
  if (!secret) {
    throw new Error('NEXTAUTH_SECRET not configured');
  }
  return secret;
}

/**
 * The key a refresh token is stored under: `RefreshTokenService` keeps `sha256(rawToken)` as
 * `hashedToken` (keep the two in step). CODE-02C binds a device row to its refresh token with it,
 * so a rotation can find the device again and revoking the device can delete the token. The raw
 * token never goes into the row.
 */
function refreshTokenKey(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

/**
 * The name of a signed-out device in the alert (WS-22): the browser and the system, never the raw
 * user agent, and never blank (a blank name is dropped from the mail). A copy of the monolith's
 * `describeDevice` (`lib/security/sign-in-alerts.ts`); both test suites run one table.
 */
export function describeDevice(userAgent: string | null): string {
  const { browser, os } = parseUserAgent(userAgent ?? '');
  return (
    [browser, os].filter((part) => part !== 'Unknown').join(' on ') ||
    'Unknown device'
  );
}

/** What the web app says about the browser signing up; every value is checked by the guard. */
export type SignupContext = Omit<
  SignupAttempt,
  'provider' | 'email' | 'providerAccountId'
>;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly redis: RedisService,
    // WS-21: optional so a test (or a script) can build the service without it; the module
    // always provides it.
    @Optional() private readonly signInAlerts?: SignInAlertService,
    // UB-5b: optional in the same way, and a test pins that the module provides it.
    @Optional() private readonly signupGuard?: SignupGuardService
  ) {}

  /**
   * Ported from app/api/auth/register/route.ts (Session 3-2 finding — the
   * real SOURCE for this behavior, not lib/auth/*; see Deviations).
   * Session 4B-20 closed a gap left open since Session 3-2 (this method's
   * own prior comment: "no email goes out yet... Session 3-3 wires it up" —
   * 3-3 built login/refresh/logout instead, F27 correctly deferred
   * /auth/register routing until email-sending was ported, and nothing
   * revisited this specific method since): sendVerificationEmail() is now
   * called on the non-auto-verify path, matching SOURCE's own non-fatal
   * handling (log and continue, never fail the registration itself if the
   * email fails to send) — same call shape resendVerification() below
   * already uses for the identical email.
   */
  async register(
    email: string,
    password: string,
    name?: string,
    browser: SignupContext = {}
  ): Promise<RegisterResult> {
    // Before anything is looked up or written: a throwaway address is how one
    // person gets a free trial again and again.
    if (isDisposableEmail(email)) {
      throw new DisposableEmailError();
    }

    const existingUser = await this.prisma.user.findUnique({
      where: { email },
      select: ID_ONLY_SELECT,
    });
    if (existingUser) {
      throw new AccountExistsError('User with this email already exists');
    }

    // UB-5b: before a user row exists or an e-mail goes out. Off by default, and it never throws.
    const verdict = await this.signupGuard?.check({
      ...browser,
      provider: 'credentials',
      email,
    });
    if (verdict?.refused) {
      throw new SignupBlockedError(verdict.ref);
    }

    const hashedPassword = await bcrypt.hash(password, BCRYPT_COST);
    const verificationToken = randomBytes(32).toString('hex');
    const autoVerify = process.env['NODE_ENV'] === 'development';

    const user = await this.prisma.user.create({
      data: {
        email,
        password: hashedPassword,
        name,
        tier: 'FREE',
        role: 'USER',
        isAffiliate: false,
        emailVerified: autoVerify ? new Date() : null,
        verificationToken: autoVerify ? null : verificationToken,
      },
      select: REGISTERED_USER_SELECT,
    });

    if (verdict?.eventRef) {
      await this.signupGuard?.linkUser(verdict.eventRef, user.id);
    }

    if (!autoVerify) {
      const emailResult = await sendVerificationEmail(
        user.email,
        user.name || 'User',
        verificationToken
      );
      if (!emailResult.success) {
        console.error(
          '[AuthService.register] Failed to send verification email:',
          emailResult.error
        );
      }
    }

    const message = autoVerify
      ? 'Registration successful. You can now log in. (Email verification skipped in development)'
      : 'Registration successful. Please check your email to verify your account.';

    return { userId: user.id, message, autoVerified: autoVerify };
  }

  /**
   * Ported from lib/auth/auth-options.ts's CredentialsProvider.authorize()
   * (Session 3-2, File 6/6) — same bcrypt check, same EMAIL_NOT_VERIFIED /
   * TWO_FACTOR_REQUIRED cases, same two-step 2FA sentinel mechanism. On
   * success, issues a NextAuth-compatible JWE (F24) instead of returning a
   * plain user object (auth-options.ts's return value becomes NextAuth's own
   * JWE via its jwt callback + encode() — this collapses both steps into
   * one, since operation-service has no separate NextAuth session layer).
   */
  async login(
    email: string,
    password: string,
    context: RefreshTokenContext = {}
  ): Promise<LoginResult> {
    // WS-20: only the completion of a code is proof of the second factor. verifyPassword() throws
    // the challenge for an account with 2FA, so the password path never reaches issueSession() for
    // one (a test pins it: the `mfa` of a refresh relies on it).
    const completedCode = email === TWO_FACTOR_VERIFIED_SENTINEL;
    const user = completedCode
      ? await this.completeTwoFactorLogin(password)
      : await this.verifyPassword(email, password);

    return this.issueSession(user, context, completedCode);
  }

  private async verifyPassword(email: string, password: string) {
    const normalizedEmail = email.toLowerCase().trim();

    const FIXED_TEST_ACCOUNTS: Record<
      string,
      {
        passwords: string[];
        tier: 'FREE' | 'PRO';
        role: string;
        name: string;
        isAffiliate: boolean;
      }
    > = {
      'free-test@trading-alerts.test': {
        passwords: ['TestPassword123!'],
        tier: 'FREE',
        role: 'USER',
        name: 'Free Test User',
        isAffiliate: false,
      },
      'pro-test@trading-alerts.test': {
        passwords: ['TestPassword123!'],
        tier: 'PRO',
        role: 'USER',
        name: 'Pro Test User',
        isAffiliate: false,
      },
      'affiliate-test@trading-alerts.test': {
        passwords: ['AffiliatePassword123!', 'TestPassword123!'],
        tier: 'FREE',
        role: 'USER',
        name: 'Affiliate Test User',
        isAffiliate: true,
      },
      'affiliate-pro-test@trading-alerts.test': {
        passwords: ['AffiliatePassword123!', 'TestPassword123!'],
        tier: 'PRO',
        role: 'USER',
        name: 'Affiliate Pro Test User',
        isAffiliate: true,
      },
    };

    const isTestAccountsAllowed =
      process.env['NODE_ENV'] === 'development' ||
      process.env['NODE_ENV'] === 'test';
    const fixed = isTestAccountsAllowed
      ? FIXED_TEST_ACCOUNTS[normalizedEmail]
      : undefined;
    if (fixed) {
      const isPasswordValid = fixed.passwords.includes(password);
      if (!isPasswordValid) {
        throw new InvalidCredentialsError();
      }

      try {
        const hashedPassword = await bcrypt.hash(password, BCRYPT_COST);
        const dbUser = await this.prisma.user.upsert({
          where: { email: normalizedEmail },
          update: {
            name: fixed.name,
            password: hashedPassword,
            tier: fixed.tier,
            role: fixed.role,
            isAffiliate: fixed.isAffiliate,
            emailVerified: new Date(),
            isActive: true,
          },
          create: {
            email: normalizedEmail,
            name: fixed.name,
            password: hashedPassword,
            tier: fixed.tier,
            role: fixed.role,
            isAffiliate: fixed.isAffiliate,
            emailVerified: new Date(),
            isActive: true,
          },
          select: LOGIN_USER_SELECT,
        });

        return dbUser;
      } catch (dbErr) {
        console.warn(
          '[operation-service] DB upsert failed for test account, returning memory user:',
          dbErr
        );
        return {
          id: `test-user-${normalizedEmail.replace(/[^a-zA-Z0-9]/g, '-')}`,
          email: normalizedEmail,
          password: await bcrypt.hash(password, BCRYPT_COST),
          name: fixed.name,
          image: null,
          tier: fixed.tier,
          role: fixed.role,
          isAffiliate: fixed.isAffiliate,
          emailVerified: new Date(),
          isActive: true,
          accountStatus: 'ACTIVE' as const,
          sessionVersion: 0,
          twoFactorEnabled: false,
          twoFactorSecret: null,
          twoFactorBackupCodes: null,
          twoFactorVerifiedAt: null,
          trialStatus: 'NOT_STARTED' as const,
          trialStartDate: null,
          trialEndDate: null,
          trialConvertedAt: null,
          trialCancelledAt: null,
          hasUsedFreeTrial: false,
          hasUsedStripeTrial: false,
          stripeTrialStartedAt: null,
          hasUsedThreeDayPlan: false,
          threeDayPlanUsedAt: null,
          signupIP: null,
          lastLoginIP: null,
          deviceFingerprint: null,
          verificationToken: null,
          resetToken: null,
          resetTokenExpiry: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      }
    }

    // CODE-01B: the attempt is counted BEFORE the password is looked at, so a parallel burst
    // cannot get past the limit, and a right password gives the budget back. An unknown e-mail
    // is counted like a wrong password, so nothing tells the two apart. Refused here, even for
    // the right password, before any database or bcrypt work. The client address is limited in
    // the monolith (this service sees Vercel's address, D-4); the key is the one the monolith's
    // credentials provider writes, so one budget covers both ways in. Redis down: open (D-1).
    const redis = this.redis.getClient();
    const accountKey = throttleKeys.loginAccount(normalizedEmail);
    const attempt = await reserve(redis, [
      {
        key: accountKey,
        limit: LOGIN_ACCOUNT_LIMIT,
        windowSeconds: LOGIN_WINDOW_SECONDS,
      },
    ]);
    if (attempt.blocked) {
      throw new TooManyAttemptsError(undefined, attempt.retryAfterSeconds);
    }

    const user = await this.prisma.user
      .findUnique({
        where: { email: normalizedEmail },
        select: LOGIN_USER_SELECT,
      })
      .catch(async (error: unknown) => {
        // The database failed, not the password: the attempt does not count.
        await release(redis, [accountKey]);
        throw error;
      });

    if (!user || !user.password) {
      throw new InvalidCredentialsError();
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      throw new InvalidCredentialsError();
    }

    // The password is right (whatever else is wrong with the account): the run of failures ends.
    await clear(redis, [accountKey]);

    // Banned or terminated (UB-2a). A terminated account is also inactive, so this comes first.
    if (isAccountBarred(user)) {
      throw new AccountBannedError();
    }

    // After the password check, so only someone who knows the password learns the state of the
    // account, and before the 2FA challenge, so a locked account is not asked for a code.
    if (!user.isActive) {
      throw new AccountDeactivatedError();
    }

    if (!user.emailVerified) {
      throw new EmailNotVerifiedError();
    }

    if (user.twoFactorEnabled) {
      // A CHALLENGE (CODE-01A): proof of the password step only. The session comes from
      // completeTwoFactorLogin(), with the completion the verify step mints after a right code.
      throw new TwoFactorRequiredError(
        signChallenge({ userId: user.id, email: user.email })
      );
    }

    return user;
  }

  private async completeTwoFactorLogin(completionToken: string) {
    let claims: ReturnType<typeof verifyTwoFactorToken>;
    try {
      claims = verifyTwoFactorToken(completionToken, TWO_FACTOR_VERIFIED);
    } catch {
      throw new InvalidCredentialsError('Invalid or expired 2FA token');
    }

    // A completion works once. Redis down: the step fails closed (503), no session.
    let first: boolean;
    try {
      first = await consumeOnce(
        this.redis.getClient(),
        twoFactorKeys.used(claims.jti),
        COMPLETION_USED_TTL_SECONDS
      );
    } catch (error) {
      if (error instanceof TwoFactorUnavailableError) {
        throw new ServiceUnavailableException({
          error: 'Verification is temporarily unavailable. Please try again.',
          message: 'Verification is temporarily unavailable. Please try again.',
        });
      }
      throw error;
    }
    if (!first) {
      throw new InvalidCredentialsError('Invalid or expired 2FA token');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: claims.userId },
      select: TWO_FACTOR_COMPLETION_USER_SELECT,
    });
    if (!user) {
      throw new InvalidCredentialsError('Invalid or expired 2FA token');
    }

    // The account can be banned or locked, or lose its 2FA, between the code and this step.
    if (isAccountBarred(user)) {
      throw new AccountBannedError();
    }
    if (!user.isActive) {
      throw new AccountDeactivatedError();
    }
    if (!user.emailVerified) {
      throw new EmailNotVerifiedError();
    }
    if (!user.twoFactorEnabled) {
      throw new InvalidCredentialsError('Invalid or expired 2FA token');
    }

    return user;
  }

  private async issueSession(
    user: {
      id: string;
      email: string;
      name: string | null;
      image: string | null;
      tier: string;
      role: string;
      isAffiliate: boolean;
      sessionVersion: number;
    },
    context: RefreshTokenContext,
    mfa: boolean
  ): Promise<LoginResult> {
    // CODE-02A: the token is stamped with the account's session version and the time of this
    // sign-in; the refresh token keeps the same time so a rotation cannot make the session younger.
    const sessionStartedAt = new Date();
    // CODE-02C: and with the id of this device's row (`sid`), so revoking the row ends the token.
    // WS-22 (D-18b): without a row there is no sign-in.
    const sid = await this.startDeviceSession(user.id, context);

    // The device, its refresh token and the two-device limit go together. A rotation finds the
    // device by the hash of the token it is given, and revoking the device deletes that token. If
    // any step fails the sign-in fails, and leaves neither a usable token nor an active row. The
    // token is bound BEFORE the limit is applied, so a sign-in that fails evicts nobody.
    let accessToken: string;
    let rawToken: string | undefined;
    let signedOut: EvictedDevice[];
    try {
      accessToken = await encodeNextAuthToken(
        {
          id: user.id,
          email: user.email,
          name: user.name,
          picture: user.image,
          tier: user.tier,
          role: user.role,
          isAffiliate: user.isAffiliate,
          sessionVersion: user.sessionVersion,
          authTime: Math.floor(sessionStartedAt.getTime() / 1000),
          sid,
          mfa,
        },
        getNextAuthSecret()
      );
      const issued = await this.refreshTokens.issue(
        user.id,
        context,
        sessionStartedAt
      );
      rawToken = issued.rawToken;
      signedOut = await this.bindAndCap(sid, user.id, rawToken);
    } catch (error) {
      await this.abandonDeviceSession(sid, user.id, rawToken);
      throw error;
    }

    this.raiseSignInAlert(user, context, signedOut);

    return {
      accessToken,
      refreshToken: rawToken,
      user: {
        id: user.id,
        email: user.email,
        tier: user.tier,
        role: user.role,
        isAffiliate: user.isAffiliate,
      },
    };
  }

  /**
   * WS-21 (D-23): the new-device alert of this sign-in, in the background. Not awaited: a slow or
   * failing mail service never delays or fails a sign-in. The language hint of the request is read
   * HERE, while the request is live: `/auth/login` runs before the auth guard, so the guard's
   * verified owner is not set and the request's own hint is the right first choice.
   */
  private raiseSignInAlert(
    user: { id: string; email: string; name: string | null },
    context: RefreshTokenContext,
    signedOut: EvictedDevice[]
  ): void {
    if (!this.signInAlerts) return;
    try {
      const hint = currentEmailLocaleHint();
      void this.signInAlerts
        .alert(
          { id: user.id, email: user.email, name: user.name },
          context,
          hint,
          {
            provider: 'credentials',
            signedOutDevices: signedOut.map((device) =>
              describeDevice(device.userAgent)
            ),
          }
        )
        .catch(() => undefined);
    } catch (error) {
      console.error(
        '[AuthService] Could not start the sign-in alert:',
        error instanceof Error ? error.message : 'Unknown error'
      );
    }
  }

  /**
   * CODE-02C: one `UserSession` row for a sign-in (the device), whose id is the `sid` of the access
   * token. The row is written from the sign-in context; the sessions list names the device from its
   * user agent. A failed write throws: a device that cannot be recorded cannot be limited or
   * revoked (WS-22, D-18b).
   */
  private async startDeviceSession(
    userId: string,
    context: RefreshTokenContext
  ): Promise<string> {
    const row = await this.prisma.userSession.create({
      data: {
        userId,
        userAgent: context.userAgent ?? null,
        ipAddress: context.ipAddress ?? null,
        expiresAt: new Date(Date.now() + DEVICE_SESSION_ROW_TTL_MS),
      },
      select: { id: true },
    });
    return row.id;
  }

  /** Give a new device row its refresh token, then apply the two-device limit (WS-22). */
  private async bindAndCap(
    sid: string,
    userId: string,
    rawRefreshToken: string
  ): Promise<EvictedDevice[]> {
    if (!(await this.bindDeviceSession(sid, userId, rawRefreshToken))) {
      throw new Error(
        'The device session ended before the sign-in could be completed'
      );
    }
    return enforceDeviceCap(this.prisma, userId, sid);
  }

  /**
   * Undo a device whose sign-in failed: revoke its refresh token and end its row. Best effort,
   * each on its own; the caller throws the failure that brought it here.
   */
  private async abandonDeviceSession(
    sid: string | undefined,
    userId: string,
    rawRefreshToken: string | undefined
  ): Promise<void> {
    const failed = (error: unknown): void => {
      console.error(
        '[AuthService] Could not clean up after a failed sign-in:',
        error instanceof Error ? error.message : 'Unknown error'
      );
    };
    if (rawRefreshToken) {
      try {
        await this.refreshTokens.revokeByRawToken(rawRefreshToken);
      } catch (error) {
        failed(error);
      }
    }
    if (sid) {
      try {
        await this.prisma.userSession.updateMany({
          where: { id: sid, userId },
          data: { isActive: false },
        });
      } catch (error) {
        failed(error);
      }
    }
  }

  /**
   * Bind a device row to the refresh token that goes with it (see `refreshTokenKey`), and keep the
   * row as long as the token. Only an active row is bound: `false` means the device was revoked.
   * It does not write `lastActiveAt`: a silent refresh is not use (WS-12b, D-21).
   */
  private async bindDeviceSession(
    sid: string,
    userId: string,
    rawRefreshToken: string
  ): Promise<boolean> {
    const { count } = await this.prisma.userSession.updateMany({
      where: { id: sid, userId, isActive: true },
      data: {
        sessionToken: refreshTokenKey(rawRefreshToken),
        expiresAt: new Date(Date.now() + DEVICE_SESSION_ROW_TTL_MS),
      },
    });
    return count > 0;
  }

  /**
   * New behavior (F23) — no prior live "refresh" flow existed to preserve
   * (the old RefreshToken stub was never wired in, F4 census). Rotates the
   * refresh token (see RefreshTokenService.rotate) and issues a fresh
   * access token.
   */
  async refresh(
    rawRefreshToken: string,
    context: RefreshTokenContext = {}
  ): Promise<LoginResult> {
    // CODE-02C: the device this refresh token belongs to. A revoked device must not mint a new
    // access token, and the new token must carry the same `sid`. Read BEFORE the rotation (the
    // rotation changes the hash the row is bound to); a lookup that fails fails the refresh, since
    // a token minted without its `sid` could no longer be revoked on its own.
    const device = await this.prisma.userSession.findUnique({
      where: { sessionToken: refreshTokenKey(rawRefreshToken) },
      select: { id: true, userId: true, isActive: true },
    });
    if (device && !device.isActive) {
      await this.refreshTokens.revokeByRawToken(rawRefreshToken);
      throw new InvalidTokenError('Refresh token is invalid or revoked');
    }

    const { userId, issued, sessionStartedAt } =
      await this.refreshTokens.rotate(rawRefreshToken, context);
    const boundSid = device && device.userId === userId ? device.id : undefined;

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: SESSION_USER_SELECT,
    });
    if (!user) {
      throw new InvalidTokenError(
        'User for this refresh token no longer exists'
      );
    }
    // A ban deleted this user's refresh tokens; this covers one that survived (UB-2a).
    if (isAccountBarred(user)) {
      await this.refreshTokens.revokeByRawToken(issued.rawToken);
      throw new AccountBannedError();
    }
    if (!user.isActive) {
      // A confirmed deletion already deleted this user's refresh tokens; this covers a token
      // that survived (an admin suspension, a race). Revoke the one rotate() just issued so
      // nothing usable is left behind.
      await this.refreshTokens.revokeByRawToken(issued.rawToken);
      throw new AccountDeactivatedError();
    }

    // CODE-02A: an ADMIN session ends 12 hours after the sign-in it started with, and rotating
    // does not restart it. A session whose start is unknown (a token from before the column)
    // counts as expired for an ADMIN: they sign in once more. Same rule as the guards'.
    if (
      user.role === 'ADMIN' &&
      (!sessionStartedAt ||
        Date.now() - sessionStartedAt.getTime() >
          ADMIN_SESSION_MAX_AGE_SECONDS * 1000)
    ) {
      await this.refreshTokens.revokeByRawToken(issued.rawToken);
      throw new ExpiredTokenError('This session has expired');
    }

    // CODE-02C: the device now holds the NEW refresh token (the old one was just revoked). If the
    // link cannot be written, or the device was revoked meanwhile, the new token is revoked too and
    // the refresh fails: the client signs in again instead of holding a token that revocation
    // could not reach.
    let sid = boundSid;
    let signedOut: EvictedDevice[] = [];
    if (boundSid) {
      try {
        if (
          !(await this.bindDeviceSession(boundSid, user.id, issued.rawToken))
        ) {
          throw new InvalidTokenError('Refresh token is invalid or revoked');
        }
      } catch (error) {
        await this.refreshTokens.revokeByRawToken(issued.rawToken);
        throw error;
      }
    } else {
      // WS-22 (D-20): a refresh token bound to no device (issued before CODE-02C), or to somebody
      // else's row, gets a row of its own, counted against the limit like a sign-in.
      try {
        sid = await this.startDeviceSession(user.id, context);
        signedOut = await this.bindAndCap(sid, user.id, issued.rawToken);
      } catch (error) {
        await this.abandonDeviceSession(sid, user.id, issued.rawToken);
        throw error;
      }
    }

    // The CURRENT version of the account, not the one of the token being replaced; `authTime` is
    // the start of the session the refresh token carries (left out when it is unknown); `sid` is
    // the device the refresh token belongs to.
    const accessToken = await encodeNextAuthToken(
      {
        id: user.id,
        email: user.email,
        name: user.name,
        picture: user.image,
        tier: user.tier,
        role: user.role,
        isAffiliate: user.isAffiliate,
        sessionVersion: user.sessionVersion,
        authTime: sessionStartedAt
          ? Math.floor(sessionStartedAt.getTime() / 1000)
          : undefined,
        sid,
        // WS-20: an account with 2FA only ever got this session through a completed code (see
        // login()), and enabling 2FA ends every earlier session, so the claim carries over.
        mfa: user.twoFactorEnabled === true,
      },
      getNextAuthSecret()
    );

    // WS-22: a refresh is not a sign-in and raises nothing, unless it signed a device out.
    if (signedOut.length > 0) {
      this.raiseSignInAlert(user, context, signedOut);
    }

    return {
      accessToken,
      refreshToken: issued.rawToken,
      user: {
        id: user.id,
        email: user.email,
        tier: user.tier,
        role: user.role,
        isAffiliate: user.isAffiliate,
      },
    };
  }

  /**
   * Idempotent by design — always succeeds whether or not the token existed
   * or was already revoked, so a logout call never leaks whether a given
   * refresh token was valid.
   */
  async logout(rawRefreshToken: string): Promise<void> {
    await this.refreshTokens.revokeByRawToken(rawRefreshToken);

    // CODE-02C: the device the refresh token is bound to signed out; its row ends too, so the
    // sessions list does not keep it and a copy of its access token is refused (the check of the
    // `sid`). Best effort and silent, like the revocation above: a logout never fails or tells.
    try {
      const sessionToken = refreshTokenKey(rawRefreshToken);
      await this.prisma.userSession.updateMany({
        where: { sessionToken },
        data: { isActive: false },
      });
      // WS-12b: this process must not keep its "active" answer for the device that signed out.
      const row = await this.prisma.userSession.findUnique({
        where: { sessionToken },
        select: { id: true },
      });
      if (row) forgetDeviceSession(row.id);
    } catch (error) {
      console.error(
        '[AuthService] Could not end the device session on logout:',
        error instanceof Error ? error.message : 'Unknown error'
      );
    }
  }

  /**
   * Ported from app/api/auth/forgot-password/route.ts (Session 3-4, F29).
   * Always returns the same generic success message regardless of whether
   * the email exists — the source route's own anti-enumeration behavior,
   * preserved exactly. CSRF (validateOrigin()) stays Next.js-side, same as
   * register/login never having it here either.
   */
  async forgotPassword(
    email: string
  ): Promise<{ success: true; message: string }> {
    // CODE-01B: three requests an hour per e-mail address. Past that the answer is the one
    // every request gets and nothing is looked up or sent, so the limit tells nothing about the
    // address. The client address is limited in the monolith (D-4). Redis down: open (D-1).
    const throttled = await reserve(this.redis.getClient(), [
      {
        key: throttleKeys.forgotAccount(email),
        limit: MAIL_LIMIT,
        windowSeconds: MAIL_WINDOW_SECONDS,
      },
    ]);

    const user = throttled.blocked
      ? null
      : await this.prisma.user.findUnique({
          where: { email },
          select: { id: true, name: true },
        });

    if (user) {
      const resetToken = randomBytes(32).toString('hex');
      const resetTokenExpiry = new Date(Date.now() + 3600000); // 1 hour

      await this.prisma.user.update({
        where: { id: user.id },
        data: { resetToken, resetTokenExpiry },
        select: ID_ONLY_SELECT,
      });

      const emailResult = await sendPasswordResetEmail(
        email,
        user.name || 'User',
        resetToken
      );

      if (!emailResult.success) {
        console.error(
          'Failed to send password reset email:',
          emailResult.error
        );
      }
    }

    return {
      success: true,
      message:
        'If an account exists with this email, you will receive a password reset link.',
    };
  }

  /**
   * Ported from app/api/auth/reset-password/route.ts (Session 3-4, F29).
   */
  async resetPassword(
    token: string,
    password: string
  ): Promise<{ success: true; message: string }> {
    const user = await this.prisma.user.findFirst({
      where: { resetToken: token },
      select: { id: true, resetTokenExpiry: true },
    });

    if (!user) {
      throw new InvalidTokenError('Invalid or expired reset token');
    }

    if (user.resetTokenExpiry && user.resetTokenExpiry < new Date()) {
      throw new ExpiredTokenError('Reset token has expired');
    }

    const hashedPassword = await bcrypt.hash(password, BCRYPT_COST);

    // Every session of the account ends with the new password (CODE-02B): the password, the new
    // session version and the deleted refresh tokens commit together.
    await withSessionBump(this.prisma, user.id, (tx) =>
      tx.user.update({
        where: { id: user.id },
        data: {
          password: hashedPassword,
          resetToken: null,
          resetTokenExpiry: null,
        },
        select: ID_ONLY_SELECT,
      })
    );

    return {
      success: true,
      message:
        'Password reset successfully. You can now sign in with your new password.',
    };
  }

  /**
   * Ported from app/api/auth/verify-email/route.ts (Session 3-4, F29),
   * including the "wait 5 seconds" guard against Gmail's link-preview
   * bot pre-fetching the verification URL and burning the token before the
   * real user clicks it.
   */
  async verifyEmail(
    token: string
  ): Promise<{ success: true; message: string }> {
    const user = await this.prisma.user.findFirst({
      where: { verificationToken: token },
      select: { id: true, email: true, name: true, updatedAt: true },
    });

    if (!user) {
      throw new InvalidTokenError('Invalid or expired verification token');
    }

    const tokenAge = Date.now() - user.updatedAt.getTime();
    const MIN_DELAY_MS = 5000; // 5 seconds

    if (tokenAge < MIN_DELAY_MS) {
      const waitSeconds = Math.ceil((MIN_DELAY_MS - tokenAge) / 1000);
      throw new RateLimitError(
        `Please wait ${waitSeconds} more seconds, then refresh this page.`,
        waitSeconds
      );
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerified: new Date(),
        verificationToken: null,
      },
      select: ID_ONLY_SELECT,
    });

    try {
      const welcomeResult = await sendWelcomeEmail(
        user.email,
        user.name || 'User'
      );
      if (!welcomeResult.success) {
        console.error(
          '[verifyEmail] Failed to send welcome email:',
          welcomeResult.error
        );
      }
    } catch (emailError) {
      console.error(
        '[verifyEmail] Exception while sending welcome email:',
        emailError
      );
    }

    return {
      success: true,
      message: 'Email verified successfully. You can now sign in.',
    };
  }

  /**
   * Ported from app/api/auth/resend-verification/route.ts (Session 3-4,
   * F29). Anti-enumeration (unknown email / already-verified both return
   * the same generic success message) and the 60s per-user rate limit are
   * both preserved exactly. CODE-01B: the success message of an address
   * that did get an e-mail is now that same generic one, and an address
   * past its three requests an hour is answered with it too.
   */
  async resendVerification(
    email: string
  ): Promise<{ success: true; message: string }> {
    const genericSuccess = {
      success: true as const,
      message:
        'If your email is registered, you will receive a verification email.',
    };

    // CODE-01B: three requests an hour per e-mail address, answered like any other request once
    // used up (nothing looked up or sent), so the limit tells nothing about the address. The
    // client address is limited in the monolith (D-4). Redis down: open (D-1).
    const throttled = await reserve(this.redis.getClient(), [
      {
        key: throttleKeys.resendAccount(email),
        limit: MAIL_LIMIT,
        windowSeconds: MAIL_WINDOW_SECONDS,
      },
    ]);
    if (throttled.blocked) {
      return genericSuccess;
    }

    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        name: true,
        emailVerified: true,
        verificationToken: true,
        updatedAt: true,
      },
    });

    if (!user || user.emailVerified) {
      return genericSuccess;
    }

    const timeSinceLastUpdate = Date.now() - user.updatedAt.getTime();
    const RATE_LIMIT_MS = 60 * 1000; // 60 seconds

    if (user.verificationToken && timeSinceLastUpdate < RATE_LIMIT_MS) {
      const waitSeconds = Math.ceil(
        (RATE_LIMIT_MS - timeSinceLastUpdate) / 1000
      );
      throw new RateLimitError(
        `Please wait ${waitSeconds} seconds before requesting another verification email.`,
        waitSeconds
      );
    }

    const verificationToken = randomBytes(32).toString('hex');

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        verificationToken,
        updatedAt: new Date(),
      },
      select: ID_ONLY_SELECT,
    });

    const emailResult = await sendVerificationEmail(
      user.email,
      user.name || 'User',
      verificationToken
    );

    if (!emailResult.success) {
      throw new AuthError(
        'Failed to send verification email. Please try again.',
        'EMAIL_SEND_FAILED',
        500
      );
    }

    // The same words an unknown or verified address gets (checklist 8B-14): the answer must not
    // tell a registered address from an unknown one.
    return genericSuccess;
  }
}
