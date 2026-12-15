/**
 * Device detection for the sign-in alert (WS-21): a port of `parseUserAgent` and
 * `generateDeviceFingerprint` from the monolith's `lib/security/device-detection.ts`, UNCHANGED, so
 * a device one stack has seen is not "new" to the other. Both test suites run one table of user
 * agent -> fingerprint (`device-fingerprint.util.spec.ts` here,
 * `__tests__/lib/security/device-fingerprint-parity.test.ts` in the monolith): change the two
 * functions in both stacks, or in neither.
 */

import { createHash } from 'crypto';

export interface DeviceInfo {
  userAgent: string;
  deviceType: 'desktop' | 'mobile' | 'tablet' | 'unknown';
  browser: string;
  browserVersion: string;
  os: string;
  osVersion: string;
}

/**
 * Parse user agent string to extract device information
 */
export function parseUserAgent(userAgent: string): DeviceInfo {
  const ua = userAgent.toLowerCase();

  // Detect device type
  let deviceType: DeviceInfo['deviceType'] = 'desktop';
  if (
    /mobile|android(?!.*tablet)|iphone|ipod|blackberry|iemobile|opera mini/i.test(
      ua
    )
  ) {
    deviceType = 'mobile';
  } else if (/tablet|ipad|android.*tab|kindle|silk/i.test(ua)) {
    deviceType = 'tablet';
  }

  // Detect browser
  let browser = 'Unknown';
  let browserVersion = '';

  if (ua.includes('edg/')) {
    browser = 'Edge';
    browserVersion = ua.match(/edg\/(\d+(\.\d+)?)/)?.[1] || '';
  } else if (ua.includes('chrome') && !ua.includes('edg')) {
    browser = 'Chrome';
    browserVersion = ua.match(/chrome\/(\d+(\.\d+)?)/)?.[1] || '';
  } else if (ua.includes('firefox')) {
    browser = 'Firefox';
    browserVersion = ua.match(/firefox\/(\d+(\.\d+)?)/)?.[1] || '';
  } else if (ua.includes('safari') && !ua.includes('chrome')) {
    browser = 'Safari';
    browserVersion = ua.match(/version\/(\d+(\.\d+)?)/)?.[1] || '';
  } else if (ua.includes('opera') || ua.includes('opr')) {
    browser = 'Opera';
    browserVersion = ua.match(/(?:opera|opr)\/(\d+(\.\d+)?)/)?.[1] || '';
  }

  // Detect OS
  let os = 'Unknown';
  let osVersion = '';

  if (ua.includes('windows nt')) {
    os = 'Windows';
    const ntVersion = ua.match(/windows nt (\d+\.\d+)/)?.[1];
    if (ntVersion === '10.0') osVersion = '10/11';
    else if (ntVersion === '6.3') osVersion = '8.1';
    else if (ntVersion === '6.2') osVersion = '8';
    else if (ntVersion === '6.1') osVersion = '7';
    else osVersion = ntVersion || '';
  } else if (ua.includes('mac os x')) {
    os = 'macOS';
    osVersion = ua.match(/mac os x (\d+[._]\d+)/)?.[1]?.replace('_', '.') || '';
  } else if (ua.includes('android')) {
    os = 'Android';
    osVersion = ua.match(/android (\d+(\.\d+)?)/)?.[1] || '';
  } else if (ua.includes('iphone') || ua.includes('ipad')) {
    os = ua.includes('ipad') ? 'iPadOS' : 'iOS';
    osVersion = ua.match(/os (\d+[._]\d+)/)?.[1]?.replace('_', '.') || '';
  } else if (ua.includes('linux')) {
    os = 'Linux';
  }

  return {
    userAgent,
    deviceType,
    browser,
    browserVersion,
    os,
    osVersion,
  };
}

/**
 * Generate a device fingerprint based on user agent, IP, and other factors
 * This is a simple fingerprint; for more accuracy, use a client-side library
 */
export function generateDeviceFingerprint(
  userAgent: string,
  _ipAddress: string
): string {
  const device = parseUserAgent(userAgent);
  // Create a fingerprint from device + browser + OS combination
  // Note: This is a simplified fingerprint. For production, consider using
  // client-side fingerprinting libraries like FingerprintJS
  // IP is not included in fingerprint to allow same device from different networks
  const fingerprintBase = `${device.browser}|${device.os}|${device.deviceType}|${userAgent.substring(0, 100)}`;
  return createHash('sha256')
    .update(fingerprintBase)
    .digest('hex')
    .substring(0, 32);
}
