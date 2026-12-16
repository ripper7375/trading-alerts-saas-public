/**
 * @jest-environment node
 */

/**
 * `/redeem?code=` (Reseller M2, C-05): the proxy answers with a redirect that
 * moves the code into the URL fragment (which never reaches the server), so the
 * rendered page and its RSC payload can never hold it.
 */

jest.mock('next-auth/jwt', () => ({ getToken: jest.fn() }));

import { NextRequest } from 'next/server';

import { proxy } from '@/proxy';

const CODE = 'DAVIN-TON-ABCDEFGHJK';

function get(pathAndQuery: string, method = 'GET'): NextRequest {
  return new NextRequest(`http://localhost:3000${pathAndQuery}`, { method });
}

describe('/redeem?code= is moved into the fragment', () => {
  it.each(['/redeem', '/th/redeem', '/redeem/', '/GB/redeem'])(
    'redirects %s?code=... with no query left',
    async (path) => {
      const response = await proxy(get(`${path}?code=${CODE}`));
      expect(response.status).toBe(307);
      const location = response.headers.get('location') ?? '';
      expect(location).toBe(`http://localhost:3000${path}#code=${CODE}`);
      expect(location).not.toContain('?');
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    }
  );

  it('percent-encodes an odd value and drops every other query parameter', async () => {
    const response = await proxy(get('/redeem?utm=x&code=a%20b&fbclid=1'));
    expect(response.headers.get('location')).toBe(
      'http://localhost:3000/redeem#code=a%20b'
    );
  });

  it('leaves /redeem without a code alone', async () => {
    const response = await proxy(get('/redeem'));
    expect(response.status).not.toBe(307);
    expect(response.headers.get('location')).toBeNull();
  });

  it('leaves an empty code alone', async () => {
    const response = await proxy(get('/redeem?code='));
    expect(response.headers.get('location')).toBeNull();
  });

  it('does not touch other paths that carry a code (the LINE callback keeps its own)', async () => {
    const response = await proxy(
      get('/api/trial/no-card/line/callback?code=c')
    );
    expect(response.headers.get('location')).toBeNull();
  });

  it('only redirects a GET or HEAD', async () => {
    const response = await proxy(get(`/redeem?code=${CODE}`, 'POST'));
    expect(response.headers.get('location')).toBeNull();
  });
});
