/**
 * @jest-environment node
 */

/**
 * View Bonus v2 M3: the YouTube Data + Analytics client. No network: `fetch` is a fake that records
 * every URL. Pins the two separate `reports.query` calls, the window-bound `endDate`, the
 * ADVERTISING exclusion, the ownership check and the 48 h latency wait.
 */

jest.mock('server-only', () => ({}));

import {
  YouTubeApiError,
  exchangeAuthorizationCode,
  fetchOwnChannel,
  pacificDate,
  refreshAccessToken,
  reportWindow,
  verifyYouTubeVideo,
  youtubeVideoIdOf,
  type YouTubeVerifyInput,
} from '@/lib/reseller/youtube-api';

const DAY = 86_400_000;
const PUBLISHED = new Date('2026-11-01T18:00:00.000Z');
const WINDOW_END = new Date(PUBLISHED.getTime() + 30 * DAY);
const VIDEO_ID = 'dQw4w9WgXcQ';
const CONFIG = {
  clientId: 'yt-client-id',
  clientSecret: 'yt-client-secret',
  redirectUri:
    'https://example.test/api/reseller/integrations/youtube/callback',
};

interface Scenario {
  video?: Record<string, unknown> | null;
  traffic?: Array<[string, number]>;
  countries?: Array<[string, number]>;
}

function videoResource(over: Record<string, unknown> = {}) {
  return {
    id: VIDEO_ID,
    snippet: { channelId: 'UC_mine', publishedAt: PUBLISHED.toISOString() },
    statistics: { viewCount: '10000' },
    status: { privacyStatus: 'public' },
    ...over,
  };
}

function fakeFetch(scenario: Scenario) {
  const calls: URL[] = [];
  const fetchImpl = jest.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    calls.push(url);
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200 });
    if (url.pathname.endsWith('/videos')) {
      const video =
        scenario.video === undefined ? videoResource() : scenario.video;
      return json({ items: video ? [video] : [] });
    }
    const dimension = url.searchParams.get('dimensions');
    const rows =
      dimension === 'country'
        ? (scenario.countries ?? [
            ['TH', 7000],
            ['US', 2000],
          ])
        : (scenario.traffic ?? [
            ['SHORTS', 8000],
            ['YT_SEARCH', 1000],
          ]);
    return json({
      columnHeaders: [{ name: dimension }, { name: 'views' }],
      rows,
    });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls };
}

const input = (over: Partial<YouTubeVerifyInput> = {}): YouTubeVerifyInput => ({
  accessToken: 'access-token',
  videoId: VIDEO_ID,
  channelId: 'UC_mine',
  publishedAt: PUBLISHED,
  windowDays: 30,
  eligibleCountries: ['TH'],
  now: new Date(WINDOW_END.getTime() + 49 * 3_600_000),
  pendingSince: WINDOW_END,
  ...over,
});

const reportCalls = (calls: URL[]) =>
  calls.filter((u) => u.hostname === 'youtubeanalytics.googleapis.com');

describe('youtubeVideoIdOf', () => {
  it.each([
    [`https://www.youtube.com/shorts/${VIDEO_ID}`, VIDEO_ID],
    [`https://youtu.be/${VIDEO_ID}?si=abc`, VIDEO_ID],
    [`https://m.youtube.com/watch?v=${VIDEO_ID}&t=2`, VIDEO_ID],
    ['https://www.tiktok.com/@a/video/123', null],
    ['https://www.youtube.com/@channel', null],
    ['', null],
  ])('%s -> %s', (url, expected) => {
    expect(youtubeVideoIdOf(url)).toBe(expected);
  });
});

describe('report dates', () => {
  it('uses the Pacific calendar day, never later than the UTC day', () => {
    expect(pacificDate(new Date('2026-12-01T03:00:00.000Z'))).toBe(
      '2026-11-30'
    );
    expect(pacificDate(new Date('2026-12-01T18:00:00.000Z'))).toBe(
      '2026-12-01'
    );
  });

  it('ends exactly at publishedAt + window days, with no grace days', () => {
    const window = reportWindow(PUBLISHED, 30);
    expect(window.windowEndsAt).toEqual(WINDOW_END);
    expect(window.startDate).toBe('2026-11-01');
    expect(window.endDate).toBe('2026-12-01');
    expect(window.readyAt.getTime()).toBe(WINDOW_END.getTime() + 2 * DAY);
  });
});

describe('verifyYouTubeVideo', () => {
  it('issues exactly two reports.query calls, one per dimension, both filtered to the video and ending at the window end', async () => {
    const { fetchImpl, calls } = fakeFetch({});
    await verifyYouTubeVideo(input(), { fetch: fetchImpl });

    const reports = reportCalls(calls);
    expect(reports).toHaveLength(2);
    expect(reports.map((u) => u.searchParams.get('dimensions')).sort()).toEqual(
      ['country', 'insightTrafficSourceType']
    );
    for (const url of reports) {
      expect(url.searchParams.get('ids')).toBe('channel==MINE');
      expect(url.searchParams.get('filters')).toBe(`video==${VIDEO_ID}`);
      expect(url.searchParams.get('metrics')).toBe('views');
      expect(url.searchParams.get('startDate')).toBe('2026-11-01');
      expect(url.searchParams.get('endDate')).toBe('2026-12-01');
    }
  });

  it('keeps the same endDate however late the claim is checked (grace days are never counted)', async () => {
    const { fetchImpl, calls } = fakeFetch({});
    await verifyYouTubeVideo(
      input({ now: new Date(WINDOW_END.getTime() + 40 * DAY) }),
      { fetch: fetchImpl }
    );
    for (const url of reportCalls(calls)) {
      expect(url.searchParams.get('endDate')).toBe('2026-12-01');
    }
  });

  it('verifies: organic views exclude ADVERTISING only, the share is computed here', async () => {
    const { fetchImpl } = fakeFetch({
      traffic: [
        ['SHORTS', 8000],
        ['PROMOTED', 500], // an unpaid YouTube promotion: it counts
        ['ADVERTISING', 1000],
      ],
      countries: [
        ['TH', 7000],
        ['US', 2500],
      ],
    });
    const result = await verifyYouTubeVideo(input(), { fetch: fetchImpl });
    expect(result).toEqual({
      status: 'VERIFIED',
      videoId: VIDEO_ID,
      publishedAt: PUBLISHED,
      organicViews: 8500,
      paidViewsDetected: true,
      targetGeoSharePct: 73.68, // 7000 / 9500
    });
  });

  it('counts views the country report leaves out as not eligible', async () => {
    // thresholded countries are missing from the report: the share must not be inflated
    const { fetchImpl } = fakeFetch({
      traffic: [['SHORTS', 1000]],
      countries: [['TH', 500]],
    });
    const result = await verifyYouTubeVideo(input(), { fetch: fetchImpl });
    expect(result).toMatchObject({ targetGeoSharePct: 50 });
  });

  it('gives no share when the country report is empty', async () => {
    const { fetchImpl } = fakeFetch({ countries: [] });
    const result = await verifyYouTubeVideo(input(), { fetch: fetchImpl });
    expect(result).toMatchObject({
      status: 'VERIFIED',
      targetGeoSharePct: null,
    });
  });

  it('refuses a video of another channel before asking for any report', async () => {
    const { fetchImpl, calls } = fakeFetch({
      video: videoResource({
        snippet: {
          channelId: 'UC_someone_else',
          publishedAt: PUBLISHED.toISOString(),
        },
      }),
    });
    const result = await verifyYouTubeVideo(input(), { fetch: fetchImpl });
    expect(result).toMatchObject({
      status: 'FAILED',
      errorCode: 'OWNERSHIP_MISMATCH',
    });
    expect(reportCalls(calls)).toHaveLength(0);
  });

  it('fails a video the Data API does not return', async () => {
    const { fetchImpl } = fakeFetch({ video: null });
    const result = await verifyYouTubeVideo(input(), { fetch: fetchImpl });
    expect(result).toMatchObject({
      status: 'FAILED',
      errorCode: 'VIDEO_NOT_FOUND',
    });
  });

  it('waits 48 h after the window end: PENDING_DATA, no report call', async () => {
    const { fetchImpl, calls } = fakeFetch({});
    const result = await verifyYouTubeVideo(
      input({ now: new Date(WINDOW_END.getTime() + 47 * 3_600_000) }),
      { fetch: fetchImpl }
    );
    expect(result).toEqual({
      status: 'PENDING_DATA',
      errorCode: 'AWAITING_LATENCY',
      videoId: VIDEO_ID,
      publishedAt: PUBLISHED,
    });
    expect(reportCalls(calls)).toHaveLength(0);
  });

  it('stays pending while the analytics have no rows yet, then gives up', async () => {
    const soon = fakeFetch({ traffic: [] });
    await expect(
      verifyYouTubeVideo(input(), { fetch: soon.fetchImpl })
    ).resolves.toMatchObject({
      status: 'PENDING_DATA',
      errorCode: 'NO_ANALYTICS_ROWS',
    });

    const late = fakeFetch({ traffic: [] });
    await expect(
      verifyYouTubeVideo(
        input({ now: new Date(WINDOW_END.getTime() + 20 * DAY) }),
        { fetch: late.fetchImpl }
      )
    ).resolves.toMatchObject({
      status: 'FAILED',
      errorCode: 'DATA_UNAVAILABLE',
    });
  });

  it('rejects organic views above the public view count', async () => {
    const { fetchImpl } = fakeFetch({
      video: videoResource({ statistics: { viewCount: '100' } }),
    });
    const result = await verifyYouTubeVideo(input(), { fetch: fetchImpl });
    expect(result).toMatchObject({
      status: 'FAILED',
      errorCode: 'VIEWS_ABOVE_PUBLIC_COUNT',
    });
  });

  it('keeps a provider outage pending, never a failed claim', async () => {
    const fetchImpl = jest.fn(
      async () => new Response('upstream', { status: 503 })
    ) as unknown as typeof fetch;
    const result = await verifyYouTubeVideo(input(), { fetch: fetchImpl });
    expect(result).toMatchObject({
      status: 'PENDING_DATA',
      errorCode: 'PROVIDER_ERROR',
    });
  });
});

describe('tokens', () => {
  const reply = (body: unknown, status = 200) =>
    jest.fn(
      async () => new Response(JSON.stringify(body), { status })
    ) as unknown as typeof fetch;

  const SCOPES =
    'https://www.googleapis.com/auth/yt-analytics.readonly https://www.googleapis.com/auth/youtube.readonly';

  it('exchanges a code for both tokens when both scopes were granted', async () => {
    const fetchImpl = reply({
      access_token: 'a',
      refresh_token: 'r',
      scope: SCOPES,
    });
    await expect(
      exchangeAuthorizationCode(CONFIG, 'code', { fetch: fetchImpl })
    ).resolves.toEqual({
      accessToken: 'a',
      refreshToken: 'r',
      scopes: SCOPES,
    });
  });

  it('refuses a partial consent', async () => {
    const fetchImpl = reply({
      access_token: 'a',
      refresh_token: 'r',
      scope: 'https://www.googleapis.com/auth/youtube.readonly',
    });
    await expect(
      exchangeAuthorizationCode(CONFIG, 'code', { fetch: fetchImpl })
    ).rejects.toMatchObject({ code: 'SCOPES_MISSING' });
  });

  it('reports a revoked grant as INVALID_GRANT and never echoes the token', async () => {
    const fetchImpl = reply({ error: 'invalid_grant' }, 400);
    const failure = await refreshAccessToken(CONFIG, 'secret-refresh-token', {
      fetch: fetchImpl,
    }).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(YouTubeApiError);
    expect(failure).toMatchObject({ code: 'INVALID_GRANT' });
    expect(String((failure as Error).message)).not.toContain(
      'secret-refresh-token'
    );
  });

  it('returns null when the account has no channel', async () => {
    await expect(
      fetchOwnChannel('a', { fetch: reply({ items: [] }) })
    ).resolves.toBeNull();
  });
});
