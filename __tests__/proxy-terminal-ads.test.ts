/**
 * @jest-environment node
 *
 * (node, not jsdom: proxy.ts is server code and calls crypto.randomUUID(), which
 * jsdom does not provide.)
 *
 * TA-P3: the `/terminal-ads` branch of proxy.ts (plan §5.3.2 and §9 item 3). getToken() is
 * mocked (a session is a truthy token); validateOrigin() runs for real.
 */
jest.mock('next-auth/jwt', () => ({
  getToken: jest.fn(),
}));

import type { NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';

import { proxy } from '@/proxy';

function makeRequest(
  pathname: string,
  init: {
    method?: string;
    headers?: Record<string, string>;
    cookies?: Record<string, string>;
    search?: string;
  } = {}
): NextRequest {
  const url = `http://localhost:3000${pathname}${init.search ?? ''}`;
  const cookies = init.cookies ?? {};
  return {
    url,
    method: init.method ?? 'GET',
    headers: new Headers(init.headers),
    nextUrl: {
      pathname,
      clone: () => new URL(url),
    },
    cookies: {
      get: (name: string) =>
        name in cookies ? { name, value: cookies[name] } : undefined,
    },
  } as unknown as NextRequest;
}

const USED = { dt_tads_used: '1' };

describe('proxy: /terminal-ads', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getToken as jest.Mock).mockResolvedValue(null);
  });

  it.each(['/terminal-ads', '/th/terminal-ads'])(
    'serves %s as before for a signed-out visitor without the used cookie (no redirect, no rewrite to the quota page)',
    async (path) => {
      const response = await proxy(makeRequest(path));

      expect(response.headers.get('location')).toBeNull();
      const rewrite = response.headers.get('x-middleware-rewrite');
      expect(rewrite ?? '').not.toContain('preview-used');
    }
  );

  it.each([
    ['/terminal-ads', '/terminal-ads/preview-used'],
    ['/th/terminal-ads', '/terminal-ads/preview-used'],
  ])(
    'rewrites %s to the quota page when dt_tads_used=1 (status 200, URL unchanged)',
    async (path, target) => {
      const response = await proxy(makeRequest(path, { cookies: USED }));

      expect(response.status).toBe(200);
      expect(response.headers.get('location')).toBeNull();
      expect(response.headers.get('x-middleware-rewrite')).toBe(
        `http://localhost:3000${target}`
      );
    }
  );

  it('keeps the query (utm_*) on the rewrite and the country header for the language', async () => {
    const response = await proxy(
      makeRequest('/th/terminal-ads', {
        cookies: USED,
        search: '?utm_source=facebook',
      })
    );

    expect(response.headers.get('x-middleware-rewrite')).toBe(
      'http://localhost:3000/terminal-ads/preview-used?utm_source=facebook'
    );
    expect(
      response.headers.get('x-middleware-request-x-country-prefix') ??
        response.headers.get('x-middleware-override-headers') ??
        ''
    ).toBeTruthy();
  });

  it('only the exact value "1" counts', async () => {
    const response = await proxy(
      makeRequest('/terminal-ads', { cookies: { dt_tads_used: '0' } })
    );
    expect(response.headers.get('x-middleware-rewrite') ?? '').not.toContain(
      'preview-used'
    );
  });

  it.each(['/terminal-ads', '/th/terminal-ads'])(
    'redirects %s to /terminal for a VALID session, before the quota check',
    async (path) => {
      (getToken as jest.Mock).mockResolvedValue({ id: 'user-1' });

      const response = await proxy(makeRequest(path, { cookies: USED }));

      expect(response.status).toBe(307);
      expect(response.headers.get('location')).toBe(
        'http://localhost:3000/terminal'
      );
    }
  );

  it('does not treat a bare session cookie as a session: an invalid one (getToken null) gets the quota page, no bounce loop', async () => {
    (getToken as jest.Mock).mockResolvedValue(null);

    const response = await proxy(
      makeRequest('/terminal-ads', {
        cookies: { ...USED, 'next-auth.session-token': 'expired-or-forged' },
      })
    );

    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('x-middleware-rewrite')).toContain(
      'preview-used'
    );
  });

  it('a token decode error is treated as signed out (still checks the quota cookie)', async () => {
    const errorSpy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    (getToken as jest.Mock).mockRejectedValue(new Error('bad jwe'));

    const withCookie = await proxy(
      makeRequest('/terminal-ads', { cookies: USED })
    );
    const without = await proxy(makeRequest('/terminal-ads'));

    expect(withCookie.headers.get('x-middleware-rewrite')).toContain(
      'preview-used'
    );
    expect(without.headers.get('location')).toBeNull();
    expect(without.headers.get('x-middleware-rewrite') ?? '').not.toContain(
      'preview-used'
    );
    errorSpy.mockRestore();
  });

  it('leaves the quota page itself and other children alone (no rewrite loop)', async () => {
    const response = await proxy(
      makeRequest('/terminal-ads/preview-used', { cookies: USED })
    );

    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('x-middleware-rewrite') ?? '').not.toContain(
      'preview-used'
    );
    expect(getToken).not.toHaveBeenCalled();
  });

  it('keeps /terminal and /free protected: signed out is still sent to /login with callbackUrl', async () => {
    for (const path of ['/terminal', '/free']) {
      const response = await proxy(makeRequest(path, { cookies: USED }));
      expect(response.status).toBe(307);
      expect(response.headers.get('location')).toContain(
        `/login?callbackUrl=${encodeURIComponent(path)}`
      );
    }
  });
});

describe('proxy: POST /api/ads/preview/used stays under the CSRF origin check', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getToken as jest.Mock).mockResolvedValue(null);
  });

  it('refuses a cross-site POST with 403', async () => {
    const response = await proxy(
      makeRequest('/api/ads/preview/used', {
        method: 'POST',
        headers: { origin: 'https://evil.example', host: 'localhost:3000' },
      })
    );

    expect(response.status).toBe(403);
  });

  it('lets a same-origin POST through', async () => {
    const response = await proxy(
      makeRequest('/api/ads/preview/used', {
        method: 'POST',
        headers: { origin: 'http://localhost:3000', host: 'localhost:3000' },
      })
    );

    expect(response.status).not.toBe(403);
  });
});
