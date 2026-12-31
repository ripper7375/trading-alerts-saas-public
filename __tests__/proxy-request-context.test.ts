/**
 * @jest-environment node
 *
 * UB-6a: the path and method the proxy tells an API handler. They are the proxy's own, whatever
 * the client sent.
 *
 * Header names are spelled out here so that these tests check the wire contract.
 */
jest.mock('next-auth/jwt', () => ({
  getToken: jest.fn(),
}));

import { NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';

import { proxy } from '@/proxy';

const ORIGIN = 'https://davintrade.app';
const PATH = 'x-request-path';
const METHOD = 'x-request-method';
const SPOOFED = { [PATH]: '/api/public', [METHOD]: 'PATCH' };

type Init = { method?: string; headers?: Record<string, string> };

/** The request headers the handler receives, as Next's router works them out. */
async function seen(
  path: string,
  init: Init = {}
): Promise<Record<string, string>> {
  const request = new NextRequest(`${ORIGIN}${path}`, {
    method: init.method ?? 'GET',
    headers: { 'user-agent': 'jest', ...init.headers },
  });
  const response = await proxy(request);
  const override = response.headers.get('x-middleware-override-headers');
  if (override === null) return Object.fromEntries(request.headers.entries());
  return Object.fromEntries(
    override
      .split(',')
      .map((name) => [
        name,
        response.headers.get(`x-middleware-request-${name}`) as string,
      ])
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  (getToken as jest.Mock).mockResolvedValue(null);
});

describe('the request the handler is told about', () => {
  it('names the path and method of an API request', async () => {
    const headers = await seen('/api/admin/users?page=2');
    expect(headers[PATH]).toBe('/api/admin/users');
    expect(headers[METHOD]).toBe('GET');
  });

  it('drops the country prefix from the path', async () => {
    const headers = await seen('/th/api/admin/users');
    expect(headers[PATH]).toBe('/api/admin/users');
  });

  it('replaces what the client sent', async () => {
    const headers = await seen('/api/admin/users', {
      method: 'POST',
      headers: { ...SPOOFED, origin: ORIGIN, host: 'davintrade.app' },
    });
    expect(headers[PATH]).toBe('/api/admin/users');
    expect(headers[METHOD]).toBe('POST');
  });

  it('removes what the client sent from a page request', async () => {
    const headers = await seen('/pricing', { headers: SPOOFED });
    expect(headers[PATH]).toBeUndefined();
    expect(headers[METHOD]).toBeUndefined();
  });
});
