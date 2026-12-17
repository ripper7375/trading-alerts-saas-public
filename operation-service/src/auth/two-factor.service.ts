import {
  BadRequestException,
  HttpStatus,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import bcrypt from 'bcryptjs';

import {
  sendTwoFactorDisabledEmail,
  sendTwoFactorEnabledEmail,
} from '../email/email.util';
import { RetryAfterException } from '../common/filters/retry-after.exception';
import { TwoFactorLockoutException } from '../common/filters/two-factor-lockout.exception';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { formatLocation, getGeoLocation } from '../security/geo-location.util';
import {
  CHALLENGE_USED_TTL_SECONDS,
  MAX_CODE_ATTEMPTS,
  TOTP_REPLAY_TTL_SECONDS,
  TWO_FACTOR_CHALLENGE,
  TwoFactorUnavailableError,
  clearBackupCodesAttempts,
  clearDisableTwoFactorAttempts,
  clearUserTwoFactorFailures,
  consumeOnce,
  isConsumed,
  registerAttempt,
  reserveBackupCodesAttempt,
  reserveDisableTwoFactorAttempt,
  reserveUserTwoFactorAttemptWithVerdict,
  signCompletion,
  twoFactorKeys,
  verifyTwoFactorToken,
} from './two-factor-token.util';
import { withSessionBump } from './session-version.util';
import { ID_ONLY_SELECT } from './user-select';
import {
  decryptSecret,
  encryptSecret,
  formatBackupCodesForDisplay,
  generateBackupCodes,
  generateOtpauthURL,
  generateQRCodeDataURL,
  generateTOTPSecret,
  isBackupCode,
  verifyBackupCode,
  verifyTOTP,
} from '../two-factor/two-factor.util';

export interface TwoFactorRequestContext {
  ipAddress?: string;
}

/** Redis could not answer: the step must not go ahead (503, fails closed). */
function stateUnavailable(message: string): ServiceUnavailableException {
  return new ServiceUnavailableException({ error: message, message });
}

// Ported from app/api/user/2fa/{setup,verify-setup,verify,backup-codes,
// disable}/route.ts (Session 3-4, candidate step 2 — deferred out of
// Session 3-2, see that order's Deviations #3). Uses plain NestJS
// exceptions (not the AuthError hierarchy) rather than inventing new
// AuthError subclasses for conditions the source never modeled as classes
// either — the 5 source routes all return ad-hoc { error: string } bodies,
// not a shared code taxonomy, so there's no existing shape to preserve here
// beyond the message text itself.
@Injectable()
export class TwoFactorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService
  ) {}

  // F58 (DECISION-LOG.md): JwtAuthGuard-derived userId sometimes fails
  // findUnique({where:{id}}) against the live container for a user created
  // via the auth bridge's own token-register, despite the row provably
  // existing (proven correct in isolation against the same database — see
  // F58's full evidence chain; root cause not conclusively identified).
  // Resolving by email first when available is a reliable fallback (email
  // lookups have never exhibited this symptom in any of this session's
  // testing) — zero behavior change for the success path, since it only
  // fires when the id lookup already came back empty.
  private async resolveUserId(userId: string, email?: string): Promise<string> {
    const byId = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (byId) return userId;
    if (email) {
      const byEmail = await this.prisma.user.findUnique({
        where: { email },
        select: { id: true },
      });
      if (byEmail) return byEmail.id;
    }
    throw new NotFoundException('User not found');
  }

  async getStatus(userId: string, email?: string) {
    userId = await this.resolveUserId(userId, email);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { twoFactorEnabled: true, twoFactorVerifiedAt: true },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return {
      enabled: user.twoFactorEnabled,
      verifiedAt: user.twoFactorVerifiedAt,
    };
  }

  async setup(userId: string, email?: string) {
    userId = await this.resolveUserId(userId, email);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, twoFactorEnabled: true },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (user.twoFactorEnabled) {
      throw new BadRequestException(
        'Two-factor authentication is already enabled'
      );
    }

    const secret = generateTOTPSecret();
    const otpauthURL = generateOtpauthURL(user.email, secret);
    const qrCodeDataURL = await generateQRCodeDataURL(otpauthURL);
    const encryptedSecret = encryptSecret(secret);

    // Don't set twoFactorEnabled yet — committed only on verifySetup().
    await this.prisma.user.update({
      where: { id: userId },
      data: { twoFactorSecret: encryptedSecret },
      select: ID_ONLY_SELECT,
    });

    return {
      success: true,
      qrCode: qrCodeDataURL,
      secret,
      message:
        'Scan the QR code with your authenticator app, then verify with a code',
    };
  }

  async verifySetup(
    userId: string,
    code: string,
    context: TwoFactorRequestContext = {},
    email?: string
  ) {
    userId = await this.resolveUserId(userId, email);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        twoFactorEnabled: true,
        twoFactorSecret: true,
      },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (user.twoFactorEnabled) {
      throw new BadRequestException(
        'Two-factor authentication is already enabled'
      );
    }
    if (!user.twoFactorSecret) {
      throw new BadRequestException('Please initiate 2FA setup first');
    }

    let secret: string;
    try {
      secret = decryptSecret(user.twoFactorSecret);
    } catch {
      throw new BadRequestException(
        'Invalid 2FA configuration. Please restart setup.'
      );
    }

    if (!verifyTOTP(code, secret)) {
      throw new BadRequestException(
        'Invalid verification code. Please try again.'
      );
    }

    const { plainCodes, hashedCodes } = await generateBackupCodes();

    // Every session of the account ends with it (CODE-02B): the change, the new session version
    // and the deleted refresh tokens commit together.
    await withSessionBump(this.prisma, userId, (tx) =>
      tx.user.update({
        where: { id: userId },
        data: {
          twoFactorEnabled: true,
          twoFactorBackupCodes: JSON.stringify(hashedCodes),
          twoFactorVerifiedAt: new Date(),
        },
        select: ID_ONLY_SELECT,
      })
    );

    try {
      const location = formatLocation(
        await getGeoLocation(context.ipAddress ?? '')
      );
      await this.prisma.securityAlert.create({
        data: {
          userId,
          type: 'TWO_FACTOR_ENABLED',
          title: 'Two-Factor Authentication Enabled',
          message:
            'Two-factor authentication has been enabled on your account.',
          ipAddress: context.ipAddress,
          location,
          emailSent: true,
          emailSentAt: new Date(),
        },
      });
      await sendTwoFactorEnabledEmail(
        user.email,
        user.name || 'User',
        context.ipAddress ?? 'Unknown',
        location
      );
    } catch (alertError) {
      console.error('[2FA] Failed to send security alert:', alertError);
    }

    return {
      success: true,
      message: 'Two-factor authentication enabled successfully',
      backupCodes: plainCodes,
      backupCodesFormatted: formatBackupCodesForDisplay(plainCodes),
    };
  }

  /**
   * Completes the code step of a 2FA login (CODE-01A). Deliberately
   * unauthenticated (no JwtAuthGuard) — the caller has no session yet; the
   * CHALLENGE minted by AuthService.login()'s TwoFactorRequiredError branch
   * (or by the monolith's authorize()) is the only credential, and the same
   * rules as app/api/user/2fa/verify/route.ts apply: the challenge must be
   * unspent, it gets MAX_CODE_ATTEMPTS codes (the next one is a 429 and burns
   * it), the user gets USER_TWO_FACTOR_FAILURE_LIMIT wrong codes per window
   * across all challenges (the same 429; only a right code gives the budget
   * back), a TOTP code is good once, and a right code spends the challenge and
   * returns a one-use COMPLETION token, the only thing the sign-in accepts.
   * Redis down: 503, the step fails closed.
   */
  async verify(code: string, token: string) {
    try {
      return await this.verifyCode(code, token);
    } catch (error) {
      if (error instanceof TwoFactorUnavailableError) {
        throw stateUnavailable(
          'Verification is temporarily unavailable. Please try again.'
        );
      }
      throw error;
    }
  }

  private async verifyCode(code: string, token: string) {
    let challenge: ReturnType<typeof verifyTwoFactorToken>;
    try {
      challenge = verifyTwoFactorToken(token, TWO_FACTOR_CHALLENGE);
    } catch {
      throw new UnauthorizedException(
        'Invalid or expired verification token. Please log in again.'
      );
    }

    // A spent challenge is dead, and a challenge gets MAX_CODE_ATTEMPTS codes.
    const redis = this.redis.getClient();
    if (await isConsumed(redis, twoFactorKeys.used(challenge.jti))) {
      throw new UnauthorizedException(
        'Invalid or expired verification token. Please log in again.'
      );
    }
    if ((await registerAttempt(redis, challenge.jti)) > MAX_CODE_ATTEMPTS) {
      await consumeOnce(redis, twoFactorKeys.used(challenge.jti));
      throw new TwoFactorLockoutException({ reason: 'CHALLENGE_EXPIRED' });
    }

    const resolvedUserId = await this.resolveUserId(
      challenge.userId,
      challenge.email
    );
    const user = await this.prisma.user.findUnique({
      where: { id: resolvedUserId },
      select: {
        id: true,
        email: true,
        twoFactorEnabled: true,
        twoFactorSecret: true,
        twoFactorBackupCodes: true,
      },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (!user.twoFactorEnabled || !user.twoFactorSecret) {
      throw new BadRequestException('Two-factor authentication is not enabled');
    }

    // The user's budget of wrong codes, counted before the code is looked at.
    const budget = await reserveUserTwoFactorAttemptWithVerdict(redis, user.id);
    if (budget.blocked) {
      await consumeOnce(redis, twoFactorKeys.used(challenge.jti));
      throw new TwoFactorLockoutException({
        reason: 'USER_COOLDOWN',
        retryAfterSeconds: budget.retryAfterSeconds,
      });
    }

    const normalizedCode = code.replace(/[-\s]/g, '');

    if (isBackupCode(normalizedCode)) {
      const backupCodes: string[] = user.twoFactorBackupCodes
        ? JSON.parse(user.twoFactorBackupCodes)
        : [];

      const matchedIndex = await verifyBackupCode(normalizedCode, backupCodes);
      if (matchedIndex === -1) {
        throw new BadRequestException('Invalid backup code');
      }

      backupCodes[matchedIndex] = '';
      await this.prisma.user.update({
        where: { id: user.id },
        data: { twoFactorBackupCodes: JSON.stringify(backupCodes) },
        select: ID_ONLY_SELECT,
      });

      const remainingCodes = backupCodes.filter((c) => c !== '').length;

      await this.spendChallenge(redis, challenge.jti);
      await clearUserTwoFactorFailures(redis, user.id);

      return {
        success: true,
        verified: true,
        method: 'backup_code' as const,
        completionToken: signCompletion({
          userId: user.id,
          challengeJti: challenge.jti,
        }),
        remainingBackupCodes: remainingCodes,
        message:
          remainingCodes <= 2
            ? `Verified with backup code. Only ${remainingCodes} backup codes remaining. Consider generating new ones.`
            : 'Verified with backup code',
      };
    }

    let secret: string;
    try {
      secret = decryptSecret(user.twoFactorSecret);
    } catch {
      throw new InternalServerErrorException('Invalid 2FA configuration');
    }

    // A TOTP code is good once: the same code on another challenge is refused.
    if (
      !verifyTOTP(normalizedCode, secret) ||
      !(await consumeOnce(
        redis,
        twoFactorKeys.totp(user.id, normalizedCode),
        TOTP_REPLAY_TTL_SECONDS
      ))
    ) {
      throw new BadRequestException('Invalid verification code');
    }

    await this.spendChallenge(redis, challenge.jti);
    await clearUserTwoFactorFailures(redis, user.id);

    return {
      success: true,
      verified: true,
      method: 'totp' as const,
      completionToken: signCompletion({
        userId: user.id,
        challengeJti: challenge.jti,
      }),
    };
  }

  /**
   * Marks the challenge spent. Losing this race to a concurrent request means that one got the
   * completion, not this one.
   */
  private async spendChallenge(
    redis: ReturnType<RedisService['getClient']>,
    challengeJti: string
  ): Promise<void> {
    const first = await consumeOnce(
      redis,
      twoFactorKeys.used(challengeJti),
      CHALLENGE_USED_TTL_SECONDS
    );
    if (!first) {
      throw new UnauthorizedException(
        'Invalid or expired verification token. Please log in again.'
      );
    }
  }

  async getBackupCodesStatus(userId: string, email?: string) {
    userId = await this.resolveUserId(userId, email);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { twoFactorEnabled: true, twoFactorBackupCodes: true },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (!user.twoFactorEnabled) {
      return { enabled: false, remainingCodes: 0 };
    }

    const backupCodes: string[] = user.twoFactorBackupCodes
      ? JSON.parse(user.twoFactorBackupCodes)
      : [];

    return {
      enabled: true,
      remainingCodes: backupCodes.filter((c) => c !== '').length,
      totalCodes: 10,
    };
  }

  /**
   * Replaces the backup codes: the current password, BACKUP_CODES_ATTEMPT_LIMIT attempts per user
   * per window (then 429 with `Retry-After`), the same budget as the monolith's own route. Redis
   * down: 503, the old codes stay valid.
   */
  async regenerateBackupCodes(
    userId: string,
    password: string,
    email?: string
  ) {
    try {
      return await this.replaceBackupCodes(userId, password, email);
    } catch (error) {
      if (error instanceof TwoFactorUnavailableError) {
        throw stateUnavailable(
          'Service temporarily unavailable. Please try again later.'
        );
      }
      throw error;
    }
  }

  private async replaceBackupCodes(
    userId: string,
    password: string,
    email?: string
  ) {
    userId = await this.resolveUserId(userId, email);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        password: true,
        twoFactorEnabled: true,
      },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (!user.twoFactorEnabled) {
      throw new BadRequestException('Two-factor authentication is not enabled');
    }
    if (!user.password) {
      throw new BadRequestException('Password verification required');
    }

    // Counted before the password is looked at. A request that could never replace the codes
    // (rejected above) spends nothing.
    const redis = this.redis.getClient();
    const attempt = await reserveBackupCodesAttempt(redis, user.id);
    if (attempt.blocked) {
      const message = 'Too many failed attempts. Please try again later.';
      throw new RetryAfterException(
        { error: message, message },
        HttpStatus.TOO_MANY_REQUESTS,
        attempt.retryAfterSeconds
      );
    }

    if (!(await bcrypt.compare(password, user.password))) {
      throw new UnauthorizedException('Incorrect password');
    }

    // Cleared BEFORE the change: if Redis cannot, the request fails with the old codes still
    // valid, never with a 503 after they were replaced and the new ones lost.
    await clearBackupCodesAttempts(redis, user.id);

    const { plainCodes, hashedCodes } = await generateBackupCodes();
    await this.prisma.user.update({
      where: { id: userId },
      data: { twoFactorBackupCodes: JSON.stringify(hashedCodes) },
      select: ID_ONLY_SELECT,
    });

    return {
      success: true,
      message:
        'Backup codes regenerated successfully. Old codes are no longer valid.',
      backupCodes: plainCodes,
      backupCodesFormatted: formatBackupCodesForDisplay(plainCodes),
    };
  }

  /**
   * Switches 2FA off: the current password AND a TOTP code, DISABLE_TWO_FACTOR_ATTEMPT_LIMIT
   * attempts per user per window (then 429 with `Retry-After`), the same budget as the
   * monolith's own route. Redis down: 503, 2FA stays on.
   */
  async disable(
    userId: string,
    password: string,
    code: string,
    context: TwoFactorRequestContext = {},
    email?: string
  ) {
    try {
      return await this.disableTwoFactor(
        userId,
        password,
        code,
        context,
        email
      );
    } catch (error) {
      if (error instanceof TwoFactorUnavailableError) {
        throw stateUnavailable(
          'Service temporarily unavailable. Please try again later.'
        );
      }
      throw error;
    }
  }

  private async disableTwoFactor(
    userId: string,
    password: string,
    code: string,
    context: TwoFactorRequestContext = {},
    email?: string
  ) {
    userId = await this.resolveUserId(userId, email);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        password: true,
        twoFactorEnabled: true,
        twoFactorSecret: true,
      },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (!user.twoFactorEnabled) {
      throw new BadRequestException('Two-factor authentication is not enabled');
    }
    if (!user.password) {
      throw new BadRequestException('Password verification required');
    }
    if (!user.twoFactorSecret) {
      throw new InternalServerErrorException('Invalid 2FA configuration');
    }

    let secret: string;
    try {
      secret = decryptSecret(user.twoFactorSecret);
    } catch {
      throw new InternalServerErrorException('Invalid 2FA configuration');
    }

    // Counted before the password or the code is looked at. A request that could never switch
    // 2FA off (rejected above) spends nothing.
    const redis = this.redis.getClient();
    const attempt = await reserveDisableTwoFactorAttempt(redis, user.id);
    if (attempt.blocked) {
      const message = 'Too many failed attempts. Please try again later.';
      throw new RetryAfterException(
        { error: message, message },
        HttpStatus.TOO_MANY_REQUESTS,
        attempt.retryAfterSeconds
      );
    }

    if (!(await bcrypt.compare(password, user.password))) {
      throw new UnauthorizedException('Incorrect password');
    }
    if (!verifyTOTP(code, secret)) {
      throw new BadRequestException('Invalid verification code');
    }

    // Cleared BEFORE the change: if Redis cannot, the request fails with 2FA still on. The other
    // way round a 503 could follow a switch-off that did happen. (If the change below then fails,
    // only the counter is lost, after both factors were proved.)
    await clearDisableTwoFactorAttempts(redis, user.id);

    // Every session of the account ends with it (CODE-02B): the change, the new session version
    // and the deleted refresh tokens commit together.
    await withSessionBump(this.prisma, userId, (tx) =>
      tx.user.update({
        where: { id: userId },
        data: {
          twoFactorEnabled: false,
          twoFactorSecret: null,
          twoFactorBackupCodes: null,
          twoFactorVerifiedAt: null,
        },
        select: ID_ONLY_SELECT,
      })
    );

    try {
      const location = formatLocation(
        await getGeoLocation(context.ipAddress ?? '')
      );
      await this.prisma.securityAlert.create({
        data: {
          userId,
          type: 'TWO_FACTOR_DISABLED',
          title: 'Two-Factor Authentication Disabled',
          message:
            'Two-factor authentication has been disabled on your account.',
          ipAddress: context.ipAddress,
          location,
          emailSent: true,
          emailSentAt: new Date(),
        },
      });
      await sendTwoFactorDisabledEmail(
        user.email,
        user.name || 'User',
        context.ipAddress ?? 'Unknown',
        location
      );
    } catch (alertError) {
      console.error('[2FA] Failed to send security alert:', alertError);
    }

    return {
      success: true,
      message: 'Two-factor authentication disabled successfully',
    };
  }
}
