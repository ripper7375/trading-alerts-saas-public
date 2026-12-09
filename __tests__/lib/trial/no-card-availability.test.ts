/**
 * @jest-environment node
 */

/**
 * WP-B1b: whether this visitor may be offered the no-card trial. Every rule is
 * decided on the server from the platform's country header, the feature flag,
 * the LINE channel and the account itself. Nothing a client sends counts, and
 * the answer is a plain yes or no (the caller never says why, so the endpoint
 * cannot be used to probe the rules).
 */

const mockUserFindUnique = jest.fn();
const mockSubscriptionFindUnique = jest.fn();
const mockTrialGrantFindUnique = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    subscription: {
      findUnique: (...a: unknown[]) => mockSubscriptionFindUnique(...a),
    },
    trialGrant: {
      findUnique: (...a: unknown[]) => mockTrialGrantFindUnique(...a),
    },
  },
}));

import { isNoCardTrialAvailable } from '@/lib/trial/no-card-availability';

const ENV = {
  TH_TRANSFER_ENABLED: 'true',
  LINE_LOGIN_CHANNEL_ID: '1234567890',
  LINE_LOGIN_CHANNEL_SECRET: 'channel-secret',
  NEXT_PUBLIC_APP_URL: 'https://app.example.com',
  TRIAL_IDENTITY_HMAC_KEY: 'k'.repeat(40),
};
const THAI = new Headers({ 'x-vercel-ip-country': 'TH' });

const ELIGIBLE_USER = {
  role: 'USER',
  tier: 'FREE',
  isActive: true,
  deletedAt: null,
  emailVerified: new Date('2026-01-01T00:00:00.000Z'),
  hasUsedFreeTrial: false,
  hasUsedStripeTrial: false,
};

const ask = (
  patch: Partial<{
    headers: Headers;
    env: Record<string, string | undefined>;
  }> = {}
) =>
  isNoCardTrialAvailable({
    userId: 'user-1',
    headers: patch.headers ?? THAI,
    env: patch.env ?? ENV,
  });

beforeEach(() => {
  jest.clearAllMocks();
  mockUserFindUnique.mockResolvedValue(ELIGIBLE_USER);
  mockSubscriptionFindUnique.mockResolvedValue(null);
  mockTrialGrantFindUnique.mockResolvedValue(null);
});

describe('isNoCardTrialAvailable', () => {
  it('is yes for an eligible account in Thailand with everything configured', async () => {
    await expect(ask()).resolves.toBe(true);
  });

  it('is no when the flag is off, and reads nothing from the database', async () => {
    await expect(
      ask({ env: { ...ENV, TH_TRANSFER_ENABLED: 'false' } })
    ).resolves.toBe(false);
    expect(mockUserFindUnique).not.toHaveBeenCalled();
  });

  it.each([
    ['outside Thailand', new Headers({ 'x-vercel-ip-country': 'MY' })],
    ['no country header', new Headers()],
    [
      'a spoofed header',
      new Headers({ 'cf-ipcountry': 'TH', 'x-country-code': 'TH' }),
    ],
  ])('is no %s', async (_label, headers) => {
    await expect(ask({ headers })).resolves.toBe(false);
    expect(mockUserFindUnique).not.toHaveBeenCalled();
  });

  it.each([
    'LINE_LOGIN_CHANNEL_ID',
    'LINE_LOGIN_CHANNEL_SECRET',
    'NEXT_PUBLIC_APP_URL',
    'TRIAL_IDENTITY_HMAC_KEY',
  ])('is no when %s is not configured', async (name) => {
    await expect(ask({ env: { ...ENV, [name]: undefined } })).resolves.toBe(
      false
    );
  });

  it('is no when the HMAC key is too short', async () => {
    await expect(
      ask({ env: { ...ENV, TRIAL_IDENTITY_HMAC_KEY: 'short' } })
    ).resolves.toBe(false);
  });

  it.each([
    ['a PRO account', { tier: 'PRO' }],
    ['an admin', { role: 'ADMIN' }],
    ['an inactive account', { isActive: false }],
    ['a deleted account', { deletedAt: new Date() }],
    ['an unverified e-mail', { emailVerified: null }],
    ['a used free trial', { hasUsedFreeTrial: true }],
    ['a used card trial (X1)', { hasUsedStripeTrial: true }],
  ])('is no for %s', async (_label, patch) => {
    mockUserFindUnique.mockResolvedValue({ ...ELIGIBLE_USER, ...patch });
    await expect(ask()).resolves.toBe(false);
  });

  it('is no for an unknown user', async () => {
    mockUserFindUnique.mockResolvedValue(null);
    await expect(ask()).resolves.toBe(false);
  });

  it('is no when a Subscription row exists', async () => {
    mockSubscriptionFindUnique.mockResolvedValue({ id: 'sub-1' });
    await expect(ask()).resolves.toBe(false);
  });

  it('is no when a TrialGrant already exists', async () => {
    mockTrialGrantFindUnique.mockResolvedValue({ id: 'tg-1' });
    await expect(ask()).resolves.toBe(false);
  });
});
