/**
 * @jest-environment node
 */
/**
 * UB-4c: /api/account/ban/status and /api/account/ban/appeal. A suspended person has no session, so
 * these routes forward the appeal ticket cookie and nothing else; the send route also needs this
 * site as origin, an empty canary field, the Turnstile check and fewer than 5 sends an hour per
 * address. The words of an appeal are never logged.
 */
import { randomBytes } from 'crypto';

import type { NextRequest } from 'next/server';

const mockCookieGet = jest.fn();
const mockCookieSet = jest.fn();
jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: (...a: unknown[]) => mockCookieGet(...a),
    set: (...a: unknown[]) => mockCookieSet(...a),
  })),
  headers: jest.fn(),
}));

const mockValidateOrigin = jest.fn();
jest.mock('@/lib/csrf', () => ({
  validateOrigin: (...a: unknown[]) => mockValidateOrigin(...a),
  csrfErrorResponse: () =>
    new Response(JSON.stringify({ error: 'Invalid request origin' }), {
      status: 403,
    }),
}));

const mockVerifyTurnstile = jest.fn();
jest.mock('@/lib/security/turnstile', () => ({
  TURNSTILE_FAILED_CODE: 'TURNSTILE_FAILED',
  verifyTurnstile: (...a: unknown[]) => mockVerifyTurnstile(...a),
}));

jest.mock('@/lib/db/prisma', () => ({ __esModule: true, prisma: {} }));

const mockStore = new Map<string, { value: number; ttl: number }>();
const mockRedis = {
  incr: jest.fn(async (key: string) => {
    const entry = mockStore.get(key) ?? { value: 0, ttl: -1 };
    entry.value += 1;
    mockStore.set(key, entry);
    return entry.value;
  }),
  decr: jest.fn(async (key: string) => {
    const entry = mockStore.get(key) ?? { value: 0, ttl: -1 };
    entry.value -= 1;
    mockStore.set(key, entry);
    return entry.value;
  }),
  ttl: jest.fn(async (key: string) => mockStore.get(key)?.ttl ?? -2),
  expire: jest.fn(async (key: string, ttl: number) => {
    const entry = mockStore.get(key);
    if (entry) entry.ttl = ttl;
    return 1;
  }),
  del: jest.fn(async (key: string) => (mockStore.delete(key) ? 1 : 0)),
  eval: jest.fn(),
  set: jest.fn(),
};
jest.mock('@/lib/redis/client', () => ({
  __esModule: true,
  getRedisClient: () => mockRedis,
}));

import { POST as send } from '@/app/api/account/ban/appeal/route';
import { GET as status } from '@/app/api/account/ban/status/route';

const KEYRING = JSON.stringify({
  active: 'k1',
  keys: { k1: randomBytes(32).toString('base64') },
});
const originalEnv = process.env['UB_KEYRING'];
const originalFetch = global.fetch;

const APPEAL = {
  ref: 'BC-ABC123',
  bannedAt: '2026-12-01T00:00:00.000Z',
  state: 'none',
  appealAllowed: true,
  addendumAllowed: false,
  codeRequired: false,
};
const WORDS = 'These are the words of my appeal, at least twenty.';

const mockFetch = jest.fn();
function serviceAnswers(statusCode: number, body: unknown): void {
  mockFetch.mockImplementation(
    async () => new Response(JSON.stringify(body), { status: statusCode })
  );
}
function sentToService(): { url: string; init: RequestInit } {
  expect(mockFetch).toHaveBeenCalledTimes(1);
  const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
  return { url, init };
}

function request(body?: unknown, ip = '203.0.113.9'): NextRequest {
  return {
    headers: new Headers({
      'x-real-ip': ip,
      cookie: 'next-auth.session-token=should-not-travel',
      authorization: 'Bearer should-not-travel',
    }),
    json: async () => {
      if (body === undefined) throw new SyntaxError('no body');
      return body;
    },
  } as unknown as NextRequest;
}

const logged: unknown[] = [];
beforeEach(() => {
  process.env['UB_KEYRING'] = KEYRING;
  global.fetch = mockFetch as unknown as typeof fetch;
  mockFetch.mockReset();
  serviceAnswers(200, APPEAL);
  mockCookieGet.mockReset();
  mockCookieGet.mockReturnValue({ value: 'ticket-1' });
  mockCookieSet.mockReset();
  mockValidateOrigin.mockReset();
  mockValidateOrigin.mockResolvedValue(true);
  mockVerifyTurnstile.mockReset();
  mockVerifyTurnstile.mockResolvedValue({ ok: true, skipped: true });
  mockStore.clear();
  logged.length = 0;
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });
  }
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(() => {
  global.fetch = originalFetch;
  if (originalEnv === undefined) delete process.env['UB_KEYRING'];
  else process.env['UB_KEYRING'] = originalEnv;
});

describe('GET status', () => {
  it('forwards the ticket and nothing else, and answers with the case', async () => {
    const response = await status(request());

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ appeal: APPEAL });
    expect(mockCookieGet).toHaveBeenCalledWith('dt_appeal');
    const { url, init } = sentToService();
    expect(url).toMatch(/\/internal\/user-ban\/appeal\/status$/);
    expect(init.method ?? 'GET').toBe('GET');
    expect(init.headers).toEqual({
      'Content-Type': 'application/json',
      'X-Ban-Appeal-Ticket': 'ticket-1',
    });
  });

  it('answers that there is no case without a ticket, and calls nobody', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const response = await status(request());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ appeal: null });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('removes a ticket the service refuses', async () => {
    serviceAnswers(400, { error: 'APPEAL_INVALID', message: 'x' });

    const response = await status(request());

    await expect(response.json()).resolves.toEqual({ appeal: null });
    expect(mockCookieSet).toHaveBeenCalledWith(
      'dt_appeal',
      '',
      expect.objectContaining({ maxAge: 0, path: '/api/account/ban' })
    );
  });

  it.each([
    [503, { error: 'APPEAL_UNAVAILABLE' }],
    [500, { error: 'SERVER_ERROR' }],
    [404, {}],
  ])('answers 503 when the service answers %d', async (code, body) => {
    serviceAnswers(code, body);

    const response = await status(request());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: 'APPEAL_UNAVAILABLE',
    });
    expect(mockCookieSet).not.toHaveBeenCalled();
  });

  it('answers 503 when the service cannot be reached', async () => {
    mockFetch.mockRejectedValue(new TypeError('fetch failed'));

    expect((await status(request())).status).toBe(503);
  });

  it('answers 503 without a key ring, ticket or not, and calls nobody', async () => {
    delete process.env['UB_KEYRING'];
    mockCookieGet.mockReturnValue(undefined);

    const response = await status(request());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: 'APPEAL_UNAVAILABLE',
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('limits how often one address reads', async () => {
    for (let i = 0; i < 60; i += 1) await status(request());
    mockFetch.mockClear();

    const response = await status(request());

    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('900');
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('POST appeal', () => {
  const appeal = { kind: 'appeal', message: WORDS, locale: 'th' };

  it('forwards the words, the code and the language with the ticket only', async () => {
    serviceAnswers(200, { ...APPEAL, state: 'under_review' });

    const response = await send(request({ ...appeal, code: '123456' }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      appeal: { ...APPEAL, state: 'under_review' },
    });
    const { url, init } = sentToService();
    expect(url).toMatch(/\/internal\/user-ban\/appeal$/);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      'Content-Type': 'application/json',
      'X-Ban-Appeal-Ticket': 'ticket-1',
    });
    expect(JSON.parse(init.body as string)).toEqual({
      message: WORDS,
      code: '123456',
      locale: 'th',
    });
  });

  it('sends a note to the addendum route, without a language', async () => {
    await send(request({ kind: 'addendum', message: WORDS, locale: 'th' }));

    const { url, init } = sentToService();
    expect(url).toMatch(/\/internal\/user-ban\/appeal\/addendum$/);
    expect(JSON.parse(init.body as string)).toEqual({ message: WORDS });
  });

  it('refuses another site', async () => {
    mockValidateOrigin.mockResolvedValue(false);

    expect((await send(request(appeal))).status).toBe(403);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('refuses without a ticket', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const response = await send(request(appeal));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: 'APPEAL_INVALID',
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('answers 503 without a key ring', async () => {
    delete process.env['UB_KEYRING'];

    expect((await send(request(appeal))).status).toBe(503);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it.each([
    ['no body', undefined],
    ['no message', { kind: 'appeal' }],
    ['an unknown kind', { kind: 'other', message: WORDS }],
    ['words far too long', { kind: 'appeal', message: 'x'.repeat(4001) }],
    ['a code that is not six digits', { ...appeal, code: '12345a' }],
    ['a language that is not one', { ...appeal, locale: 'thai' }],
  ])('refuses %s', async (_name, body) => {
    const response = await send(request(body));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: 'MESSAGE_INVALID',
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('rejects a filled canary field', async () => {
    const response = await send(
      request({ ...appeal, website: 'https://spam.example' })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: 'REQUEST_REJECTED',
    });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockVerifyTurnstile).not.toHaveBeenCalled();
  });

  it('asks Turnstile about the token and the address, and obeys a refusal', async () => {
    mockVerifyTurnstile.mockResolvedValue({ ok: false, reason: 'rejected' });

    const response = await send(
      request({ ...appeal, turnstileToken: 'turnstile-1' })
    );

    expect(mockVerifyTurnstile).toHaveBeenCalledWith(
      'turnstile-1',
      '203.0.113.9'
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: 'TURNSTILE_FAILED',
    });
    expect(mockFetch).not.toHaveBeenCalled();
    // A request the check refused does not use up the address's sends.
    expect(mockStore.size).toBe(0);
  });

  it('allows 5 sends an hour from one address', async () => {
    for (let i = 0; i < 5; i += 1) {
      expect((await send(request(appeal))).status).toBe(200);
    }
    mockFetch.mockClear();

    const response = await send(request(appeal));

    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toEqual({
      error: 'APPEAL_RATE_LIMITED',
    });
    expect(response.headers.get('retry-after')).toBe('3600');
    expect(mockFetch).not.toHaveBeenCalled();
    expect((await send(request(appeal, '198.51.100.7'))).status).toBe(200);
  });

  it('does not count a send the service could not take', async () => {
    serviceAnswers(503, { error: 'APPEAL_UNAVAILABLE' });
    for (let i = 0; i < 6; i += 1) {
      expect((await send(request(appeal))).status).toBe(503);
    }

    serviceAnswers(200, APPEAL);
    expect((await send(request(appeal))).status).toBe(200);
  });

  it.each([
    [400, { error: 'CODE_REQUIRED' }, 400, 'CODE_REQUIRED'],
    [400, { error: 'CODE_INVALID' }, 400, 'CODE_INVALID'],
    [400, { error: 'APPEAL_INVALID' }, 400, 'APPEAL_INVALID'],
    [
      400,
      { error: 'Bad Request', message: ['message must be longer'] },
      400,
      'MESSAGE_INVALID',
    ],
    [409, { error: 'APPEAL_ALREADY_FILED' }, 409, 'APPEAL_ALREADY_FILED'],
    [429, { error: 'APPEAL_RATE_LIMITED' }, 429, 'APPEAL_RATE_LIMITED'],
    [429, { message: 'ThrottlerException' }, 429, 'APPEAL_RATE_LIMITED'],
    [503, { error: 'APPEAL_UNAVAILABLE' }, 503, 'APPEAL_UNAVAILABLE'],
    [500, {}, 503, 'APPEAL_UNAVAILABLE'],
  ])('passes on a %d %p as %d %s', async (code, body, expected, error) => {
    serviceAnswers(code, body);

    const response = await send(request(appeal));

    expect(response.status).toBe(expected);
    await expect(response.json()).resolves.toEqual({ error });
  });

  it('never writes the words to a log, whatever goes wrong', async () => {
    serviceAnswers(500, { message: `echo ${WORDS}` });
    await send(request(appeal));
    mockFetch.mockRejectedValue(new Error(`boom ${WORDS}`));
    await send(request(appeal));
    mockVerifyTurnstile.mockResolvedValue({ ok: false, reason: 'rejected' });
    await send(request(appeal));

    expect(JSON.stringify(logged.map(String))).not.toContain(WORDS);
  });
});
