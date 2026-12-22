/**
 * @jest-environment node
 */

/**
 * View Bonus v2 M3: the YouTube connection. Pins the dedicated key (fail closed, never another
 * secret), the single-use CSRF state bound to one reseller, the token wipe on disconnect and the
 * removal of API figures, and the daily cleanup. Prisma, Redis and Google are fakes.
 */

jest.mock('server-only', () => ({}));

const mockConnection = {
  findUnique: jest.fn(),
  findMany: jest.fn(),
  upsert: jest.fn(),
  updateMany: jest.fn(),
};
const mockReview = { updateMany: jest.fn(), findMany: jest.fn() };
const mockContract = { findMany: jest.fn() };
const mockClaim = { count: jest.fn() };
const mockVideo = { findMany: jest.fn() };
const mockUser = { findUnique: jest.fn() };
const mockAudit = { create: jest.fn() };
// getters: the factory runs before the `const` mocks above are initialized
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    get resellerPlatformConnection() {
      return mockConnection;
    },
    get resellerBonusAiReview() {
      return mockReview;
    },
    get resellerContract() {
      return mockContract;
    },
    get resellerViewBonusClaim() {
      return mockClaim;
    },
    get resellerVideoSubmission() {
      return mockVideo;
    },
    get user() {
      return mockUser;
    },
    get resellerAuditLog() {
      return mockAudit;
    },
  },
}));

const mockStore = new Map<string, string>();
const mockSet = jest.fn(
  async (key: string, value: string, ..._rest: unknown[]) => {
    mockStore.set(key, value);
    return 'OK';
  }
);
jest.mock('@/lib/redis/client', () => ({
  getRedisClient: () => ({
    set: mockSet,
    multi: () => {
      const ops: Array<() => [null, unknown]> = [];
      const chain = {
        get: (key: string) => {
          ops.push(() => [null, mockStore.get(key) ?? null]);
          return chain;
        },
        del: (key: string) => {
          ops.push(() => [null, mockStore.delete(key) ? 1 : 0]);
          return chain;
        },
        exec: async () => ops.map((run) => run()),
      };
      return chain;
    },
  }),
}));

const mockRevoke = jest.fn();
const mockRefresh = jest.fn();
const mockExchange = jest.fn();
const mockChannel = jest.fn();
jest.mock('@/lib/reseller/youtube-api', () => {
  const actual = jest.requireActual('@/lib/reseller/youtube-api');
  return {
    ...actual,
    revokeToken: (...a: unknown[]) => mockRevoke(...a),
    refreshAccessToken: (...a: unknown[]) => mockRefresh(...a),
    exchangeAuthorizationCode: (...a: unknown[]) => mockExchange(...a),
    fetchOwnChannel: (...a: unknown[]) => mockChannel(...a),
  };
});

import { YouTubeApiError } from '@/lib/reseller/youtube-api';
import {
  YouTubeConfigError,
  decryptYouTubeToken,
  encryptYouTubeToken,
  isYouTubeApiEnabled,
  youtubeOAuthConfig,
} from '@/lib/reseller/youtube-config';
import {
  completeYouTubeConnect,
  consumeOAuthState,
  disconnectYouTube,
  getYouTubeStatus,
  maintainYouTubeConnections,
  startYouTubeConnect,
} from '@/lib/reseller/youtube-connection-ops';

const KEY = 'a'.repeat(64);
const NOW = new Date('2026-12-22T00:00:00.000Z');
const DAY = 86_400_000;

function env(over: Record<string, string | undefined> = {}) {
  const values: Record<string, string | undefined> = {
    RESELLER_YOUTUBE_API_ENABLED: 'true',
    YOUTUBE_OAUTH_CLIENT_ID: 'yt-client',
    YOUTUBE_OAUTH_CLIENT_SECRET: 'yt-secret',
    YOUTUBE_OAUTH_REDIRECT_URI: 'https://example.test/callback',
    YOUTUBE_OAUTH_ENCRYPTION_KEY: KEY,
    GOOGLE_CLIENT_ID: 'login-client',
    GOOGLE_CLIENT_SECRET: 'login-secret',
    PAYMENT_DETAILS_ENCRYPTION_KEY: 'b'.repeat(64),
    ...over,
  };
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.clear();
  env();
  mockConnection.updateMany.mockResolvedValue({ count: 1 });
  mockConnection.findMany.mockResolvedValue([]);
  mockReview.updateMany.mockResolvedValue({ count: 0 });
  mockReview.findMany.mockResolvedValue([]);
  mockRevoke.mockResolvedValue(true);
});

describe('the switch and the dedicated key', () => {
  it('is on only for the exact value true', () => {
    for (const value of [undefined, '', 'TRUE', '1', 'false']) {
      env({ RESELLER_YOUTUBE_API_ENABLED: value });
      expect(isYouTubeApiEnabled()).toBe(false);
    }
    env();
    expect(isYouTubeApiEnabled()).toBe(true);
  });

  it('round-trips a token under its own key with a fresh IV each time', () => {
    const first = encryptYouTubeToken('1//refresh-token');
    const second = encryptYouTubeToken('1//refresh-token');
    expect(first).not.toContain('refresh-token');
    expect(first).not.toBe(second);
    expect(decryptYouTubeToken(first)).toBe('1//refresh-token');
  });

  it('refuses a tampered value and another key', () => {
    const stored = encryptYouTubeToken('t');
    const flipped = stored.endsWith('0') ? '1' : '0';
    expect(() =>
      decryptYouTubeToken(`${stored.slice(0, -1)}${flipped}`)
    ).toThrow();
    env({ YOUTUBE_OAUTH_ENCRYPTION_KEY: 'c'.repeat(64) });
    expect(() => decryptYouTubeToken(stored)).toThrow();
  });

  it.each([
    ['a missing key', { YOUTUBE_OAUTH_ENCRYPTION_KEY: undefined }],
    ['a short key', { YOUTUBE_OAUTH_ENCRYPTION_KEY: 'ab' }],
    [
      "the payment-details key (money-service's)",
      { YOUTUBE_OAUTH_ENCRYPTION_KEY: 'b'.repeat(64) },
    ],
    ['a missing client secret', { YOUTUBE_OAUTH_CLIENT_SECRET: undefined }],
    [
      'the customer sign-in client',
      { YOUTUBE_OAUTH_CLIENT_ID: 'login-client' },
    ],
    ['a missing redirect URI', { YOUTUBE_OAUTH_REDIRECT_URI: undefined }],
  ])('fails closed on %s', (_name, over) => {
    env(over);
    expect(() => youtubeOAuthConfig()).toThrow(YouTubeConfigError);
  });
});

describe('the OAuth state', () => {
  const stateOf = (url: string) => new URL(url).searchParams.get('state')!;

  it('asks Google for offline, consented, read-only access', async () => {
    const url = new URL(await startYouTubeConnect('r1'));
    expect(url.origin + url.pathname).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth'
    );
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('client_id')).toBe('yt-client');
    expect(url.searchParams.get('scope')!.split(' ').sort()).toEqual([
      'https://www.googleapis.com/auth/youtube.readonly',
      'https://www.googleapis.com/auth/yt-analytics.readonly',
    ]);
    expect(url.toString()).not.toContain('monetary');
    expect(mockSet).toHaveBeenCalledWith(
      expect.stringContaining(stateOf(url.toString())),
      'r1',
      'EX',
      600
    );
  });

  it('is consumed once: a replay is refused', async () => {
    const state = stateOf(await startYouTubeConnect('r1'));
    await expect(consumeOAuthState(state, 'r1')).resolves.toBe(true);
    await expect(consumeOAuthState(state, 'r1')).resolves.toBe(false);
  });

  it('refuses another reseller, and burns the state doing so', async () => {
    const state = stateOf(await startYouTubeConnect('r1'));
    await expect(consumeOAuthState(state, 'r2')).resolves.toBe(false);
    await expect(consumeOAuthState(state, 'r1')).resolves.toBe(false);
  });

  it('refuses an unknown or malformed state', async () => {
    await expect(consumeOAuthState('x'.repeat(43), 'r1')).resolves.toBe(false);
    await expect(consumeOAuthState('', 'r1')).resolves.toBe(false);
  });
});

describe('connect', () => {
  it('stores the channel and the encrypted refresh token only', async () => {
    mockExchange.mockResolvedValue({
      accessToken: 'access',
      refreshToken: '1//plain',
      scopes: 'a b',
    });
    mockChannel.mockResolvedValue({ id: 'UC1', title: 'My channel' });
    mockConnection.findUnique.mockResolvedValue(null);

    await completeYouTubeConnect('r1', 'code', null);

    const { create } = mockConnection.upsert.mock.calls[0][0];
    expect(create).toMatchObject({
      resellerId: 'r1',
      platform: 'YOUTUBE_SHORTS',
      externalChannelId: 'UC1',
      externalChannelTitle: 'My channel',
      scopes: 'a b',
    });
    expect(create.refreshTokenEncrypted).not.toContain('1//plain');
    expect(decryptYouTubeToken(create.refreshTokenEncrypted)).toBe('1//plain');
    // the audit log is append-only for years: no token and no YouTube data in it
    const audit = JSON.stringify(mockAudit.create.mock.calls);
    expect(audit).not.toContain('plain');
    expect(audit).not.toContain('UC1');
    expect(audit).not.toContain('My channel');
  });

  it('stores nothing, and revokes, when the account has no channel', async () => {
    mockExchange.mockResolvedValue({
      accessToken: 'access',
      refreshToken: '1//plain',
      scopes: 'a b',
    });
    mockChannel.mockResolvedValue(null);
    await expect(completeYouTubeConnect('r1', 'code', null)).rejects.toThrow(
      YouTubeApiError
    );
    expect(mockConnection.upsert).not.toHaveBeenCalled();
    expect(mockRevoke).toHaveBeenCalledWith('1//plain');
  });
});

describe('disconnect', () => {
  const live = () => ({
    id: 'c1',
    refreshTokenEncrypted: encryptYouTubeToken('1//plain'),
    revokedAt: null,
  });

  it('revokes at Google, wipes the token and sets revokedAt', async () => {
    mockConnection.findUnique.mockResolvedValue(live());
    await disconnectYouTube(
      'r1',
      { actorId: 'u1', actorRole: 'RESELLER' },
      NOW
    );
    expect(mockRevoke).toHaveBeenCalledWith('1//plain');
    expect(mockConnection.updateMany).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: {
        refreshTokenEncrypted: null,
        revokedAt: NOW,
        // the channel is YouTube data too: it goes with the authorization
        externalChannelId: '',
        externalChannelTitle: null,
      },
    });
  });

  it('wipes even when Google cannot be reached', async () => {
    mockConnection.findUnique.mockResolvedValue(live());
    mockRevoke.mockRejectedValue(new Error('down'));
    await disconnectYouTube(
      'r1',
      { actorId: 'u1', actorRole: 'RESELLER' },
      NOW
    );
    expect(mockConnection.updateMany).toHaveBeenCalled();
  });

  it('removes the API figures of every claim and unverifies the open ones', async () => {
    mockConnection.findUnique.mockResolvedValue(live());
    await disconnectYouTube(
      'r1',
      { actorId: 'u1', actorRole: 'RESELLER' },
      NOW
    );

    const calls = mockReview.updateMany.mock.calls.map((c) => c[0]);
    const open = { in: ['SUBMITTED', 'UNDER_REVIEW'] };
    // a GREEN that the API backed is no longer GREEN
    expect(calls).toContainEqual({
      where: {
        claim: { resellerId: 'r1', status: open },
        apiStatus: 'VERIFIED',
        triageLane: 'GREEN',
      },
      data: { triageLane: 'AMBER' },
    });
    expect(calls).toContainEqual({
      where: {
        claim: { resellerId: 'r1', status: open },
        apiStatus: { in: ['VERIFIED', 'PENDING_DATA', 'FAILED'] },
      },
      data: {
        apiStatus: 'SKIPPED',
        apiErrorCode: 'DISCONNECTED',
        apiVerifiedAt: null,
        verificationSource: 'VIDEO_AI',
      },
    });
    expect(calls).toContainEqual({
      where: { claim: { resellerId: 'r1' } },
      data: {
        apiVideoId: null,
        apiPublishedAt: null,
        apiOrganicViews: null,
        apiTargetGeoSharePct: null,
        apiPaidViewsDetected: null,
      },
    });
  });
});

describe('status for the dashboard', () => {
  it('says nothing but enabled when the feature is off', async () => {
    env({ RESELLER_YOUTUBE_API_ENABLED: undefined });
    await expect(getYouTubeStatus('r1')).resolves.toEqual({ enabled: false });
    expect(mockConnection.findUnique).not.toHaveBeenCalled();
  });

  it('shows the channel title and no token', async () => {
    mockConnection.findUnique.mockResolvedValue({
      externalChannelTitle: 'My channel',
      connectedAt: NOW,
      revokedAt: null,
      refreshTokenEncrypted: 'v1:secret',
    });
    const status = await getYouTubeStatus('r1');
    expect(status).toEqual({
      enabled: true,
      connected: true,
      channelTitle: 'My channel',
    });
    expect(JSON.stringify(status)).not.toContain('secret');
  });
});

describe('daily maintenance', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: 'c1',
    resellerId: 'r1',
    updatedAt: new Date(NOW.getTime() - DAY),
    refreshTokenEncrypted: encryptYouTubeToken('1//plain'),
    reseller: { userId: 'u1', status: 'ACTIVE' },
    ...over,
  });
  const ownerOk = () =>
    mockUser.findUnique.mockResolvedValue({ deletedAt: null, isActive: true });

  beforeEach(() => {
    ownerOk();
    mockContract.findMany.mockResolvedValue([{ status: 'ACTIVE' }]);
    mockClaim.count.mockResolvedValue(0);
    mockVideo.findMany.mockResolvedValue([]);
    mockConnection.findUnique.mockImplementation(async () => ({
      id: 'c1',
      refreshTokenEncrypted: null,
      revokedAt: null,
    }));
  });

  const run = async (connection: unknown) => {
    mockConnection.findMany.mockResolvedValue([connection]);
    return maintainYouTubeConnections(NOW);
  };

  it.each([
    [
      'a terminated reseller',
      () => row({ reseller: { userId: 'u1', status: 'TERMINATED' } }),
      () => undefined,
    ],
    [
      'a breach termination with nothing live',
      () => row(),
      () =>
        mockContract.findMany.mockResolvedValue([
          { status: 'TERMINATED_BREACH' },
        ]),
    ],
    [
      'a deleted account',
      () => row(),
      () =>
        mockUser.findUnique.mockResolvedValue({
          deletedAt: NOW,
          isActive: false,
        }),
    ],
    [
      'an ended contract with nothing left to claim',
      () => row(),
      () =>
        mockContract.findMany.mockResolvedValue([
          { status: 'TERMINATED_CONVENIENCE' },
        ]),
    ],
  ])('wipes the token of %s', async (_name, make, arrange) => {
    arrange();
    const result = await run(make());
    expect(result.disconnected).toBe(1);
    expect(mockConnection.updateMany).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: {
        refreshTokenEncrypted: null,
        revokedAt: NOW,
        // the channel is YouTube data too: it goes with the authorization
        externalChannelId: '',
        externalChannelTitle: null,
      },
    });
  });

  it('keeps the token while an ended contract still has a video that may be claimed', async () => {
    mockContract.findMany.mockResolvedValue([{ status: 'EXPIRED' }]);
    mockVideo.findMany.mockResolvedValue([
      {
        publishedAt: new Date(NOW.getTime() - 10 * DAY),
        contract: { viewBonusWindowDays: 30, viewBonusGraceDays: 7 },
      },
    ]);
    const result = await run(row());
    expect(result.disconnected).toBe(0);
  });

  it('keeps a live partner and does not call Google within 25 days', async () => {
    const result = await run(row());
    expect(result).toMatchObject({ disconnected: 0, verified: 0 });
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it('re-verifies the authorization after 25 days and wipes a revoked one', async () => {
    mockRefresh.mockRejectedValue(new YouTubeApiError('INVALID_GRANT'));
    const result = await run(
      row({ updatedAt: new Date(NOW.getTime() - 26 * DAY) })
    );
    expect(result.disconnected).toBe(1);
  });

  it('keeps the token when the re-verification merely fails to connect', async () => {
    mockRefresh.mockRejectedValue(new YouTubeApiError('NETWORK'));
    const result = await run(
      row({ updatedAt: new Date(NOW.getTime() - 26 * DAY) })
    );
    expect(result).toMatchObject({ disconnected: 0, failed: 1 });
  });

  it('drops API figures of decided claims 30 days after they were verified', async () => {
    await run(row());
    expect(mockReview.updateMany).toHaveBeenCalledWith({
      where: {
        apiVerifiedAt: { lte: new Date(NOW.getTime() - 30 * DAY) },
        claim: { status: { in: ['APPROVED', 'PAID', 'REJECTED'] } },
      },
      data: {
        apiVideoId: null,
        apiPublishedAt: null,
        apiOrganicViews: null,
        apiTargetGeoSharePct: null,
        apiPaidViewsDetected: null,
      },
    });
  });
});
