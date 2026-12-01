/**
 * @jest-environment node
 */

/**
 * GET /api/market-data/ohlcv: candlesticks for /terminal and /free from market_data_v6.
 *
 * The route runs against the real `next/server` and the real validation helper; only the
 * session and the database client are mocked.
 */

import { NextRequest } from 'next/server';

const mockGetServerSession = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: (...args: unknown[]) => mockGetServerSession(...args),
}));
jest.mock('@/lib/auth/auth-options', () => ({
  __esModule: true,
  authOptions: {},
}));

const mockFindMany = jest.fn();
jest.mock('@/lib/db/market-prisma', () => ({
  __esModule: true,
  marketPrisma: {
    marketDataV6: {
      findMany: (...args: unknown[]) => mockFindMany(...args),
    },
  },
}));

import { GET } from '@/app/api/market-data/ohlcv/route';
import { TIMEFRAMES } from '@/lib/tier-config';

interface Row {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface Body {
  success: boolean;
  symbol?: string;
  timeframe?: string;
  ohlcv?: Array<Record<string, number>>;
  metadata?: Record<string, unknown>;
  error?: string;
}

const T0 = 1_795_000_200;

function row(timestamp: number, overrides: Partial<Row> = {}): Row {
  return {
    timestamp,
    open: 2000,
    high: 2005,
    low: 1995,
    close: 2001,
    volume: 120,
    ...overrides,
  };
}

async function call(
  query = ''
): Promise<{ status: number; body: Body; cacheControl: string | null }> {
  const response = await GET(
    new NextRequest(`http://localhost/api/market-data/ohlcv${query}`)
  );
  return {
    status: response.status,
    body: (await response.json()) as Body,
    cacheControl: response.headers.get('cache-control'),
  };
}

function signedIn(tier: string | undefined = 'PRO'): void {
  mockGetServerSession.mockResolvedValue({ user: { id: 'user-1', tier } });
}

function queryArgs(): Record<string, unknown> {
  expect(mockFindMany).toHaveBeenCalledTimes(1);
  return mockFindMany.mock.calls[0]![0] as Record<string, unknown>;
}

let consoleError: jest.SpyInstance;

beforeEach(() => {
  mockGetServerSession.mockReset();
  mockFindMany.mockReset();
  mockFindMany.mockResolvedValue([]);
  signedIn();
  consoleError = jest
    .spyOn(console, 'error')
    .mockImplementation(() => undefined);
});

afterEach(() => consoleError.mockRestore());

describe('GET /api/market-data/ohlcv: authentication', () => {
  it.each([
    ['no session', null],
    ['a session with no user', {}],
    ['a session user with no id', { user: { tier: 'PRO' } }],
    ['an empty user id', { user: { id: '', tier: 'PRO' } }],
  ])(
    'answers 401 for %s and does not read the database',
    async (_, session) => {
      mockGetServerSession.mockResolvedValue(session);

      const { status, body, cacheControl } = await call();

      expect(status).toBe(401);
      expect(body).toEqual({ success: false, error: 'Unauthorized' });
      expect(cacheControl).toBe('private, no-store');
      expect(mockFindMany).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['FREE', 'M5'],
    ['FREE', 'M15'],
    ['PRO', 'M5'],
    ['PRO', 'M15'],
  ])('answers 200 for a %s user on XAUUSD %s', async (tier, timeframe) => {
    signedIn(tier);
    mockFindMany.mockResolvedValue([row(T0)]);

    const { status, body } = await call(`?timeframe=${timeframe}`);

    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.timeframe).toBe(timeframe);
    expect(body.ohlcv).toHaveLength(1);
  });
});

describe('GET /api/market-data/ohlcv: query validation', () => {
  it('defaults to XAUUSD, M5 and 300 bars', async () => {
    const { status, body } = await call();

    expect(status).toBe(200);
    expect(body.symbol).toBe('XAUUSD');
    expect(body.timeframe).toBe('M5');
    expect(queryArgs()).toEqual({
      where: { symbol: 'XAUUSD', timeframe: 'M5' },
      orderBy: { timestamp: 'desc' },
      take: 300,
      select: {
        timestamp: true,
        open: true,
        high: true,
        low: true,
        close: true,
        volume: true,
      },
    });
  });

  it('uppercases symbol and timeframe before the allow-list', async () => {
    const { status, body } = await call('?symbol=xauusd&timeframe=m15');

    expect(status).toBe(200);
    expect(body.symbol).toBe('XAUUSD');
    expect(body.timeframe).toBe('M15');
    expect(queryArgs()['where']).toEqual({
      symbol: 'XAUUSD',
      timeframe: 'M15',
    });
  });

  it.each([
    ['?symbol=EURUSD', 'Unsupported symbol (XAUUSD only)'],
    ['?symbol=', 'Unsupported symbol (XAUUSD only)'],
    ['?timeframe=H2', 'Unsupported timeframe (M5, M15, H1, H4 only)'],
    ['?timeframe=', 'Unsupported timeframe (M5, M15, H1, H4 only)'],
  ])('answers 400 for %s', async (query, error) => {
    const { status, body, cacheControl } = await call(query);

    expect(status).toBe(400);
    expect(body).toEqual({ success: false, error });
    expect(cacheControl).toBe('private, no-store');
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  // The limit rule: a positive whole number is capped at 1000; anything else is the default 300.
  it.each([
    ['1', 1],
    ['50', 50],
    ['1000', 1000],
    ['1001', 1000],
    ['999999999999999999999', 1000],
    ['0', 300],
    ['-5', 300],
    ['2.5', 300],
    ['1e3', 300],
    ['0x10', 300],
    ['12abc', 300],
    ['abc', 300],
    ['Infinity', 300],
    ['', 300],
  ])('limit=%s reads %i bars', async (limit, take) => {
    const { status, body } = await call(`?limit=${limit}`);

    expect(status).toBe(200);
    expect(queryArgs()['take']).toBe(take);
    expect(body.metadata?.['bars_requested']).toBe(take);
  });
});

describe('GET /api/market-data/ohlcv: response', () => {
  it('returns ascending bars with the database timestamps unchanged', async () => {
    // the database answers newest first
    mockFindMany.mockResolvedValue([
      row(T0 + 600, { close: 2003 }),
      row(T0 + 300, { close: 2002 }),
      row(T0),
    ]);

    const { status, body, cacheControl } = await call('?limit=3');

    expect(status).toBe(200);
    expect(cacheControl).toBe('private, no-store');
    expect(body).toEqual({
      success: true,
      symbol: 'XAUUSD',
      timeframe: 'M5',
      ohlcv: [
        {
          time: T0,
          open: 2000,
          high: 2005,
          low: 1995,
          close: 2001,
          volume: 120,
        },
        {
          time: T0 + 300,
          open: 2000,
          high: 2005,
          low: 1995,
          close: 2002,
          volume: 120,
        },
        {
          time: T0 + 600,
          open: 2000,
          high: 2005,
          low: 1995,
          close: 2003,
          volume: 120,
        },
      ],
      metadata: {
        timestamp: T0 + 600,
        bars: 3,
        bars_requested: 3,
        bars_received: 3,
        source: 'database',
      },
    });
  });

  it('answers an empty result with metadata.timestamp null', async () => {
    const { status, body, cacheControl } = await call();

    expect(status).toBe(200);
    expect(cacheControl).toBe('private, no-store');
    expect(body.ohlcv).toEqual([]);
    expect(body.metadata).toEqual({
      timestamp: null,
      bars: 0,
      bars_requested: 300,
      bars_received: 0,
      source: 'database',
    });
  });

  it.each<[string, Partial<Row>]>([
    ['a fractional timestamp', { timestamp: T0 + 300.5 }],
    ['a NaN timestamp', { timestamp: Number.NaN }],
    ['a zero timestamp', { timestamp: 0 }],
    ['a NaN open', { open: Number.NaN }],
    ['an infinite high', { high: Number.POSITIVE_INFINITY }],
    ['a null low', { low: null as unknown as number }],
    ['a text close', { close: '2001' as unknown as number }],
    ['a NaN volume', { volume: Number.NaN }],
    ['a negative volume', { volume: -1 }],
    ['a zero price', { low: 0 }],
    ['negative prices', { open: -2, high: -1, low: -3, close: -2 }],
    ['high below low', { high: 1990 }],
    ['open above high', { open: 2006 }],
    ['open below low', { open: 1994 }],
    ['close above high', { close: 2006 }],
    ['close below low', { close: 1994 }],
  ])('drops a bar with %s', async (_, bad) => {
    mockFindMany.mockResolvedValue([row(T0 + 300, bad), row(T0)]);

    const { status, body } = await call();

    expect(status).toBe(200);
    expect(body.ohlcv?.map((bar) => bar['time'])).toEqual([T0]);
    expect(body.metadata).toMatchObject({
      timestamp: T0,
      bars: 1,
      bars_received: 2,
    });
  });

  it('keeps a flat bar with zero volume', async () => {
    mockFindMany.mockResolvedValue([
      row(T0, { open: 2000, high: 2000, low: 2000, close: 2000, volume: 0 }),
    ]);

    const { body } = await call();

    expect(body.ohlcv).toHaveLength(1);
  });

  it('keeps timestamps strictly ascending when rows are repeated or out of order', async () => {
    mockFindMany.mockResolvedValue([
      row(T0 + 300),
      row(T0 + 600),
      row(T0 + 300),
      row(T0),
    ]);

    const { body } = await call();

    expect(body.ohlcv?.map((bar) => bar['time'])).toEqual([
      T0,
      T0 + 300,
      T0 + 600,
    ]);
    expect(body.metadata).toMatchObject({ bars: 3, bars_received: 4 });
  });

  it('returns only the six candle fields', async () => {
    mockFindMany.mockResolvedValue([{ ...row(T0), cycle_id: 'secret' }]);

    const { body } = await call();

    expect(Object.keys(body.ohlcv![0]!)).toEqual([
      'time',
      'open',
      'high',
      'low',
      'close',
      'volume',
    ]);
  });
});

describe('GET /api/market-data/ohlcv: H1 and H4 built from M15', () => {
  const H = 1_795_996_800; // 2026-11-30 00:00 UTC

  it('answers one H1 bar for four stored M15 bars', async () => {
    signedIn('FREE');
    mockFindMany.mockResolvedValue([
      row(H + 2700, {
        open: 2002,
        high: 2006,
        low: 2000,
        close: 2005,
        volume: 40,
      }),
      row(H + 1800, {
        open: 2008,
        high: 2009,
        low: 2001,
        close: 2002,
        volume: 30,
      }),
      row(H + 900, {
        open: 2004,
        high: 2010,
        low: 2003,
        close: 2008,
        volume: 20,
      }),
      row(H, { open: 2000, high: 2005, low: 1999, close: 2004, volume: 10 }),
    ]);

    const { status, body } = await call('?timeframe=h1&limit=180');

    expect(status).toBe(200);
    expect(queryArgs()).toEqual({
      where: { symbol: 'XAUUSD', timeframe: 'M15' },
      orderBy: { timestamp: 'desc' },
      take: 724,
      select: {
        timestamp: true,
        open: true,
        high: true,
        low: true,
        close: true,
        volume: true,
      },
    });
    expect(body.timeframe).toBe('H1');
    expect(body.ohlcv).toEqual([
      { time: H, open: 2000, high: 2010, low: 1999, close: 2005, volume: 100 },
    ]);
    expect(body.metadata).toEqual({
      timestamp: H,
      bars: 1,
      bars_requested: 180,
      bars_received: 4,
      source: 'database',
    });
  });

  it('leaves an unusable M15 row out of the bar', async () => {
    mockFindMany.mockResolvedValue([row(H + 900, { high: 1 }), row(H)]);

    const { body } = await call('?timeframe=H1');

    expect(body.ohlcv).toEqual([
      { time: H, open: 2000, high: 2005, low: 1995, close: 2001, volume: 120 },
    ]);
  });

  it.each([
    ['M5', '1000', 1000, 1000],
    ['M15', '1001', 1000, 1000],
    ['H1', '', 300, 1204],
    ['H1', '480', 480, 1924],
    ['H1', '1000', 500, 2004],
    ['H4', '', 200, 3216],
    ['H4', '120', 120, 1936],
    ['H4', '1000', 200, 3216],
  ])(
    '%s with limit "%s" asks %i bars and reads %i rows',
    async (timeframe, limit, bars, take) => {
      const { body } = await call(`?timeframe=${timeframe}&limit=${limit}`);

      expect(body.metadata?.['bars_requested']).toBe(bars);
      expect(queryArgs()['take']).toBe(take);
    }
  );

  it('does not widen the timeframes the rest of the app accepts', () => {
    expect([...TIMEFRAMES]).toEqual(['M5', 'M15']);
  });
});

describe('GET /api/market-data/ohlcv: failures', () => {
  it.each([
    [
      'the database',
      () => mockFindMany.mockRejectedValue(new Error('column x of db-host')),
    ],
    [
      'the session',
      () =>
        mockGetServerSession.mockRejectedValue(
          new Error('column x of db-host')
        ),
    ],
  ])(
    'answers 500 without internal details when %s fails',
    async (_, breakIt) => {
      breakIt();

      const { status, body, cacheControl } = await call();

      expect(status).toBe(500);
      expect(body).toEqual({
        success: false,
        error: 'Failed to fetch OHLCV data',
      });
      expect(cacheControl).toBe('private, no-store');
      expect(consoleError).toHaveBeenCalled();
    }
  );
});
