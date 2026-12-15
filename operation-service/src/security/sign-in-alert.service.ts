import { Injectable } from '@nestjs/common';

import { sendNewDeviceLoginEmail } from '../email/email.util';
import {
  resolveEmailLocale,
  type EmailLocaleHint,
  type NewDeviceDetails,
} from '../email/i18n';
import { PrismaService } from '../prisma/prisma.service';

import {
  generateDeviceFingerprint,
  parseUserAgent,
} from './device-fingerprint.util';

/**
 * The sign-in alert of a sign-in through operation-service (WS-21, D-23): the auth bridge and
 * mobile. It does what the monolith's `lib/security/sign-in-alerts.ts` does for a browser sign-in:
 * write the login history row and, when the device is new, the `NEW_DEVICE_LOGIN` alert row and
 * the e-mail. The e-mail honours the `newDeviceAlerts` switch; a list of signed-out devices
 * (WS-22, its only producer) is sent for a known device and with the switch off.
 *
 * `AuthService.issueSession` calls it without awaiting. `alert` never rejects: a failure costs the
 * alert, never the sign-in.
 *
 * There is no edge header here, so the location is `Unknown`. The user agent and the IP arrive
 * from the controller's request context.
 */
@Injectable()
export class SignInAlertService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * @param hint what the sign-in request said about the reader's language and formats, read by the
   *   caller while the request was live. It comes BEFORE the account's saved choice (Language
   *   Matching): `/auth/login` runs before `JwtAuthGuard`, so the guard's verified owner is not
   *   set yet and the saved-first default would pick the wrong language.
   */
  async alert(
    user: { id: string; email: string; name: string | null },
    context: { userAgent?: string; ipAddress?: string },
    hint: EmailLocaleHint,
    options: { provider?: string; signedOutDevices?: string[] } = {}
  ): Promise<void> {
    try {
      const userAgent = context.userAgent ?? 'Unknown';
      const ipAddress = context.ipAddress ?? 'Unknown';
      const device = parseUserAgent(userAgent);
      const deviceFingerprint = generateDeviceFingerprint(userAgent, ipAddress);

      const seen = await this.prisma.loginHistory.findFirst({
        where: { userId: user.id, deviceFingerprint, status: 'SUCCESS' },
      });
      const isNewDevice = !seen;

      await this.prisma.loginHistory.create({
        data: {
          userId: user.id,
          status: 'SUCCESS',
          provider: options.provider ?? 'credentials',
          userAgent: device.userAgent,
          deviceType: device.deviceType,
          browser: device.browser,
          browserVersion: device.browserVersion,
          os: device.os,
          osVersion: device.osVersion,
          ipAddress,
          country: 'Unknown',
          city: 'Unknown',
          region: 'Unknown',
          deviceFingerprint,
          isNewDevice,
        },
      });

      const signedOutDevices = (options.signedOutDevices ?? []).filter(
        (name) => name.trim() !== ''
      );
      if (!isNewDevice && signedOutDevices.length === 0) return;

      const row = await this.prisma.userPreferences.findUnique({
        where: { userId: user.id },
        select: { preferences: true },
      });
      const stored = (row?.preferences ?? {}) as Record<string, unknown>;
      if (
        signedOutDevices.length === 0 &&
        stored['newDeviceAlerts'] === false
      ) {
        return;
      }

      const details: NewDeviceDetails = {
        device:
          device.deviceType.charAt(0).toUpperCase() +
          device.deviceType.slice(1),
        browser:
          device.browser +
          (device.browserVersion ? ` ${device.browserVersion}` : ''),
        os: device.os + (device.osVersion ? ` ${device.osVersion}` : ''),
        location: 'Unknown, Unknown, Unknown',
        ipAddress,
        timestamp: new Date(),
        ...(signedOutDevices.length > 0 ? { signedOutDevices } : {}),
      };

      await this.prisma.securityAlert.create({
        data: {
          userId: user.id,
          type: 'NEW_DEVICE_LOGIN',
          title: 'New Device Login Detected',
          message: `Login from ${details.device} in ${details.location}`,
          ipAddress,
          deviceInfo: `${details.browser} on ${details.os}`,
          location: details.location,
          emailSent: true,
          emailSentAt: new Date(),
        },
      });

      const locale = resolveEmailLocale(hint, {
        language: stored['language'],
        timezone: stored['timezone'],
        dateFormat: stored['dateFormat'],
        timeFormat: stored['timeFormat'],
      });
      await sendNewDeviceLoginEmail(
        user.email,
        user.name || 'User',
        details,
        locale
      );
    } catch (error) {
      console.error('[SignInAlertService] Could not raise the sign-in alert', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }
}
