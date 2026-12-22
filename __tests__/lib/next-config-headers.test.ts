/**
 * @jest-environment node
 *
 * T2-e: the security headers `next.config.js` sends, in production and in
 * development (HDR-01, HDR-02, HDR-07).
 *
 * Production drops 'unsafe-eval' and the local development service
 * (localhost:3001) from the CSP; development keeps both (React's debugging
 * needs eval there). The legacy X-XSS-Protection header is sent in neither.
 *
 * WS-18 Stage 2: this static CSP goes only where proxy.ts sends no nonce policy
 * (/api/** and the paths its matcher skips). Headers are resolved with Next's
 * own route matching, path by path.
 */
jest.mock('next-auth/jwt', () => ({
  getToken: jest.fn().mockResolvedValue(null),
}));

import {
  unstable_doesMiddlewareMatch,
  unstable_getResponseFromNextConfig,
} from 'next/experimental/testing/server';
import { NextRequest } from 'next/server';

import { SUPPORTED_COUNTRY_PREFIXES } from '@/lib/i18n/locale-resolver';
import { config as proxyConfig, proxy } from '@/proxy';

type NextConfigFile = NonNullable<
  Parameters<typeof unstable_getResponseFromNextConfig>[0]['nextConfig']
>;

const PRODUCTION_ONLY_BANS = [
  "'unsafe-eval'",
  'localhost:3001',
  'ws://localhost',
  'http://localhost',
];

const ORIGIN_UNDER_TEST = 'https://davintrade.app';

/** A path that the proxy gives no nonce policy to, so it shows the static one. */
const STATIC_CSP_PATH = '/api/health';

/** The response headers next.config.js puts on this path. */
async function headersFor(
  nodeEnv: 'production' | 'development',
  path: string = STATIC_CSP_PATH
): Promise<Headers> {
  const original = process.env['NODE_ENV'];
  Reflect.set(process.env, 'NODE_ENV', nodeEnv);
  try {
    let loaded: NextConfigFile | undefined;
    jest.isolateModules(() => {
      loaded = require('../../next.config.js') as NextConfigFile;
    });
    const response = await unstable_getResponseFromNextConfig({
      url: `${ORIGIN_UNDER_TEST}${path}`,
      nextConfig: loaded as NextConfigFile,
    });
    return response.headers;
  } finally {
    if (original === undefined) {
      Reflect.deleteProperty(process.env, 'NODE_ENV');
    } else {
      Reflect.set(process.env, 'NODE_ENV', original);
    }
  }
}

function directive(csp: string, name: string): string {
  const found = csp
    .split('; ')
    .find((part) => part === name || part.startsWith(`${name} `));
  if (!found) throw new Error(`CSP has no ${name} directive`);
  return found;
}

describe('security headers: production', () => {
  let headers: Headers;
  beforeAll(async () => {
    headers = await headersFor('production');
  });

  it('sends no X-XSS-Protection', () => {
    expect(headers.has('X-XSS-Protection')).toBe(false);
  });

  it('sends two-year HSTS with subdomains and preload', () => {
    expect(headers.get('Strict-Transport-Security')).toBe(
      'max-age=63072000; includeSubDomains; preload'
    );
  });

  it('has no unsafe-eval and no local development origin anywhere in the CSP', () => {
    const csp = headers.get('Content-Security-Policy') as string;
    for (const banned of PRODUCTION_ONLY_BANS) {
      expect(csp).not.toContain(banned);
    }
  });

  it('keeps unsafe-inline for scripts (Next.js bootstrap) and every third-party origin', () => {
    const csp = headers.get('Content-Security-Policy') as string;
    const script = directive(csp, 'script-src');

    expect(script).toBe(
      "script-src 'self' 'unsafe-inline' https://js.stripe.com https://checkout.stripe.com https://s3.tradingview.com https://challenges.cloudflare.com https://connect.facebook.net"
    );
    const connect = directive(csp, 'connect-src');
    for (const origin of [
      'https://api.stripe.com',
      'https://operation-service-production.up.railway.app',
      'wss://operation-service-production.up.railway.app',
      'https://chat-api.davintrade.app',
      'wss://chat-api.davintrade.app',
      'https://*.vercel-analytics.com',
      'https://*.tradingview.com',
    ]) {
      expect(connect).toContain(origin);
    }
    // The visitor's country comes from the edge's GeoIP header, so the page
    // never sends their IP address to a third-party lookup service.
    expect(connect).not.toContain('https://ipapi.co');
    expect(directive(csp, 'frame-src')).toContain('https://js.stripe.com');
    expect(directive(csp, 'frame-src')).toContain(
      'https://www.tradingview-widget.com'
    );
  });

  it('keeps the rest of the headers and the framing / object restrictions', () => {
    const csp = headers.get('Content-Security-Policy') as string;

    expect(headers.get('X-Frame-Options')).toBe('SAMEORIGIN');
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('Referrer-Policy')).toBe(
      'strict-origin-when-cross-origin'
    );
    expect(headers.get('Permissions-Policy')).toContain('camera=()');
    expect(directive(csp, 'frame-ancestors')).toBe("frame-ancestors 'self'");
    expect(directive(csp, 'object-src')).toBe("object-src 'none'");
    expect(directive(csp, 'base-uri')).toBe("base-uri 'self'");
    expect(directive(csp, 'form-action')).toBe("form-action 'self'");
  });
});

describe('CODE-15: the Cloudflare Turnstile origin', () => {
  const ORIGIN = 'https://challenges.cloudflare.com';

  it.each(['production', 'development'] as const)(
    'is allowed to run its script and to be framed, in %s, and nowhere else',
    async (nodeEnv) => {
      const csp = (await headersFor(nodeEnv)).get(
        'Content-Security-Policy'
      ) as string;

      expect(directive(csp, 'script-src').split(' ')).toContain(ORIGIN);
      expect(directive(csp, 'frame-src').split(' ')).toContain(ORIGIN);
      for (const name of [
        'default-src',
        'style-src',
        'img-src',
        'font-src',
        'connect-src',
        'frame-ancestors',
        'form-action',
        'base-uri',
        'object-src',
      ]) {
        expect(directive(csp, name)).not.toContain('cloudflare.com');
      }
    }
  );

  it('opens neither directive wider than that origin (no wildcard)', async () => {
    const csp = (await headersFor('production')).get(
      'Content-Security-Policy'
    ) as string;

    expect(directive(csp, 'script-src')).not.toMatch(/\*\.cloudflare\.com/);
    expect(directive(csp, 'frame-src')).not.toMatch(/\*\.cloudflare\.com/);
    expect(directive(csp, 'frame-src')).toContain('https://js.stripe.com');
  });
});

describe('TA-T2: the Meta Pixel origins', () => {
  it.each(['production', 'development'] as const)(
    'allows the script, the pixel image and the beacon in %s, and nowhere else',
    async (nodeEnv) => {
      const csp = (await headersFor(nodeEnv)).get(
        'Content-Security-Policy'
      ) as string;
      const has = (name: string, origin: string) =>
        directive(csp, name).split(' ').includes(origin);

      expect(has('script-src', 'https://connect.facebook.net')).toBe(true);
      expect(has('img-src', 'https://www.facebook.com')).toBe(true);
      expect(has('connect-src', 'https://www.facebook.com')).toBe(true);
      expect(csp.match(/facebook\.(net|com)/g)).toHaveLength(3);
    }
  );
});

describe('security headers: development', () => {
  let headers: Headers;
  beforeAll(async () => {
    headers = await headersFor('development');
  });

  it("keeps unsafe-eval for scripts (React's development debugging needs it)", () => {
    const csp = headers.get('Content-Security-Policy') as string;

    expect(directive(csp, 'script-src')).toBe(
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://js.stripe.com https://checkout.stripe.com https://s3.tradingview.com https://challenges.cloudflare.com https://connect.facebook.net"
    );
  });

  it('keeps the local development service in connect-src', () => {
    const csp = headers.get('Content-Security-Policy') as string;
    const connect = directive(csp, 'connect-src');

    expect(connect).toContain('http://localhost:3001');
    expect(connect).toContain('ws://localhost:3001');
  });

  it('still sends no X-XSS-Protection and the same HSTS', () => {
    expect(headers.has('X-XSS-Protection')).toBe(false);
    expect(headers.get('Strict-Transport-Security')).toBe(
      'max-age=63072000; includeSubDomains; preload'
    );
  });
});

describe('the policies differ only where intended', () => {
  it('production equals development minus unsafe-eval and the localhost origins', async () => {
    const production = (await headersFor('production')).get(
      'Content-Security-Policy'
    ) as string;
    const development = (await headersFor('development')).get(
      'Content-Security-Policy'
    ) as string;

    const stripped = development
      .replace(" 'unsafe-eval'", '')
      .replace(' http://localhost:3001 ws://localhost:3001', '');

    expect(production).toBe(stripped);
    expect(production).not.toBe(development);
  });
});

/** Pages, and look-alikes of the excluded paths: proxy.ts sends their CSP. */
const NONCE_POLICY_PATHS = [
  '/',
  '/pricing',
  '/th/pricing',
  '/login',
  '/dashboard',
  '/terminal-ads',
  '/manifest.json',
  '/api-docs',
  '/apiary',
  '/xx/api/health',
  '/png',
  '/static-page',
];

/** What proxy.ts leaves without a nonce policy: next.config.js covers these. */
const STATIC_POLICY_PATHS = [
  '/api',
  '/api/health',
  '/api/auth/session',
  '/th/api/health',
  '/favicon.ico',
  '/_next/static/chunks/app.js',
  '/_next/image',
  '/test.svg',
  '/test.png',
  '/images/a/photo.jpg',
  '/photo.jpeg',
  '/loader.gif',
  '/photo.webp',
  '/th/missing.png',
];

const OTHER_HEADERS = [
  'X-DNS-Prefetch-Control',
  'X-Frame-Options',
  'X-Content-Type-Options',
  'Referrer-Policy',
  'Strict-Transport-Security',
  'Permissions-Policy',
];

describe('WS-18: where the static CSP applies', () => {
  it.each(NONCE_POLICY_PATHS)(
    '%s gets none from next.config.js',
    async (path) => {
      const headers = await headersFor('production', path);

      expect(headers.get('Content-Security-Policy')).toBeNull();
    }
  );

  it.each(STATIC_POLICY_PATHS)('%s keeps it, unchanged', async (path) => {
    const headers = await headersFor('production', path);
    const csp = headers.get('Content-Security-Policy');

    expect(csp).toBe(
      (await headersFor('production')).get('Content-Security-Policy')
    );
    expect(csp).toContain("script-src 'self' 'unsafe-inline' ");
    for (const banned of PRODUCTION_ONLY_BANS) {
      expect(csp).not.toContain(banned);
    }
  });

  it.each([...NONCE_POLICY_PATHS, ...STATIC_POLICY_PATHS])(
    '%s still gets every other security header',
    async (path) => {
      const headers = await headersFor('production', path);

      for (const name of OTHER_HEADERS) {
        expect(headers.get(name)).toBeTruthy();
      }
    }
  );

  it('covers the API under every country prefix the proxy strips', async () => {
    expect(SUPPORTED_COUNTRY_PREFIXES.length).toBeGreaterThan(0);
    for (const prefix of SUPPORTED_COUNTRY_PREFIXES) {
      const headers = await headersFor('production', `/${prefix}/api/health`);

      expect([prefix, headers.has('Content-Security-Policy')]).toEqual([
        prefix,
        true,
      ]);
    }
  });
});

describe('WS-18: every path gets its CSP from exactly one place', () => {
  /** Whether proxy.ts, matcher included, puts a CSP on this path's response. */
  async function proxySendsCsp(path: string): Promise<boolean> {
    const url = `${ORIGIN_UNDER_TEST}${path}`;
    if (!unstable_doesMiddlewareMatch({ config: proxyConfig, url })) {
      return false;
    }
    const response = await proxy(new NextRequest(url));
    return response.headers.has('Content-Security-Policy');
  }

  it.each([
    ...NONCE_POLICY_PATHS,
    ...STATIC_POLICY_PATHS,
    ...SUPPORTED_COUNTRY_PREFIXES.map((prefix) => `/${prefix}/pricing`),
    // the matcher's odd corners: a prefix match, and an unescaped '.'
    '/_next/staticky',
    '/favicon.ico.bak',
    '/faviconXico',
    '/photo.png/child',
  ])('%s', async (path) => {
    const fromProxy = await proxySendsCsp(path);
    const fromConfig = (await headersFor('production', path)).has(
      'Content-Security-Policy'
    );

    expect({ fromProxy, fromConfig }).toEqual({
      fromProxy: !fromConfig,
      fromConfig,
    });
  });
});

describe('security headers: the reseller evidence bucket (View Bonus v2 M2)', () => {
  const saved = {
    bucket: process.env['R2_RESELLER_BUCKET'],
    account: process.env['R2_ACCOUNT_ID'],
  };
  const restore = (name: string, value: string | undefined): void => {
    if (value === undefined) Reflect.deleteProperty(process.env, name);
    else process.env[name] = value;
  };
  afterAll(() => {
    restore('R2_RESELLER_BUCKET', saved.bucket);
    restore('R2_ACCOUNT_ID', saved.account);
  });

  it('adds the exact R2 host to connect-src at build time, never a wildcard', async () => {
    process.env['R2_RESELLER_BUCKET'] = 'reseller-evidence';
    process.env['R2_ACCOUNT_ID'] = 'abc123';
    const csp = (await headersFor('production')).get(
      'Content-Security-Policy'
    ) as string;

    expect(directive(csp, 'connect-src').split(' ')).toContain(
      'https://reseller-evidence.abc123.r2.cloudflarestorage.com'
    );
    expect(csp).not.toContain('*.r2.cloudflarestorage.com');
  });

  it('adds nothing while the variables are unset', async () => {
    restore('R2_RESELLER_BUCKET', undefined);
    const csp = (await headersFor('production')).get(
      'Content-Security-Policy'
    ) as string;
    expect(csp).not.toContain('r2.cloudflarestorage.com');
  });
});
