/**
 * @jest-environment node
 */

/**
 * WP-B1b: the no-card trial routes.
 *
 *   GET  /api/trial/no-card               { available } (never a reason)
 *   POST /api/trial/no-card/line/start    sets the signed flow cookie, returns LINE's URL
 *   GET  /api/trial/no-card/line/callback verifies, starts the trial, redirects clean
 *
 * LINE is replaced by mocks; the real flow-cookie signing is used.
 */

const mockGetServerSession = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: (...a: unknown[]) => mockGetServerSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({
  __esModule: true,
  authOptions: {},
}));

const mockAvailable = jest.fn();
jest.mock('@/lib/trial/no-card-availability', () => ({
  __esModule: true,
  isNoCardTrialAvailable: (...a: unknown[]) => mockAvailable(...a),
}));

const mockStart = jest.fn();
jest.mock('@/lib/trial/start-no-card-trial', () => ({
  __esModule: true,
  startNoCardTrial: (...a: unknown[]) => mockStart(...a),
}));

const mockExchange = jest.fn();
const mockVerify = jest.fn();
jest.mock('@/lib/trial/line-login', () => ({
  __esModule: true,
  ...jest.requireActual('@/lib/trial/line-login'),
  exchangeCodeForIdToken: (...a: unknown[]) => mockExchange(...a),
  verifyIdToken: (...a: unknown[]) => mockVerify(...a),
}));

jest.mock('@/lib/logger', () => ({
  __esModule: true,
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { NextRequest } from 'next/server';

import { GET as getAvailability } from '@/app/api/trial/no-card/route';
import { GET as callback } from '@/app/api/trial/no-card/line/callback/route';
import { POST as start } from '@/app/api/trial/no-card/line/start/route';
import { hashIdentity } from '@/lib/trial/identity-hash';
import { newFlow, signFlowCookie } from '@/lib/trial/line-login';

const KEY = 'k'.repeat(40);
const COOKIE = 'trial_line_flow';
const ENV_KEYS = {
  TH_TRANSFER_ENABLED: 'true',
  LINE_LOGIN_CHANNEL_ID: '1234567890',
  LINE_LOGIN_CHANNEL_SECRET: 'channel-secret',
  NEXT_PUBLIC_APP_URL: 'https://app.example.com',
  TRIAL_IDENTITY_HMAC_KEY: KEY,
};
const original: Record<string, string | undefined> = {};

function request(
  url: string,
  init: { method?: string; headers?: Record<string, string> } = {}
): NextRequest {
  return new NextRequest(`https://app.example.com${url}`, {
    method: init.method ?? 'GET',
    headers: { 'x-vercel-ip-country': 'TH', ...init.headers },
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  for (const [name, value] of Object.entries(ENV_KEYS)) {
    original[name] = process.env[name];
    process.env[name] = value;
  }
  mockGetServerSession.mockResolvedValue({ user: { id: 'user-1' } });
  mockAvailable.mockResolvedValue(true);
});

afterEach(() => {
  for (const name of Object.keys(ENV_KEYS)) {
    if (original[name] === undefined) delete process.env[name];
    else process.env[name] = original[name];
  }
});

describe('GET /api/trial/no-card', () => {
  it('answers available: true for an eligible visitor', async () => {
    const response = await getAvailability(request('/api/trial/no-card'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ available: true });
    expect(mockAvailable).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1' })
    );
  });

  it('answers available: false, not an error, when signed out', async () => {
    mockGetServerSession.mockResolvedValue(null);
    const response = await getAvailability(request('/api/trial/no-card'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ available: false });
    expect(mockAvailable).not.toHaveBeenCalled();
  });

  it('answers available: false when the check says no, with no reason', async () => {
    mockAvailable.mockResolvedValue(false);
    const body = await (
      await getAvailability(request('/api/trial/no-card'))
    ).json();
    expect(body).toEqual({ available: false });
  });

  it('is never cached', async () => {
    const response = await getAvailability(request('/api/trial/no-card'));
    expect(response.headers.get('cache-control')).toMatch(/no-store/);
  });
});

describe('POST /api/trial/no-card/line/start', () => {
  const post = () =>
    start(request('/api/trial/no-card/line/start', { method: 'POST' }));

  it('is 401 when signed out', async () => {
    mockGetServerSession.mockResolvedValue(null);
    expect((await post()).status).toBe(401);
  });

  it('is a plain 404 when the visitor may not take the trial (flag off, not Thai, used...)', async () => {
    mockAvailable.mockResolvedValue(false);
    const response = await post();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Not found' });
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it("returns LINE's URL and sets the signed, httpOnly flow cookie", async () => {
    const response = await post();
    expect(response.status).toBe(200);
    const { url } = (await response.json()) as { url: string };
    const line = new URL(url);
    expect(line.origin + line.pathname).toBe(
      'https://access.line.me/oauth2/v2.1/authorize'
    );
    expect(line.searchParams.get('scope')).toBe('openid');
    expect(line.searchParams.get('client_id')).toBe('1234567890');

    const cookie = response.cookies.get(COOKIE)!;
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe('lax');
    expect(cookie.path).toBe('/api/trial/no-card/line');
    expect(cookie.maxAge).toBe(600);
    // The cookie binds the same state and nonce the URL carries.
    const { verifyFlowCookie } = jest.requireActual('@/lib/trial/line-login');
    const flow = verifyFlowCookie(cookie.value, KEY);
    expect(flow).toMatchObject({
      userId: 'user-1',
      state: line.searchParams.get('state'),
      nonce: line.searchParams.get('nonce'),
    });
  });

  it('is never cached', async () => {
    expect((await post()).headers.get('cache-control')).toMatch(/no-store/);
  });
});

describe('GET /api/trial/no-card/line/callback', () => {
  const flow = newFlow('user-1');
  const goodCookie = () => `${COOKIE}=${signFlowCookie(flow, KEY)}`;
  const call = (
    query: string,
    headers: Record<string, string> = { cookie: goodCookie() }
  ) =>
    callback(request(`/api/trial/no-card/line/callback?${query}`, { headers }));
  const location = (response: Response) =>
    new URL(response.headers.get('location')!);

  beforeEach(() => {
    mockExchange.mockResolvedValue('ID.TOKEN');
    mockVerify.mockResolvedValue({ subject: 'U4af4980629' });
    mockStart.mockResolvedValue({ ok: true, endsAt: new Date() });
  });

  it('starts the trial and redirects to billing with a clean URL', async () => {
    const response = await call(`code=abc&state=${flow.state}`);

    expect(response.status).toBe(307);
    const target = location(response);
    expect(target.origin + target.pathname).toBe(
      'https://app.example.com/settings/billing'
    );
    // No code and no state in the URL the page (and the pixel) will see.
    expect(target.search).toBe('?trial=started');

    expect(mockExchange).toHaveBeenCalledWith(
      expect.objectContaining({ channelId: '1234567890' }),
      'abc'
    );
    expect(mockVerify).toHaveBeenCalledWith(
      expect.anything(),
      'ID.TOKEN',
      flow.nonce
    );
    expect(mockStart).toHaveBeenCalledWith({
      userId: 'user-1',
      subjectHash: hashIdentity('LINE', 'U4af4980629', KEY),
      country: 'TH',
    });
  });

  it('clears the flow cookie on every outcome', async () => {
    const response = await call(`code=abc&state=${flow.state}`);
    expect(response.cookies.get(COOKIE)?.maxAge).toBe(0);
  });

  it('never stores or passes the LINE subject itself, only its hash', async () => {
    await call(`code=abc&state=${flow.state}`);
    expect(JSON.stringify(mockStart.mock.calls)).not.toContain('U4af4980629');
  });

  it('sends a signed-out visitor to log in', async () => {
    mockGetServerSession.mockResolvedValue(null);
    const response = await call(`code=abc&state=${flow.state}`);
    expect(location(response).pathname).toBe('/login');
    expect(mockStart).not.toHaveBeenCalled();
  });

  it.each([
    ['no cookie', `code=abc&state=${flow.state}`, {}],
    ["a state that is not the cookie's", 'code=abc&state=forged', undefined],
    [
      'a cookie made for another user',
      `code=abc&state=${flow.state}`,
      { cookie: `${COOKIE}=${signFlowCookie(newFlow('someone-else'), KEY)}` },
    ],
    [
      'a forged cookie',
      `code=abc&state=${flow.state}`,
      { cookie: `${COOKIE}=abc.def` },
    ],
    ['no code', `state=${flow.state}`, undefined],
  ])('refuses %s without calling LINE', async (_label, query, headers) => {
    const response = await call(query, headers);
    expect(location(response).search).toBe('?trial=error');
    expect(mockExchange).not.toHaveBeenCalled();
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('reports a visitor who declined at LINE as cancelled', async () => {
    const response = await call(`error=access_denied&state=${flow.state}`);
    expect(location(response).search).toBe('?trial=cancelled');
    expect(mockExchange).not.toHaveBeenCalled();
  });

  it('is refused (not an error) when the visitor is no longer eligible', async () => {
    mockAvailable.mockResolvedValue(false);
    const response = await call(`code=abc&state=${flow.state}`);
    expect(location(response).search).toBe('?trial=refused');
    expect(mockExchange).not.toHaveBeenCalled();
  });

  it.each(['IDENTITY_USED', 'NOT_ELIGIBLE'])(
    'redirects ?trial=refused when the start says %s',
    async (reason) => {
      mockStart.mockResolvedValue({ ok: false, reason });
      const response = await call(`code=abc&state=${flow.state}`);
      expect(location(response).search).toBe('?trial=refused');
    }
  );

  it('redirects ?trial=error when LINE fails, and starts nothing', async () => {
    mockVerify.mockRejectedValue(new Error('ID token nonce does not match'));
    const response = await call(`code=abc&state=${flow.state}`);
    expect(location(response).search).toBe('?trial=error');
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('redirects ?trial=error when the database fails, without leaking why', async () => {
    mockStart.mockRejectedValue(new Error('connection lost'));
    const response = await call(`code=abc&state=${flow.state}`);
    expect(location(response).search).toBe('?trial=error');
  });

  it('is never cached', async () => {
    const response = await call(`code=abc&state=${flow.state}`);
    expect(response.headers.get('cache-control')).toMatch(/no-store/);
  });
});
