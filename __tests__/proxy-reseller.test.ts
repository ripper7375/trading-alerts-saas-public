/**
 * @jest-environment node
 *
 * Milestone 5: `/reseller/**` is a protected prefix (signed-out visitors go to /login with a
 * return address). `/reseller` itself is the public introduction to the program, the customer `/redeem` page stays public and Pixel-free, and `/reseller`
 * is NOT a Pixel-free root. `/api/reseller/**` is covered by the central CSRF check.
 * (node, not jsdom: proxy.ts calls crypto.randomUUID() for the CSP nonce.)
 */
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn() }));

import type { NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';

import { isPixelSafeUrl } from '@/lib/consent/paths';
import { proxy } from '@/proxy';

function makeRequest(
  pathname: string,
  init: { method?: string; headers?: Record<string, string> } = {}
): NextRequest {
  const url = `http://localhost:3000${pathname}`;
  return {
    url,
    method: init.method ?? 'GET',
    headers: new Headers(init.headers),
    nextUrl: {
      pathname,
      searchParams: new URL(url).searchParams,
      clone: () => new URL(url),
    },
    cookies: { get: () => undefined },
  } as unknown as NextRequest;
}

describe('/reseller portal gate', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each(['/reseller/dashboard', '/th/reseller/dashboard'])(
    'sends a signed-out visitor from %s to /login with a return address',
    async (path) => {
      (getToken as jest.Mock).mockResolvedValueOnce(null);

      const response = await proxy(makeRequest(path));

      expect(response.status).toBe(307);
      const location = response.headers.get('location') ?? '';
      expect(location).toContain('/login');
      expect(location).toContain(`callbackUrl=${encodeURIComponent(path)}`);
    }
  );

  it.each(['/reseller', '/th/reseller'])(
    'leaves the program introduction at %s public',
    async (path) => {
      const response = await proxy(makeRequest(path));
      expect(getToken).not.toHaveBeenCalled();
      expect(response.headers.get('location')).toBeNull();
    }
  );

  // Milestone 6d: the public Authorized Reseller Directory is the one exact path that a
  // signed-out buyer may open. Everything else under /reseller stays gated.
  it.each([
    '/reseller/directory',
    '/reseller/directory/',
    '/th/reseller/directory',
    '/api/reseller/directory',
  ])(
    'lets a signed-out visitor open %s without a login redirect',
    async (path) => {
      const response = await proxy(makeRequest(path));

      expect(getToken).not.toHaveBeenCalled();
      expect(response.headers.get('location')).toBeNull();
    }
  );

  it.each([
    '/reseller/directory/extra',
    '/reseller/directory/admin',
    '/reseller/apply',
    '/reseller/dashboard',
  ])('still sends a signed-out visitor from %s to /login', async (path) => {
    (getToken as jest.Mock).mockResolvedValueOnce(null);

    const response = await proxy(makeRequest(path));

    expect(response.status).toBe(307);
    expect(response.headers.get('location') ?? '').toContain('/login');
  });

  it('passes a signed-in visitor through', async () => {
    (getToken as jest.Mock).mockResolvedValueOnce({ id: 'user-1' });

    const response = await proxy(makeRequest('/reseller/dashboard'));

    expect(response.headers.get('location')).toBeNull();
  });

  it.each(['/resellers', '/reseller-program', '/resellerx/dashboard'])(
    'does not gate %s (a sibling that only shares the letters)',
    async (path) => {
      const response = await proxy(makeRequest(path));
      expect(getToken).not.toHaveBeenCalled();
      expect(response.headers.get('location')).toBeNull();
    }
  );

  it('leaves the customer /redeem page public', async () => {
    const response = await proxy(makeRequest('/redeem'));
    expect(getToken).not.toHaveBeenCalled();
    expect(response.headers.get('location')).toBeNull();
  });

  it('keeps /redeem Pixel-free and does not make /reseller a Pixel-free root', () => {
    expect(isPixelSafeUrl('/redeem', '')).toBe(false);
    expect(isPixelSafeUrl('/reseller/dashboard', '')).toBe(true);
    expect(isPixelSafeUrl('/reseller/dashboard', '?checkout=success')).toBe(
      true
    );
  });

  it('refuses a cross-site POST to /api/reseller/** (central CSRF check)', async () => {
    const response = await proxy(
      makeRequest('/api/reseller/settlements/stripe-checkout', {
        method: 'POST',
        headers: { origin: 'https://evil.example', host: 'localhost:3000' },
      })
    );
    expect(response.status).toBe(403);
  });
});
