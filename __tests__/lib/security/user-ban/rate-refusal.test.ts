/**
 * @jest-environment node
 */
/**
 * UB-7c3a, the report of a request the web app refused for its rate: when it is made, what it
 * carries, and that nothing is ever thrown.
 */

import { parseUbSignalEnvelope } from '@trading-alerts/types/user-ban';

const mockEmit = jest.fn();
const mockIsOn = jest.fn();
const mockAfter = jest.fn();
const mockHeaders = jest.fn();
const mockFindUnique = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('next/server', () => ({
  after: (task: () => unknown) => mockAfter(task),
}));
jest.mock('next/headers', () => ({ headers: () => mockHeaders() }));
jest.mock('@/lib/security/user-ban/emitter', () => ({
  emitSignal: (...a: unknown[]) => mockEmit(...a),
  detectionIsOn: (...a: unknown[]) => mockIsOn(...a),
}));
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: { user: { findUnique: (...a: unknown[]) => mockFindUnique(...a) } },
}));

import { reportRateRefusal } from '@/lib/security/user-ban/rate-refusal';

function sent(
  overrides: Record<string, string> = {},
  method = 'POST',
  path: string | null = '/api/reseller/videos/cm5abc123def456ghi789jkl0'
): Headers {
  return new Headers({
    host: 'davintrade.app',
    ...(method !== 'GET' && { origin: 'https://davintrade.app' }),
    'sec-fetch-site': 'same-origin',
    'user-agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36',
    'x-vercel-forwarded-for': '203.0.113.7',
    'x-vercel-ip-country': 'TH',
    'x-vercel-id': 'sin1::abc-123',
    cookie: 'next-auth.session-token=a-session',
    'x-request-method': method,
    ...(path && { 'x-request-path': path }),
    ...overrides,
  });
}

/** Makes the report and runs what was handed to `after()`. */
async function report(
  headers = sent()
): Promise<Array<Record<string, unknown>>> {
  mockHeaders.mockResolvedValue(headers);
  await reportRateRefusal('user-1');
  for (const [task] of mockAfter.mock.calls) await task();
  return mockEmit.mock.calls.map(([draft]) => draft as Record<string, unknown>);
}

beforeEach(() => {
  jest.resetAllMocks();
  mockIsOn.mockResolvedValue(true);
  mockFindUnique.mockResolvedValue({ id: 'user-1', role: 'USER' });
});

describe('a refusal for rate', () => {
  it('is reported for the account, after the response', async () => {
    mockHeaders.mockResolvedValue(sent());
    await reportRateRefusal('user-1');
    expect(mockEmit).not.toHaveBeenCalled();
    expect(mockFindUnique).not.toHaveBeenCalled();

    await mockAfter.mock.calls[0]![0]();
    expect(mockEmit).toHaveBeenCalledWith({
      ruleId: 'UB-API-001',
      actorId: 'user-1',
      attributable: true,
      ctx: {
        method: 'POST',
        route: '/api/reseller/videos/[param]',
        status: 429,
        fetchSite: 'same-origin',
        requestId: 'sin1::abc-123',
      },
      net: {
        ip: '203.0.113.7',
        ipSource: 'x-vercel-forwarded-for',
        country: 'TH',
      },
      device: { os: 'windows', browser: 'chrome' },
    });
    expect(mockIsOn).toHaveBeenCalledWith('UB-API-001');
    expect(JSON.stringify(mockEmit.mock.calls)).not.toContain('a-session');
  });

  it('is reported for a read', async () => {
    const [draft] = await report(sent({}, 'GET', '/api/usage/pro-countdown'));
    expect(draft).toMatchObject({
      ruleId: 'UB-API-001',
      ctx: { method: 'GET', route: '/api/usage/pro-countdown' },
    });
  });

  it('is reported for a client that sends no Sec-Fetch-Site', async () => {
    const headers = sent();
    headers.delete('sec-fetch-site');
    await expect(report(headers)).resolves.toHaveLength(1);
  });

  it('fits the shared envelope', async () => {
    const [draft] = await report();
    const { actorId, attributable, ...rest } = draft!;
    expect(
      parseUbSignalEnvelope({
        v: 1,
        id: '01MB5ZH9G0QFABXG9QAH6Q889E',
        ts: '2027-01-02T00:00:00.000Z',
        src: 'web-api',
        authKind: 'cookie',
        userId: actorId,
        attributable,
        ...rest,
      }).success
    ).toBe(true);
  });

  it('reads nothing of the account while detection is off', async () => {
    mockIsOn.mockResolvedValue(false);
    await expect(report()).resolves.toEqual([]);
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it.each([
    ['an administrator', { id: 'user-1', role: 'ADMIN' }],
    ['an account that is gone', null],
  ])('records nothing for %s', async (_who, account) => {
    mockFindUnique.mockResolvedValue(account);
    await expect(report()).resolves.toEqual([]);
  });

  it.each([
    ['a cross-site request', { 'sec-fetch-site': 'cross-site' }],
    ['a same-site request', { 'sec-fetch-site': 'same-site' }],
    ['another origin', { origin: 'https://other.example' }],
    ['a prefetch', { 'sec-purpose': 'prefetch' }],
  ])('records nothing for %s', async (_what, headers) => {
    await expect(report(sent(headers))).resolves.toEqual([]);
  });

  it('records nothing when the proxy did not name the request', async () => {
    await expect(report(sent({}, 'POST', null))).resolves.toEqual([]);
  });

  it.each([
    ['the database', () => mockFindUnique.mockRejectedValue(new Error('away'))],
    ['the settings', () => mockIsOn.mockRejectedValue(new Error('away'))],
  ])('records nothing and throws nothing without %s', async (_what, fail) => {
    const warn = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    fail();
    await expect(report()).resolves.toEqual([]);
    warn.mockRestore();
  });

  it('throws nothing outside a request', async () => {
    const warn = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    mockHeaders.mockRejectedValue(new Error('outside a request scope'));
    await expect(reportRateRefusal('user-1')).resolves.toBeUndefined();
    expect(mockAfter).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
