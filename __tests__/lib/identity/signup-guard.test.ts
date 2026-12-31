/**
 * @jest-environment node
 */
/**
 * UB-5b in the web app: the guard over the web app's database, what it reads of the request, and
 * what the e-mail sign-up route forwards to operation-service. The rules of the guard are covered
 * in `__tests__/lib/user-ban/signup-guard.test.ts`.
 *
 * @module __tests__/lib/identity/signup-guard.test
 */

import { randomBytes } from 'crypto';

import { identityValue } from '@trading-alerts/types/user-ban';
import { parseKeyring } from '@trading-alerts/types/user-ban-server';

const mockConfig = new Map<string, string>();
const mockRows: Array<Record<string, unknown>> = [];
const mockEvents: Array<Record<string, unknown>> = [];
const mockAllowances: Array<{ emailHash: string; expiresAt: Date }> = [];
const mockBlockedQuery = jest.fn();
const mockUpdateMany = jest.fn();
let mockKill: number | Error = 0;
let mockCookies: Record<string, string> = {};
let mockHeaders: Record<string, string> = {};
let mockNoRequest = false;

jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    systemConfig: {
      findMany: async () =>
        [...mockConfig].map(([key, value]) => ({ key, value })),
    },
    blockedIdentity: {
      findMany: async (args: { where: { valueHash: { in: string[] } } }) => {
        mockBlockedQuery(args);
        return mockRows.filter((row) =>
          args.where.valueHash.in.includes(row['valueHash'] as string)
        );
      },
    },
    signupAllowance: {
      findFirst: async (args: {
        where: { emailHash: { in: string[] }; expiresAt: { gt: Date } };
      }) =>
        mockAllowances.find(
          (row) =>
            args.where.emailHash.in.includes(row.emailHash) &&
            row.expiresAt > args.where.expiresAt.gt
        ) ?? null,
    },
    signupBlockEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        mockEvents.push(data);
      },
      updateMany: (...args: unknown[]) => mockUpdateMany(...args),
    },
  },
}));

jest.mock('@/lib/redis/client', () => ({
  getRedisClient: () => ({
    exists: async () => {
      if (mockKill instanceof Error) throw mockKill;
      return mockKill;
    },
  }),
}));

jest.mock('next/headers', () => ({
  cookies: async () => {
    if (mockNoRequest) throw new Error('outside a request');
    return {
      get: (name: string) =>
        name in mockCookies ? { value: mockCookies[name] } : undefined,
    };
  },
  headers: async () => {
    if (mockNoRequest) throw new Error('outside a request');
    return new Headers(mockHeaders);
  },
}));

import {
  guardOAuthSignup,
  linkSignupEvent,
  signupBrowserHeaders,
} from '@/lib/identity/signup-guard';

const KEYRING = JSON.stringify({
  active: 'k1',
  keys: { k1: randomBytes(32).toString('base64') },
});
const ring = () => parseKeyring({ UB_KEYRING: KEYRING });
const hashOf = (value: string) => ring().hmacIdentifier(value).hash;

const CHROME_ON_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/130.0 Safari/537.36';

const block = (kind: string, value: string) => ({
  caseId: 'case-1',
  kind,
  valueHash: hashOf(value),
  osFamily: 'windows',
  browser: 'chrome',
  shared: false,
  createdAt: new Date(),
  expiresAt: null,
  revokedAt: null,
});

const signup = {
  provider: 'google',
  providerAccountId: '1001',
  email: 'new@example.com',
};

beforeEach(() => {
  process.env['UB_KEYRING'] = KEYRING;
  mockConfig.clear();
  mockConfig.set('user_ban.signup_guard', 'enforce');
  mockRows.length = 0;
  mockEvents.length = 0;
  mockAllowances.length = 0;
  mockBlockedQuery.mockClear();
  mockUpdateMany.mockReset().mockResolvedValue({ count: 1 });
  mockKill = 0;
  mockCookies = {};
  mockHeaders = { 'user-agent': CHROME_ON_WINDOWS };
  mockNoRequest = false;
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

afterAll(() => {
  delete process.env['UB_KEYRING'];
});

describe('first social sign-in', () => {
  it('is let through, unread, while the guard is off', async () => {
    mockConfig.clear();
    mockRows.push(
      block('OAUTH_SUBJECT', identityValue('social', 'google:1001'))
    );

    await expect(guardOAuthSignup(signup)).resolves.toEqual({
      refused: false,
    });
    expect(mockBlockedQuery).not.toHaveBeenCalled();
    expect(mockEvents).toEqual([]);
  });

  it('is refused for a blocked provider account', async () => {
    mockRows.push(
      block('OAUTH_SUBJECT', identityValue('social', 'google:1001'))
    );

    const verdict = await guardOAuthSignup(signup);

    expect(verdict).toEqual({ refused: true, ref: mockEvents[0]!['ref'] });
    expect(mockEvents[0]).toMatchObject({
      provider: 'google',
      decision: 'BLOCK',
    });
    expect(mockBlockedQuery.mock.calls[0]![0].where).toMatchObject({
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }],
    });
  });

  // UB-5c
  it('goes through for an address an admin allowed, until that ends', async () => {
    mockRows.push(
      block('OAUTH_SUBJECT', identityValue('social', 'google:1001'))
    );
    const emailHash = hashOf(identityValue('email', signup.email));
    mockAllowances.push({
      emailHash,
      expiresAt: new Date(Date.now() + 60_000),
    });

    const verdict = await guardOAuthSignup(signup);

    expect(verdict).toEqual({
      refused: false,
      eventRef: mockEvents[0]!['ref'],
    });
    expect(mockEvents[0]).toMatchObject({ status: 'ALLOWED' });

    mockAllowances[0]!.expiresAt = new Date(Date.now() - 1);
    expect((await guardOAuthSignup(signup)).refused).toBe(true);
  });

  it('reads the device cookies, the browser and a trusted address', async () => {
    const digest = 'b'.repeat(64);
    mockCookies = { dt_fp: ring().signCookieValue(digest) };
    mockHeaders = {
      'user-agent': CHROME_ON_WINDOWS,
      'x-vercel-forwarded-for': '203.0.113.9',
    };
    mockRows.push(
      block('DEVICE_FP', identityValue('fp', digest)),
      block('IP', identityValue('ip', '203.0.113.9'))
    );

    const verdict = await guardOAuthSignup(signup);

    expect(verdict.refused).toBe(true);
    // fingerprint on the same OS 85, address with OS and browser 40
    expect(mockEvents[0]!['score']).toBe(125);
  });

  it('is not refused while the kill switch is set or unreadable', async () => {
    mockRows.push(
      block('OAUTH_SUBJECT', identityValue('social', 'google:1001'))
    );

    mockKill = 1;
    expect((await guardOAuthSignup(signup)).refused).toBe(false);
    mockKill = new Error('down');
    expect((await guardOAuthSignup(signup)).refused).toBe(false);
  });

  it('is let through when there is no request to read', async () => {
    mockNoRequest = true;
    mockRows.push(
      block('OAUTH_SUBJECT', identityValue('social', 'google:1001'))
    );

    // Nothing of the browser is known, but the provider account still is.
    expect((await guardOAuthSignup(signup)).refused).toBe(true);
  });

  it('lets the sign-in on when the account cannot be linked to its record', async () => {
    mockUpdateMany.mockRejectedValue(new Error('down'));

    await expect(linkSignupEvent('SB-ABC123', 'u1')).resolves.toBeUndefined();
  });

  it('names the new account on its record', async () => {
    await linkSignupEvent('SB-ABC123', 'u1');

    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { ref: 'SB-ABC123' },
      data: { userId: 'u1' },
    });
  });
});

describe('what the e-mail sign-up route forwards', () => {
  it('sends the two signed cookies, the families and a trusted address', async () => {
    mockCookies = { dt_did: 'signed-did', dt_fp: 'signed-fp' };
    mockHeaders = {
      'user-agent': CHROME_ON_WINDOWS,
      'x-vercel-forwarded-for': '203.0.113.9',
    };

    await expect(signupBrowserHeaders()).resolves.toEqual({
      'x-dt-device': 'signed-did',
      'x-dt-digest': 'signed-fp',
      'x-dt-client-ip': '203.0.113.9',
      'x-dt-os': 'windows',
      'x-dt-browser': 'chrome',
    });
  });

  it('sends no address the platform does not vouch for, and no empty header', async () => {
    mockHeaders = { 'x-vercel-forwarded-for': '10.0.0.1' };

    await expect(signupBrowserHeaders()).resolves.toEqual({});
  });

  // A cookie is untrusted input. A value that is not fit for a header must not fail the sign-up
  // call.
  it('leaves out a cookie that is not fit to be a header', async () => {
    mockCookies = { dt_did: 'bad\r\nvalue', dt_fp: 'x'.repeat(300) };
    mockHeaders = {};

    await expect(signupBrowserHeaders()).resolves.toEqual({});
  });

  it('sends nothing when there is no request to read', async () => {
    mockNoRequest = true;

    await expect(signupBrowserHeaders()).resolves.toEqual({});
  });
});
