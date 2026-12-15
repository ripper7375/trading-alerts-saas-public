/**
 * @jest-environment node
 */
/**
 * WS-21: both stacks decide "is this a new device?" from the same fingerprint, so a device
 * the monolith has seen is not "new" to operation-service (and the other way round). The
 * table below is the one in `operation-service/src/security/device-fingerprint.util.spec.ts`
 * (keep the two identical); here it runs against BOTH implementations.
 *
 * The iPhone and iPad rows show `macOS`: the parser tests `mac os x` before `iphone`. That is
 * the old behaviour, ported unchanged on purpose; fixing it would change every stored
 * fingerprint, so it is a decision for a later order, in both stacks at once.
 */
jest.mock('next/headers', () => ({ __esModule: true, headers: jest.fn() }));
jest.mock('@/lib/db/prisma', () => ({ __esModule: true, prisma: {} }));
jest.mock('@/lib/email/email', () => ({
  __esModule: true,
  sendNewDeviceLoginEmail: jest.fn(),
}));

import {
  generateDeviceFingerprint as operationFingerprint,
  parseUserAgent as operationParse,
} from '../../../operation-service/src/security/device-fingerprint.util';
import {
  generateDeviceFingerprint as monolithFingerprint,
  parseUserAgent as monolithParse,
} from '@/lib/security/device-detection';

const TABLE: ReadonlyArray<{
  name: string;
  userAgent: string;
  fingerprint: string;
  browser: string;
  browserVersion: string;
  os: string;
  osVersion: string;
  deviceType: 'desktop' | 'mobile' | 'tablet' | 'unknown';
}> = [
  {
    name: 'Chrome on Windows',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    fingerprint: '8b059c4adec1a861cfb12629f680d7ae',
    browser: 'Chrome',
    browserVersion: '126.0',
    os: 'Windows',
    osVersion: '10/11',
    deviceType: 'desktop',
  },
  {
    name: 'Firefox on Linux',
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0',
    fingerprint: '784c149d1cda623a118e157b003f260c',
    browser: 'Firefox',
    browserVersion: '127.0',
    os: 'Linux',
    osVersion: '',
    deviceType: 'desktop',
  },
  {
    name: 'Safari on iPhone',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    fingerprint: '1ea5141b2ee86ed9b69dd99df6e79094',
    browser: 'Safari',
    browserVersion: '17.5',
    os: 'macOS',
    osVersion: '',
    deviceType: 'mobile',
  },
  {
    name: 'Edge on Mac',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.2592.81',
    fingerprint: 'fe199fcaceaed0ef2e62b0863a1d750d',
    browser: 'Edge',
    browserVersion: '126.0',
    os: 'macOS',
    osVersion: '10.15',
    deviceType: 'desktop',
  },
  {
    name: 'Safari on iPad',
    userAgent:
      'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    fingerprint: '2da35ffbe92c735aafc9770d70f90d9f',
    browser: 'Safari',
    browserVersion: '17.5',
    os: 'macOS',
    osVersion: '',
    deviceType: 'mobile',
  },
  {
    name: 'Chrome on Android',
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    fingerprint: '8cdc83ca2eaf54ddec076cc9654fc873',
    browser: 'Chrome',
    browserVersion: '126.0',
    os: 'Android',
    osVersion: '14',
    deviceType: 'mobile',
  },
  {
    name: 'Safari on Mac',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
    fingerprint: 'e38d743b9811d47d358e9751455e12be',
    browser: 'Safari',
    browserVersion: '17.5',
    os: 'macOS',
    osVersion: '10.15',
    deviceType: 'desktop',
  },
  {
    name: 'Opera on Windows 7',
    userAgent:
      'Opera/9.80 (Windows NT 6.1) Presto/2.12.388 Version/12.16 OPR/12.16',
    fingerprint: 'd7a142cf9e0e15431e69c8ecd77e9da0',
    browser: 'Opera',
    browserVersion: '9.80',
    os: 'Windows',
    osVersion: '7',
    deviceType: 'desktop',
  },
  {
    name: 'Safari on iPad without the Mac token',
    userAgent:
      'Mozilla/5.0 (iPad; CPU OS 17_5) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    fingerprint: 'cd64b9fac9f7fc054ba5214e4d32203b',
    browser: 'Safari',
    browserVersion: '',
    os: 'iPadOS',
    osVersion: '17.5',
    deviceType: 'mobile',
  },
  {
    name: 'Safari on iPhone without the Mac token',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    fingerprint: '253149bd61d040302aa4ada218b88ffb',
    browser: 'Safari',
    browserVersion: '',
    os: 'iOS',
    osVersion: '17.5',
    deviceType: 'mobile',
  },
  {
    name: 'Chrome on an Android tablet',
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-X900 Tablet) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
    fingerprint: '2dba06997d1ee59bcd12418f55fb869b',
    browser: 'Chrome',
    browserVersion: '126.0',
    os: 'Android',
    osVersion: '14',
    deviceType: 'tablet',
  },
  {
    name: 'curl',
    userAgent: 'curl/8.7.1',
    fingerprint: '4f4d40ee2bff4371a1c1d49f1c328ca5',
    browser: 'Unknown',
    browserVersion: '',
    os: 'Unknown',
    osVersion: '',
    deviceType: 'desktop',
  },
  {
    name: 'no user agent',
    userAgent: 'Unknown',
    fingerprint: '8b05e0dbfcf6a49f1a8827c0c81dbd71',
    browser: 'Unknown',
    browserVersion: '',
    os: 'Unknown',
    osVersion: '',
    deviceType: 'desktop',
  },
];

const implementations = [
  ['monolith', monolithParse, monolithFingerprint],
  ['operation-service', operationParse, operationFingerprint],
] as const;

describe.each(implementations)(
  '%s device fingerprint',
  (_stack, parse, fingerprint) => {
    it.each(TABLE)(
      '$name: fingerprint',
      ({ userAgent, fingerprint: expected }) => {
        expect(fingerprint(userAgent, '203.0.113.7')).toBe(expected);
      }
    );

    it.each(TABLE)('$name: parsed device', (row) => {
      expect(parse(row.userAgent)).toEqual({
        userAgent: row.userAgent,
        deviceType: row.deviceType,
        browser: row.browser,
        browserVersion: row.browserVersion,
        os: row.os,
        osVersion: row.osVersion,
      });
    });

    it('does not depend on the IP address', () => {
      expect(fingerprint(TABLE[0].userAgent, '198.51.100.1')).toBe(
        fingerprint(TABLE[0].userAgent, '203.0.113.7')
      );
    });
  }
);
