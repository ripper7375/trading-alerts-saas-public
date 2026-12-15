/**
 * @jest-environment node
 */
/**
 * token-logout route tests (Session 3-3).
 */
const mockCookieStore = {
  set: jest.fn(),
  get: jest.fn(),
  delete: jest.fn(),
};

jest.mock('next/headers', () => ({
  cookies: jest.fn(() => Promise.resolve(mockCookieStore)),
}));

jest.mock('@/lib/csrf', () => ({
  validateOrigin: jest.fn(() => Promise.resolve(true)),
  csrfErrorResponse: jest.fn(
    () =>
      new Response(JSON.stringify({ error: 'Invalid request origin' }), {
        status: 403,
      })
  ),
}));

const mockDecode = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: jest.fn(),
  decode: (...a: unknown[]) => mockDecode(...a),
}));

const mockSessionUpdateMany = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    userSession: {
      updateMany: (...a: unknown[]) => mockSessionUpdateMany(...a),
    },
  },
}));

import { POST } from '@/app/api/auth/token-logout/route';
import { validateOrigin } from '@/lib/csrf';

// openapi-fetch (Session 7-2) reads response.headers.get(...) and falls back
// to response.text() rather than response.json() -- a real Response is the
// only mock shape that satisfies both, unlike the old hand-rolled
// {ok, status, json} object the raw fetch() wrapper was content with.
function mockFetchResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('POST /api/auth/token-logout', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
  });

  it('returns 403 when CSRF origin validation fails', async () => {
    (validateOrigin as jest.Mock).mockResolvedValueOnce(false);

    const response = await POST();
    expect(response.status).toBe(403);
  });

  it('calls operation-service logout and clears both cookies (with Secure) when a refresh cookie exists', async () => {
    mockCookieStore.get.mockReturnValueOnce({ value: 'raw-refresh' });
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      mockFetchResponse(200, { success: true })
    );

    const response = await POST();
    const body = await response.json();

    expect(body).toEqual({ success: true });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    // cookieStore.delete(name) never sets `Secure`, so browsers silently
    // reject the whole Set-Cookie for a __Secure--prefixed name in
    // production — must be .set() with explicit options instead.
    expect(mockCookieStore.delete).not.toHaveBeenCalled();
    expect(mockCookieStore.set).toHaveBeenCalledTimes(2);
    for (const call of mockCookieStore.set.mock.calls) {
      expect(call[2]).toMatchObject({ maxAge: 0, path: '/', httpOnly: true });
    }
  });

  it('still clears cookies and succeeds even when no refresh cookie is present', async () => {
    mockCookieStore.get.mockReturnValueOnce(undefined);

    const response = await POST();
    const body = await response.json();

    expect(body).toEqual({ success: true });
    expect(global.fetch).not.toHaveBeenCalled();
    expect(mockCookieStore.set).toHaveBeenCalledTimes(2);
  });

  it('still clears cookies and succeeds even when operation-service is unreachable (idempotent logout)', async () => {
    mockCookieStore.get.mockReturnValueOnce({ value: 'raw-refresh' });
    (global.fetch as jest.Mock).mockRejectedValueOnce(
      new Error('ECONNREFUSED')
    );

    const response = await POST();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ success: true });
    expect(mockCookieStore.set).toHaveBeenCalledTimes(2);
  });
});

// WS-12b (CODE-02C): signing out of the token bridge ends the device row too, with or without a
// refresh token, so a copy of the session cookie stops working.
describe('POST /api/auth/token-logout: the device of the cookie (WS-12b)', () => {
  const originalSecret = process.env['NEXTAUTH_SECRET'];
  const jar = (values: Record<string, string>) => {
    mockCookieStore.get.mockImplementation((name: string) =>
      values[name] ? { value: values[name] } : undefined
    );
  };
  const ended = {
    where: { id: 'sid-1', userId: 'user-1' },
    data: { isActive: false },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    Reflect.set(process.env, 'NEXTAUTH_SECRET', 'test-nextauth-secret');
    global.fetch = jest.fn(async () =>
      mockFetchResponse(200, { success: true })
    );
    mockDecode.mockImplementation(async ({ token }: { token: string }) =>
      token === 'the-cookie' ? { id: 'user-1', sid: 'sid-1' } : null
    );
    mockSessionUpdateMany.mockResolvedValue({ count: 1 });
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    mockCookieStore.get.mockReset();
    jest.restoreAllMocks();
    Reflect.set(process.env, 'NEXTAUTH_SECRET', originalSecret ?? '');
  });

  it.each(['next-auth.session-token', '__Secure-next-auth.session-token'])(
    'ends the row of the %s cookie when there is no refresh cookie',
    async (name) => {
      jar({ [name]: 'the-cookie' });

      await POST();

      expect(mockSessionUpdateMany).toHaveBeenCalledWith(ended);
      expect(global.fetch).not.toHaveBeenCalled();
    }
  );

  it('ends it with a refresh cookie too, after the upstream logout and before the cookies are cleared', async () => {
    jar({
      'next-auth.session-token': 'the-cookie',
      'operation-refresh-token': 'raw-refresh',
      '__Secure-operation-refresh-token': 'raw-refresh',
    });

    await POST();

    expect(mockSessionUpdateMany).toHaveBeenCalledWith(ended);
    const upstream = (global.fetch as jest.Mock).mock.invocationCallOrder[0]!;
    const write = mockSessionUpdateMany.mock.invocationCallOrder[0]!;
    const cleared = mockCookieStore.set.mock.invocationCallOrder[0]!;
    expect(upstream).toBeLessThan(write);
    expect(write).toBeLessThan(cleared);
  });

  it('writes nothing for a cookie without a sid, or with no cookie at all', async () => {
    mockDecode.mockResolvedValue({ id: 'user-1' });
    jar({ 'next-auth.session-token': 'the-cookie' });
    await POST();

    jar({});
    await POST();

    expect(mockSessionUpdateMany).not.toHaveBeenCalled();
  });

  it('never fails the logout when the row cannot be written, and says so', async () => {
    jar({ 'next-auth.session-token': 'the-cookie' });
    mockSessionUpdateMany.mockRejectedValue(new Error('connection reset'));

    const response = await POST();

    expect(response.status).toBe(200);
    expect(mockCookieStore.set).toHaveBeenCalledTimes(2);
    expect(console.error).toHaveBeenCalled();
  });
});
