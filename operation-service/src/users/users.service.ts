import {
  BadRequestException,
  ForbiddenException,
  ConflictException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

import {
  DELETION_GRACE_PERIOD_MS,
  DELETION_STATUS,
} from '../account-deletion/account-deletion.constants';
import { revokeAllUserAccess } from '../account-deletion/revoke-user-access';
import {
  sendAccountDeletionEmail,
  sendPasswordChangedEmail,
} from '../email/email.util';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { formatLocation, getGeoLocation } from '../security/geo-location.util';
import { decodeNextAuthToken } from '../auth/next-auth-jwt.util';
import { endAllSessions, withSessionBump } from '../auth/session-version.util';
import { TwoFactorService } from '../auth/two-factor.service';
import {
  TwoFactorUnavailableError,
  clearPasswordChangeAttempts,
  reservePasswordChangeAttempt,
} from '../auth/two-factor-token.util';
import {
  forgetDeviceSession,
  ACCOUNT_BANNED_CODE,
  forgetSessionState,
  getDeviceSessionState,
  getSessionState,
  isAccountBarred,
  judgeDeviceSession,
  judgeSession,
  type DeviceSessionLookup,
} from '../auth/user-active.util';
import { ID_ONLY_SELECT } from '../auth/user-select';
import { RetryAfterException } from '../common/filters/retry-after.exception';
import {
  ChangePasswordInput,
  DEFAULT_PREFERENCES,
  mergePreferences,
  UpdatePreferencesInput,
  UpdateProfileInput,
  UserPreferencesShape,
} from './users.schemas';

export interface RequestContext {
  ipAddress?: string;
}

/**
 * Ports `app/api/user/{profile,preferences,password,sessions,sessions/[id],
 * login-history,account/deletion-*}/route.ts` (Session 4B-11). 2FA handlers
 * delegate to the existing `TwoFactorService` (built Session 3-4 for
 * operation-service's own native login flow, reused here verbatim per this
 * order's own resolved "Open question #1" — same `User.twoFactorSecret`/
 * `twoFactorBackupCodes` fields, same crypto scheme).
 *
 * @module users/users.service
 */
@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly twoFactorService: TwoFactorService,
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

  // ─── Profile ──────────────────────────────────────────────────────────

  async getProfile(userId: string, email?: string) {
    userId = await this.resolveUserId(userId, email);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        image: true,
        tier: true,
        role: true,
        emailVerified: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return { user: { ...user, emailVerified: !!user.emailVerified } };
  }

  async updateProfile(
    userId: string,
    currentEmail: string,
    dto: UpdateProfileInput
  ) {
    const { name, email, avatarUrl } = dto;

    if (email && email !== currentEmail) {
      const existingUser = await this.prisma.user.findUnique({
        where: { email },
        select: ID_ONLY_SELECT,
      });
      if (existingUser) {
        throw new ConflictException('Email already in use');
      }
      // SOURCE (app/api/user/profile/route.ts): updates directly without
      // sending a verification email — "not recommended for production",
      // preserved as-is (PORT dial: behavior preservation, not a fix).
      console.log(
        `[Profile] Email change requested: ${currentEmail} -> ${email}`
      );
    }

    const updateData: { name?: string; email?: string; image?: string | null } =
      {};
    if (name !== undefined) updateData.name = name;
    if (email !== undefined) updateData.email = email;
    if (avatarUrl !== undefined) updateData.image = avatarUrl;

    const profileSelect = {
      id: true,
      name: true,
      email: true,
      image: true,
      tier: true,
      role: true,
      emailVerified: true,
      createdAt: true,
      updatedAt: true,
    } as const;
    // CODE-02B: a new e-mail address ends every session of the account (the page always sends the
    // e-mail field, changed or not, so only an address that differs counts). The change, the new
    // session version and the deleted refresh tokens commit together.
    const emailChanged = Boolean(email) && email !== currentEmail;
    const updatedUser = emailChanged
      ? await withSessionBump(this.prisma, userId, (tx) =>
          tx.user.update({
            where: { id: userId },
            data: updateData,
            select: profileSelect,
          })
        )
      : await this.prisma.user.update({
          where: { id: userId },
          data: updateData,
          select: profileSelect,
        });

    return {
      user: { ...updatedUser, emailVerified: !!updatedUser.emailVerified },
      message: 'Profile updated successfully',
    };
  }

  // ─── Preferences ──────────────────────────────────────────────────────

  async getPreferences(userId: string) {
    try {
      const userPreferences = await this.prisma.userPreferences.findUnique({
        where: { userId },
      });
      const stored =
        (userPreferences?.preferences as Partial<UserPreferencesShape>) || {};
      return { preferences: mergePreferences(DEFAULT_PREFERENCES, stored) };
    } catch (error) {
      // SOURCE returns defaults rather than 500 on any lookup error (e.g.
      // table not provisioned yet) — preserved as-is.
      console.error('[GET preferences] Error:', error);
      return { preferences: DEFAULT_PREFERENCES };
    }
  }

  async updatePreferences(userId: string, dto: UpdatePreferencesInput) {
    const existing = await this.prisma.userPreferences.findUnique({
      where: { userId },
    });
    const existingData =
      (existing?.preferences as Partial<UserPreferencesShape>) || {};
    const merged = { ...existingData, ...dto };

    const updated = await this.prisma.userPreferences.upsert({
      where: { userId },
      create: { userId, preferences: merged },
      update: { preferences: merged },
    });

    const fullPreferences = mergePreferences(
      DEFAULT_PREFERENCES,
      updated.preferences as Partial<UserPreferencesShape>
    );

    return {
      preferences: fullPreferences,
      message: 'Preferences updated successfully',
    };
  }

  // ─── Password ─────────────────────────────────────────────────────────

  async changePassword(
    userId: string,
    dto: ChangePasswordInput,
    context: RequestContext = {},
    email?: string
  ) {
    const { currentPassword, newPassword } = dto;

    userId = await this.resolveUserId(userId, email);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, password: true },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (!user.password) {
      throw new BadRequestException(
        'Your account uses social login. Please set a password first in your account settings.'
      );
    }

    // A request that could never change the password (rejected above) spends nothing.
    await this.verifyCurrentPassword(user.id, currentPassword, user.password);

    const isSamePassword = await bcrypt.compare(newPassword, user.password);
    if (isSamePassword) {
      throw new BadRequestException(
        'New password must be different from current password'
      );
    }

    const hashedPassword = await bcrypt.hash(newPassword, 12);
    // Every session of the account ends with the new password (CODE-02B): the password, the new
    // session version and the deleted refresh tokens commit together. The caller's own session
    // ends too and the page must sign in again.
    await withSessionBump(this.prisma, userId, (tx) =>
      tx.user.update({
        where: { id: userId },
        data: { password: hashedPassword },
        select: ID_ONLY_SELECT,
      })
    );

    console.log(`[Password] Password changed for user: ${user.email}`);

    try {
      const prefs = await this.getSecurityPreferences(userId);
      if (prefs.passwordChangeAlerts) {
        const location = formatLocation(
          await getGeoLocation(context.ipAddress ?? '')
        );
        await this.prisma.securityAlert.create({
          data: {
            userId,
            type: 'PASSWORD_CHANGED',
            title: 'Password Changed',
            message: 'Your account password was changed.',
            ipAddress: context.ipAddress,
            location,
            emailSent: true,
            emailSentAt: new Date(),
          },
        });
        await sendPasswordChangedEmail(
          user.email,
          user.name || 'User',
          context.ipAddress ?? 'Unknown',
          location
        );
      }
    } catch (alertError) {
      console.error('[Password] Failed to send security alert:', alertError);
    }

    return { success: true, message: 'Password changed successfully' };
  }

  /**
   * The current password, behind the per-user budget of wrong ones: 5 per 15 minutes, counted
   * before the password is looked at, then 429. A right one gives the budget back BEFORE the caller
   * writes anything, so a 503 never follows a completed change. Redis down fails CLOSED (503).
   */
  private async verifyCurrentPassword(
    userId: string,
    currentPassword: string,
    passwordHash: string
  ): Promise<void> {
    const redis = this.redis.getClient();
    try {
      const attempt = await reservePasswordChangeAttempt(redis, userId);
      if (attempt.blocked) {
        const message = 'Too many failed attempts. Please try again later.';
        throw new RetryAfterException(
          { error: message, message },
          HttpStatus.TOO_MANY_REQUESTS,
          attempt.retryAfterSeconds
        );
      }

      if (!(await bcrypt.compare(currentPassword, passwordHash))) {
        throw new UnauthorizedException('Current password is incorrect');
      }

      await clearPasswordChangeAttempts(redis, userId);
    } catch (error) {
      if (error instanceof TwoFactorUnavailableError) {
        const message =
          'Service temporarily unavailable. Please try again later.';
        throw new ServiceUnavailableException({ error: message, message });
      }
      throw error;
    }
  }

  private async getSecurityPreferences(
    userId: string
  ): Promise<{ newDeviceAlerts: boolean; passwordChangeAlerts: boolean }> {
    const prefs = await this.prisma.userPreferences.findUnique({
      where: { userId },
    });
    const defaultPrefs = { newDeviceAlerts: true, passwordChangeAlerts: true };
    if (!prefs) return defaultPrefs;
    const preferences = prefs.preferences as Record<string, unknown>;
    return {
      newDeviceAlerts: preferences['newDeviceAlerts'] !== false,
      passwordChangeAlerts: preferences['passwordChangeAlerts'] !== false,
    };
  }

  // ─── Sessions ─────────────────────────────────────────────────────────

  /**
   * The `sid` (device row) a bearer token carries (CODE-02C), or `undefined` for a token that has
   * none (minted before the sign-in wrote a row), cannot be decoded, or when there is no secret.
   * A bad token is not an error here: the callers fall back to the token value itself.
   */
  private async sidOfBearerToken(token: string): Promise<string | undefined> {
    const secret = process.env['NEXTAUTH_SECRET'];
    if (!token || !secret) return undefined;
    try {
      const claims = await decodeNextAuthToken(token, secret);
      return typeof claims.sid === 'string' && claims.sid !== ''
        ? claims.sid
        : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * The account a bearer token speaks for, for the one route that takes it without JwtAuthGuard
   * (deletion-cancel, which also accepts an e-mailed token). The same checks as the guard, without
   * recording a use (WS-12b): `undefined` for a token that cannot be decoded, a locked account, a
   * session behind the account's version, a revoked device, and an ADMIN whose lookup failed.
   */
  async resolveSessionUserId(token: string): Promise<string | undefined> {
    const secret = process.env['NEXTAUTH_SECRET'];
    if (!token || !secret) return undefined;
    let claims;
    try {
      claims = await decodeNextAuthToken(token, secret);
    } catch {
      return undefined;
    }
    if (!claims.id) return undefined;

    const account = await getSessionState(this.prisma, claims.id);
    const verdict = judgeSession(claims, account);
    if (!verdict.ok) return undefined;

    let row: DeviceSessionLookup | undefined;
    if (typeof claims.sid === 'string' && claims.sid !== '') {
      row = await getDeviceSessionState(this.prisma, claims.id, claims.sid);
      if (!judgeDeviceSession(claims, row).ok) return undefined;
    }

    const role = verdict.state?.role ?? claims.role;
    if (role === 'ADMIN' && (account === 'error' || row === 'error')) {
      return undefined;
    }
    return claims.id;
  }

  async trackSession(
    userId: string,
    sessionToken: string,
    userAgent: string,
    ipAddress: string
  ): Promise<void> {
    const parsed = this.parseUserAgent(userAgent);
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    // A token that carries a `sid` belongs to the row the sign-in wrote: fill that row in (an
    // active row of this user only) and write no second row, and never the bearer token itself.
    const sid = await this.sidOfBearerToken(sessionToken);
    if (sid) {
      await this.prisma.userSession.updateMany({
        where: { id: sid, userId, isActive: true },
        data: {
          userAgent,
          ipAddress,
          browser: parsed.browser,
          browserVersion: parsed.browserVersion,
          os: parsed.os,
          osVersion: parsed.osVersion,
          deviceType: parsed.deviceType,
          lastActiveAt: new Date(),
          expiresAt,
        },
      });
      return;
    }

    await this.prisma.userSession.upsert({
      where: { sessionToken },
      create: {
        userId,
        sessionToken,
        userAgent,
        ipAddress,
        browser: parsed.browser,
        browserVersion: parsed.browserVersion,
        os: parsed.os,
        osVersion: parsed.osVersion,
        deviceType: parsed.deviceType,
        lastActiveAt: new Date(),
        expiresAt,
      },
      update: { lastActiveAt: new Date(), ipAddress },
    });
  }

  async getSessions(userId: string, currentSessionToken?: string) {
    const sessions = await this.prisma.userSession.findMany({
      where: { userId, isActive: true },
      orderBy: { lastActiveAt: 'desc' },
    });

    // The device of the bearer token is the row named by its `sid`; a token without one is found
    // by value (CODE-02C).
    const currentSid = currentSessionToken
      ? await this.sidOfBearerToken(currentSessionToken)
      : undefined;

    return {
      sessions: sessions.map((session) => {
        const isCurrent =
          (currentSid !== undefined && session.id === currentSid) ||
          (currentSessionToken !== undefined &&
            session.sessionToken === currentSessionToken);
        // A row the sign-in wrote has the raw user agent only, until that device lists its own
        // sessions: name it from that, so the list does not show "Unknown device" for every sign-in.
        const parsed = session.userAgent
          ? this.parseUserAgent(session.userAgent)
          : null;
        const browser =
          session.browser ||
          (parsed && parsed.browser !== 'Unknown' ? parsed.browser : null);
        const os =
          session.os || (parsed && parsed.os !== 'Unknown' ? parsed.os : null);
        return {
          id: session.id,
          device: this.formatDevice(browser, os),
          browser: browser || 'Unknown',
          os: os || 'Unknown',
          location: this.formatSessionLocation(session.city, session.country),
          lastActive: isCurrent
            ? 'Current session'
            : this.formatRelativeTime(session.lastActiveAt),
          isCurrent,
          createdAt: session.createdAt.toISOString(),
        };
      }),
    };
  }

  async revokeAllSessions(userId: string) {
    // CODE-02B: "log out all" raises the account's session version, deletes its refresh tokens and
    // ends every device row, in one transaction: every access token minted so far is refused, the
    // caller's own included, and a failure leaves the list of devices as it was.
    const ended = await endAllSessions(this.prisma, userId);
    for (const row of ended) forgetDeviceSession(row.id);

    const tokenList = ended
      .map((s) => s.sessionToken)
      .filter((t): t is string => t !== null && t !== undefined);

    if (tokenList.length > 0) {
      await this.prisma.session.deleteMany({
        where: { sessionToken: { in: tokenList } },
      });
    }

    return {
      success: true,
      message: `Revoked ${ended.length} session${ended.length === 1 ? '' : 's'}`,
      revokedCount: ended.length,
    };
  }

  /**
   * "Log out this device" (CODE-02C). The row is revoked (it stays, inactive): a token whose `sid`
   * names it is refused by every check of the `sid` (the monolith's `jwt` callback), and the refresh
   * token the row is bound to (it holds the hash that token is stored under) is deleted, so the
   * device cannot mint a new access token. Only the caller's own row is touched, and nothing else is
   * deleted for a row that is not theirs.
   */
  async revokeSession(sessionId: string, userId: string) {
    const result = await this.prisma.userSession.updateMany({
      where: { id: sessionId, userId },
      data: { isActive: false },
    });
    if (result.count === 0) {
      throw new NotFoundException('Session not found or already revoked');
    }
    forgetDeviceSession(sessionId);

    const session = await this.prisma.userSession.findUnique({
      where: { id: sessionId },
      select: { sessionToken: true },
    });
    if (session?.sessionToken) {
      await this.prisma.session.deleteMany({
        where: { sessionToken: session.sessionToken },
      });
      await this.prisma.refreshToken.deleteMany({
        where: { userId, hashedToken: session.sessionToken },
      });
    }

    return { success: true, message: 'Session revoked successfully' };
  }

  async getLoginHistory(userId: string, limit: number, offset: number) {
    const loginHistory = await this.prisma.loginHistory.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
      select: {
        id: true,
        status: true,
        provider: true,
        deviceType: true,
        browser: true,
        browserVersion: true,
        os: true,
        osVersion: true,
        ipAddress: true,
        country: true,
        city: true,
        region: true,
        isNewDevice: true,
        createdAt: true,
      },
    });
    const totalCount = await this.prisma.loginHistory.count({
      where: { userId },
    });

    const formattedHistory = loginHistory.map((entry) => {
      const locationParts = [entry.city, entry.region, entry.country].filter(
        (p) => p && p !== 'Unknown'
      );
      const location =
        locationParts.length > 0 ? locationParts.join(', ') : 'Unknown';
      const deviceType = entry.deviceType || 'Unknown';
      const device = deviceType.charAt(0).toUpperCase() + deviceType.slice(1);
      const browser = entry.browser
        ? entry.browser +
          (entry.browserVersion ? ` ${entry.browserVersion}` : '')
        : 'Unknown';
      const os = entry.os
        ? entry.os + (entry.osVersion ? ` ${entry.osVersion}` : '')
        : 'Unknown';

      return {
        id: entry.id,
        status: entry.status,
        provider: entry.provider,
        device,
        browser,
        os,
        location,
        ipAddress: entry.ipAddress || 'Unknown',
        isNewDevice: entry.isNewDevice,
        createdAt: entry.createdAt.toISOString(),
      };
    });

    return {
      history: formattedHistory,
      pagination: {
        total: totalCount,
        limit,
        offset,
        hasMore: offset + limit < totalCount,
      },
    };
  }

  // A1-9/A2-12 (post-6-12 gap-matrix correction): SecurityAlert has had 6
  // writers (this file's own password/2FA flows, lib/security/device-
  // detection.ts) since Session 3-4 with zero UI-reachable reader anywhere
  // until this method. Mirrors getLoginHistory's own pagination shape
  // exactly (limit/offset, same Pagination response shape) for frontend
  // consistency between the two "activity" lists on /settings/security.
  async getSecurityAlerts(userId: string, limit: number, offset: number) {
    const alerts = await this.prisma.securityAlert.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
      select: {
        id: true,
        type: true,
        title: true,
        message: true,
        ipAddress: true,
        deviceInfo: true,
        location: true,
        read: true,
        readAt: true,
        createdAt: true,
      },
    });
    const totalCount = await this.prisma.securityAlert.count({
      where: { userId },
    });

    return {
      alerts,
      pagination: {
        total: totalCount,
        limit,
        offset,
        hasMore: offset + limit < totalCount,
      },
    };
  }

  // Ownership-scoped `updateMany` (matches this file's own revokeSession
  // convention, not notifications.service.ts's distinct-403 convention) —
  // a non-existent id and someone else's alert both resolve to the same
  // NotFoundException, so a caller can't enumerate other users' alert ids.
  // `read: false` in the where-clause additionally guards the invariant
  // that an already-read alert's `readAt` is never rewritten.
  async markSecurityAlertRead(userId: string, id: string) {
    const result = await this.prisma.securityAlert.updateMany({
      where: { id, userId, read: false },
      data: { read: true, readAt: new Date() },
    });

    if (result.count === 0) {
      const existing = await this.prisma.securityAlert.findFirst({
        where: { id, userId },
        select: { id: true },
      });
      if (!existing) {
        throw new NotFoundException('Security alert not found');
      }
      return {
        success: true,
        alreadyRead: true,
        message: 'Security alert was already marked as read',
      };
    }

    return {
      success: true,
      alreadyRead: false,
      message: 'Security alert marked as read',
    };
  }

  private parseUserAgent(userAgent: string): {
    browser: string;
    browserVersion: string;
    os: string;
    osVersion: string;
    deviceType: 'desktop' | 'mobile' | 'tablet';
  } {
    const ua = userAgent.toLowerCase();
    let browser = 'Unknown';
    let browserVersion = '';
    if (ua.includes('edg/')) {
      browser = 'Edge';
      browserVersion = ua.match(/edg\/(\d+(\.\d+)?)/)?.[1] || '';
    } else if (ua.includes('chrome') && !ua.includes('chromium')) {
      browser = 'Chrome';
      browserVersion = ua.match(/chrome\/(\d+(\.\d+)?)/)?.[1] || '';
    } else if (ua.includes('firefox')) {
      browser = 'Firefox';
      browserVersion = ua.match(/firefox\/(\d+(\.\d+)?)/)?.[1] || '';
    } else if (ua.includes('safari') && !ua.includes('chrome')) {
      browser = 'Safari';
      browserVersion = ua.match(/version\/(\d+(\.\d+)?)/)?.[1] || '';
    } else if (ua.includes('opera') || ua.includes('opr/')) {
      browser = 'Opera';
      browserVersion = ua.match(/(?:opera|opr)\/(\d+(\.\d+)?)/)?.[1] || '';
    }

    let os = 'Unknown';
    let osVersion = '';
    if (ua.includes('windows')) {
      os = 'Windows';
      if (ua.includes('windows nt 10')) osVersion = '10';
      else if (ua.includes('windows nt 11')) osVersion = '11';
      else if (ua.includes('windows nt 6.3')) osVersion = '8.1';
      else if (ua.includes('windows nt 6.2')) osVersion = '8';
      else if (ua.includes('windows nt 6.1')) osVersion = '7';
    } else if (ua.includes('mac os x')) {
      os = 'MacOS';
      osVersion = (ua.match(/mac os x (\d+[._]\d+)/)?.[1] || '').replace(
        '_',
        '.'
      );
    } else if (ua.includes('iphone')) {
      os = 'iOS';
      osVersion = (ua.match(/os (\d+[._]\d+)/)?.[1] || '').replace('_', '.');
    } else if (ua.includes('ipad')) {
      os = 'iPadOS';
      osVersion = (ua.match(/os (\d+[._]\d+)/)?.[1] || '').replace('_', '.');
    } else if (ua.includes('android')) {
      os = 'Android';
      osVersion = ua.match(/android (\d+(\.\d+)?)/)?.[1] || '';
    } else if (ua.includes('linux')) {
      os = 'Linux';
    }

    let deviceType: 'desktop' | 'mobile' | 'tablet' = 'desktop';
    if (ua.includes('mobile') || ua.includes('iphone')) {
      deviceType = 'mobile';
    } else if (ua.includes('tablet') || ua.includes('ipad')) {
      deviceType = 'tablet';
    }

    return { browser, browserVersion, os, osVersion, deviceType };
  }

  private formatDevice(browser?: string | null, os?: string | null): string {
    if (browser && os) return `${browser} on ${os}`;
    if (browser) return browser;
    if (os) return os;
    return 'Unknown device';
  }

  private formatSessionLocation(
    city?: string | null,
    country?: string | null
  ): string {
    if (city && country) return `${city}, ${country}`;
    if (country) return country;
    return 'Unknown location';
  }

  private formatRelativeTime(date: Date): string {
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60)
      return `${diffMins} minute${diffMins === 1 ? '' : 's'} ago`;
    if (diffHours < 24)
      return `${diffHours} hour${diffHours === 1 ? '' : 's'} ago`;
    if (diffDays < 7) return `${diffDays} day${diffDays === 1 ? '' : 's'} ago`;
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  // ─── 2FA (thin delegates to the existing TwoFactorService) ─────────────

  async get2FAStatus(userId: string, email?: string) {
    return this.twoFactorService.getStatus(userId, email);
  }

  async setup2FA(userId: string, email?: string) {
    return this.twoFactorService.setup(userId, email);
  }

  async verifySetup2FA(
    userId: string,
    code: string,
    ipAddress?: string,
    email?: string
  ) {
    return this.twoFactorService.verifySetup(
      userId,
      code,
      { ipAddress },
      email
    );
  }

  /** Unauthenticated by design — see UsersController's own guard note. */
  async verify2FA(code: string, token: string) {
    return this.twoFactorService.verify(code, token);
  }

  async getBackupCodesStatus(userId: string, email?: string) {
    return this.twoFactorService.getBackupCodesStatus(userId, email);
  }

  async regenerateBackupCodes(
    userId: string,
    password: string,
    email?: string
  ) {
    return this.twoFactorService.regenerateBackupCodes(userId, password, email);
  }

  async disable2FA(
    userId: string,
    password: string,
    code: string,
    ipAddress?: string,
    email?: string
  ) {
    return this.twoFactorService.disable(
      userId,
      password,
      code,
      { ipAddress },
      email
    );
  }

  // ─── Account Deletion (F21: lock at confirm, soft delete after 24 h) ───
  // requestDeletion/confirmDeletion/cancelDeletion are the user-facing half; the 24 h half is
  // AccountDeletionWorker (src/account-deletion/).

  async requestDeletion(userId: string) {
    const existingRequest = await this.prisma.accountDeletionRequest.findFirst({
      where: { userId, status: 'PENDING' },
    });
    if (existingRequest) {
      throw new BadRequestException({
        error: 'Deletion already requested',
        message: 'You already have a pending deletion request.',
        requestId: existingRequest.id,
        expiresAt: existingRequest.expiresAt,
      });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const deletionRequest = await this.prisma.accountDeletionRequest.create({
      data: { userId, token, status: 'PENDING', expiresAt },
    });

    // Never log the token, the two URLs built from it, or the address: stdout
    // is shipped to the log store, and the token alone confirms or cancels the
    // deletion (confirmDeletion is unauthenticated by design).
    this.logger.log('Account deletion requested', {
      userId,
      requestId: deletionRequest.id,
      expiresAt,
    });

    // The public pages that read `?token=` and call deletion-confirm/-cancel
    // (app/(public)/settings/account/delete/{confirm,cancel}/page.tsx).
    const baseUrl = process.env['NEXTAUTH_URL'] || 'http://localhost:3000';
    const confirmationUrl = `${baseUrl}/settings/account/delete/confirm?token=${token}`;
    const cancelUrl = `${baseUrl}/settings/account/delete/cancel?token=${token}`;

    // Non-fatal, like AuthService.register: the request row already exists, so
    // a failed send is logged and the call still succeeds.
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { email: true, name: true },
      });
      if (!user?.email) {
        this.logger.warn('Account deletion email not sent: no address', {
          userId,
          requestId: deletionRequest.id,
        });
      } else {
        const emailResult = await sendAccountDeletionEmail(
          user.email,
          user.name,
          confirmationUrl,
          cancelUrl,
          expiresAt
        );
        if (!emailResult.success) {
          this.logger.error('Failed to send account deletion email', {
            userId,
            requestId: deletionRequest.id,
            error: emailResult.error,
          });
        }
      }
    } catch (error) {
      this.logger.error('Failed to send account deletion email', {
        userId,
        requestId: deletionRequest.id,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }

    return {
      success: true,
      message: 'Deletion request created. Check your email for confirmation.',
      requestId: deletionRequest.id,
      expiresAt,
    };
  }

  /** Unauthenticated by design — token-only, matches SOURCE exactly. */
  async confirmDeletion(token: string) {
    const deletionRequest = await this.prisma.accountDeletionRequest.findUnique(
      { where: { token } }
    );
    if (!deletionRequest) {
      throw new NotFoundException('Invalid or expired token');
    }
    if (deletionRequest.status !== 'PENDING') {
      throw new BadRequestException({
        error: 'Request already processed',
        message: `This deletion request has been ${deletionRequest.status.toLowerCase()}.`,
      });
    }
    if (new Date() > deletionRequest.expiresAt) {
      await this.prisma.accountDeletionRequest.update({
        where: { id: deletionRequest.id },
        data: { status: 'EXPIRED' },
      });
      throw new BadRequestException({
        error: 'Token expired',
        message:
          'The deletion request has expired. Please submit a new request.',
      });
    }

    // Confirming locks the account at once (F21, Option B): the status flip, the
    // deactivation and the sign-out of every device commit together or not at all. The
    // flip is conditional on PENDING, so two clicks on the link (or a click racing a
    // cancel) cannot both win. The 24 h worker (AccountDeletionWorker) finishes the job.
    const confirmedAt = new Date();
    const confirmed = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.accountDeletionRequest.updateMany({
        where: { id: deletionRequest.id, status: DELETION_STATUS.PENDING },
        data: { status: DELETION_STATUS.CONFIRMED, confirmedAt },
      });
      if (claim.count === 0) return false;

      // updateMany, not update: a request whose user is already gone must not
      // roll the confirmation back with a "record not found".
      await tx.user.updateMany({
        where: { id: deletionRequest.userId },
        data: { isActive: false },
      });
      await revokeAllUserAccess(tx, deletionRequest.userId);
      return true;
    });
    if (!confirmed) {
      throw new BadRequestException({
        error: 'Request already processed',
        message: 'This deletion request has already been processed.',
      });
    }
    // After the commit, so this process's cached snapshot of the account cannot outlive it.
    forgetSessionState(deletionRequest.userId);

    const scheduledDeletionTime = new Date(
      confirmedAt.getTime() + DELETION_GRACE_PERIOD_MS
    );

    // No address, no token: stdout is shipped to the log store (see requestDeletion).
    this.logger.log('Account deletion confirmed', {
      userId: deletionRequest.userId,
      requestId: deletionRequest.id,
      scheduledDeletionTime,
    });
    // TODO (preserved from SOURCE): send a confirmation email.

    return {
      success: true,
      message:
        'Account deletion confirmed. Your account will be deleted in 24 hours.',
      scheduledDeletionTime,
    };
  }

  /**
   * Unauthenticated at the route level — accepts EITHER a token (email-link
   * flow, `userId` undefined) OR a resolved session `userId` (logged-in
   * flow, `token` undefined). Matches SOURCE's own dual-mode branch exactly.
   */
  async cancelDeletion(token: string | undefined, userId: string | undefined) {
    let deletionRequest;

    if (token) {
      deletionRequest = await this.prisma.accountDeletionRequest.findUnique({
        where: { token },
      });
      if (!deletionRequest) {
        throw new NotFoundException('Invalid or expired token');
      }
    } else {
      if (!userId) {
        throw new UnauthorizedException(
          'Unauthorized - provide token or be logged in'
        );
      }
      deletionRequest = await this.prisma.accountDeletionRequest.findFirst({
        where: { userId, status: { in: ['PENDING', 'CONFIRMED'] } },
        orderBy: { createdAt: 'desc' },
      });
      if (!deletionRequest) {
        throw new NotFoundException('No active deletion request found');
      }
    }

    // A banned or terminated account cannot cancel (UB-F4): "request deletion, then cancel" must
    // not undo a ban. By token nobody signed in, so the account is read here.
    const account = await this.prisma.user.findUnique({
      where: { id: deletionRequest.userId },
      select: { role: true, accountStatus: true },
    });
    if (account && isAccountBarred(account)) {
      throw new ForbiddenException({
        error: ACCOUNT_BANNED_CODE,
        code: ACCOUNT_BANNED_CODE,
        message: ACCOUNT_BANNED_CODE,
      });
    }

    if (!['PENDING', 'CONFIRMED'].includes(deletionRequest.status)) {
      throw new BadRequestException({
        error: 'Cannot cancel this request',
        message: `This deletion request has been ${deletionRequest.status.toLowerCase()} and cannot be cancelled.`,
      });
    }

    // The 24 h after confirmation is the whole grace period. Past it the worker owns the
    // request (and may already have cancelled the subscription), so a late click on the link
    // is refused instead of racing the worker.
    const now = new Date();
    const graceCutoff = new Date(now.getTime() - DELETION_GRACE_PERIOD_MS);
    const graceEnded =
      deletionRequest.status === DELETION_STATUS.CONFIRMED &&
      deletionRequest.confirmedAt !== null &&
      deletionRequest.confirmedAt <= graceCutoff;
    const refused = {
      error: 'Cannot cancel this request',
      message:
        'The 24-hour cancellation window has ended, so this deletion can no longer be cancelled.',
    };
    if (graceEnded) throw new BadRequestException(refused);

    // One transaction: the conditional flip to CANCELLED and the reactivation. The same
    // grace test is in the WHERE, so a request the worker is about to take cannot also be
    // cancelled. `confirmedAt` is read back after the flip: a click that raced a confirm
    // (PENDING when we looked, CONFIRMED when we wrote) still gets its account back.
    const cancelled = await this.prisma.$transaction(async (tx) => {
      const flip = await tx.accountDeletionRequest.updateMany({
        where: {
          id: deletionRequest.id,
          OR: [
            { status: DELETION_STATUS.PENDING },
            {
              status: DELETION_STATUS.CONFIRMED,
              confirmedAt: { gt: graceCutoff },
            },
          ],
        },
        data: { status: DELETION_STATUS.CANCELLED, cancelledAt: now },
      });
      if (flip.count === 0) return false;

      const after = await tx.accountDeletionRequest.findUnique({
        where: { id: deletionRequest.id },
        select: { confirmedAt: true },
      });
      if (after?.confirmedAt) {
        // `deletedAt: null` keeps a completed deletion from being undone by a stale call.
        await tx.user.updateMany({
          where: { id: deletionRequest.userId, deletedAt: null },
          data: { isActive: true },
        });
      }
      return true;
    });
    if (!cancelled) throw new BadRequestException(refused);

    this.logger.log('Account deletion cancelled', {
      userId: deletionRequest.userId,
      requestId: deletionRequest.id,
    });
    // TODO (preserved from SOURCE): send cancellation confirmation email.

    return {
      success: true,
      message: 'Account deletion cancelled. Your account will not be deleted.',
    };
  }
}
