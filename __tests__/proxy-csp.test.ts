/**
 * @jest-environment node
 *
 * CODE-11 (WS-18 Stage 2): the per-request nonce and the enforced policy
 * that proxy.ts sends, on real NextRequest objects. getToken() is mocked (a
 * session is a truthy token).
 *
 * Header names are spelled out here so that these tests check the wire
 * contract, not the constants.
 */
jest.mock('next-auth/jwt', () => ({
  getToken: jest.fn(),
}));

import { getScriptNonceFromHeaders } from 'next/dist/server/app-render/get-script-nonce-from-header';
import { NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';

import { proxy } from '@/proxy';

const ORIGIN = 'https://davintrade.app';
const REPORT_ONLY = 'content-security-policy-report-only';
const ENFORCED = 'content-security-policy';
const ATTACKER_CSP = "script-src 'nonce-YXR0YWNrZXI='";
const SPOOFED: Record<string, string> = {
  'X-Nonce': 'YXR0YWNrZXI=',
  'Content-Security-Policy': ATTACKER_CSP,
  'Content-Security-Policy-Report-Only': ATTACKER_CSP,
};

type Init = { method?: string; headers?: Record<string, string> };

function makeRequest(path: string, init: Init = {}): NextRequest {
  return new NextRequest(`${ORIGIN}${path}`, {
    method: init.method ?? 'GET',
    headers: { 'user-agent': 'jest', ...init.headers },
  });
}

/**
 * The request headers the page or route handler receives, worked out the way
 * Next's router does (server/lib/router-utils/resolve-routes.js): without
 * x-middleware-override-headers the request is untouched; with it, only the
 * listed headers survive, with the listed values.
 */
function headersSeenByApp(
  request: NextRequest,
  response: Response
): Record<string, string> {
  const override = response.headers.get('x-middleware-override-headers');
  if (override === null) {
    return Object.fromEntries(request.headers.entries());
  }
  return Object.fromEntries(
    override
      .split(',')
      .map((name) => [
        name,
        response.headers.get(`x-middleware-request-${name}`) as string,
      ])
  );
}

async function run(
  path: string,
  init: Init = {}
): Promise<{ response: Response; seen: Record<string, string> }> {
  const request = makeRequest(path, init);
  const response = await proxy(request);
  return { response, seen: headersSeenByApp(request, response) };
}

const nonceOf = (policy: string | null | undefined): string | undefined =>
  policy?.match(/'nonce-([^']+)'/)?.[1];

beforeEach(() => {
  jest.clearAllMocks();
  (getToken as jest.Mock).mockResolvedValue(null);
});

type Case = [label: string, path: string, init: Init, token: unknown];

/** Every way a page request leaves the proxy towards the renderer. */
const RENDERED: Case[] = [
  ['a plain pass-through', '/pricing', {}, null],
  ['a country-prefix rewrite', '/th/pricing', {}, null],
  ['the ad landing page', '/terminal-ads', {}, null],
  [
    'the used-preview rewrite (no prefix)',
    '/terminal-ads',
    { headers: { cookie: 'dt_tads_used=1' } },
    null,
  ],
  [
    'the used-preview rewrite (prefix)',
    '/th/terminal-ads',
    { headers: { cookie: 'dt_tads_used=1' } },
    null,
  ],
  ['a public settings page', '/settings/account/delete/confirm', {}, null],
  ['a signed-in dashboard', '/dashboard', {}, { id: 'user-1' }],
  ['the signed-out affiliate page', '/affiliate', {}, null],
];

describe.each(RENDERED)('%s (%s)', (_label, path, init, token) => {
  beforeEach(() => {
    (getToken as jest.Mock).mockResolvedValue(token);
  });

  it('enforces the policy in the browser and gives the renderer the same one', async () => {
    const { response, seen } = await run(path, init);

    expect(response.headers.get('location')).toBeNull();
    const policy = response.headers.get(ENFORCED);
    const nonce = nonceOf(policy);
    expect(nonce).toBeTruthy();
    expect(seen[ENFORCED]).toBe(policy);
    expect(seen['x-nonce']).toBe(nonce);
    expect(getScriptNonceFromHeaders(seen)).toBe(nonce);
  });

  it('is strict about scripts and no longer sends Report-Only', async () => {
    const { response } = await run(path, init);
    const scriptSrc = response.headers
      .get(ENFORCED)
      ?.split('; ')
      .find((part) => part.startsWith('script-src '));

    expect(scriptSrc).toContain("'strict-dynamic'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(response.headers.get(REPORT_ONLY)).toBeNull();
  });

  it('drops a nonce and a policy sent by the client', async () => {
    const { response, seen } = await run(path, {
      ...init,
      headers: { ...init.headers, ...SPOOFED },
    });

    expect(seen[ENFORCED]).toBe(response.headers.get(ENFORCED));
    expect(response.headers.get(ENFORCED)).not.toBe(ATTACKER_CSP);
    expect(seen[REPORT_ONLY]).toBeUndefined();
    expect(seen['x-nonce']).not.toBe(SPOOFED['X-Nonce']);
    expect(getScriptNonceFromHeaders(seen)).toBe(seen['x-nonce']);
    // the rest of the request still arrives
    expect(seen['user-agent']).toBe('jest');
  });
});

describe('the nonce', () => {
  it('is new on every request', async () => {
    const first = await run('/pricing');
    const second = await run('/pricing');

    expect(first.seen['x-nonce']).toBeTruthy();
    expect(second.seen['x-nonce']).not.toBe(first.seen['x-nonce']);
  });
});

describe('the rewrite and the language are unchanged', () => {
  it('still rewrites a country prefix, with the country header', async () => {
    const { response, seen } = await run('/th/pricing');

    expect(response.headers.get('x-middleware-rewrite')).toBe(
      `${ORIGIN}/pricing`
    );
    expect(seen['x-davin-country']).toBe('th');
  });
});

describe('the environment', () => {
  const env = process.env as Record<string, string | undefined>;
  const original = env['NODE_ENV'];
  afterEach(() => {
    env['NODE_ENV'] = original;
  });

  it("leaves 'unsafe-eval' out in production", async () => {
    env['NODE_ENV'] = 'production';
    const { response } = await run('/pricing');

    expect(response.headers.get(ENFORCED)).toContain("'strict-dynamic'");
    expect(response.headers.get(ENFORCED)).not.toContain("'unsafe-eval'");
    expect(response.headers.get(ENFORCED)).not.toContain('localhost');
  });

  it("keeps 'unsafe-eval' in development", async () => {
    env['NODE_ENV'] = 'development';
    const { response } = await run('/pricing');

    expect(response.headers.get(ENFORCED)).toContain("'unsafe-eval'");
  });
});

describe('redirects carry the policy too', () => {
  it.each([
    ['the login bounce', '/dashboard'],
    ['the language hint', '/pricing?lang=es'],
  ])('%s', async (_label, path) => {
    const { response } = await run(path);

    expect(response.status).toBe(307);
    expect(response.headers.get(ENFORCED)).toContain("'strict-dynamic'");
    expect(response.headers.get(REPORT_ONLY)).toBeNull();
  });
});

describe('/api/** gets no policy and no nonce, and keeps none the client sent', () => {
  it.each<[string, Init]>([
    ['/api', {}],
    ['/api/alerts', {}],
    [
      '/api/alerts',
      {
        method: 'POST',
        headers: { host: 'davintrade.app', origin: ORIGIN },
      },
    ],
    ['/api/webhooks/stripe', { method: 'POST' }],
    ['/th/api/alerts', {}],
    ['//api/alerts', {}],
    ['/%61pi/alerts', {}],
    ['/th/%61pi/alerts', {}],
  ])('%s %j', async (path, init) => {
    const { response, seen } = await run(path, {
      ...init,
      headers: { ...init.headers, ...SPOOFED },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get(REPORT_ONLY)).toBeNull();
    expect(response.headers.get(ENFORCED)).toBeNull();
    expect(seen['x-nonce']).toBeUndefined();
    expect(seen[ENFORCED]).toBeUndefined();
    expect(seen[REPORT_ONLY]).toBeUndefined();
    expect(seen['user-agent']).toBe('jest');
  });

  it('a refused cross-origin POST is still a plain 403', async () => {
    const { response } = await run('/api/alerts', {
      method: 'POST',
      headers: { origin: 'https://evil.com' },
    });

    expect(response.status).toBe(403);
    expect(response.headers.get(REPORT_ONLY)).toBeNull();
    expect(response.headers.get(ENFORCED)).toBeNull();
  });
});
