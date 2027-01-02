/**
 * @jest-environment node
 *
 * CODE-11 (WS-18 Stage 2): the nonce-based Content-Security-Policy that
 * proxy.ts enforces on pages. next.config.js keeps a static one for /api/**
 * and the paths the proxy skips, so this file holds the two together: the
 * nonce policy must be that policy with one thing changed, `'unsafe-inline'`
 * in script-src.
 */
import { getScriptNonceFromHeaders } from 'next/dist/server/app-render/get-script-nonce-from-header';

import {
  CSP_HEADER,
  CSP_REPORT_ONLY_HEADER,
  NONCE_HEADER,
  buildContentSecurityPolicy,
  generateCspNonce,
  r2EvidenceOrigin,
  r2RemittanceOrigin,
} from '@/lib/security/csp';

type Header = { key: string; value: string };
type HeaderRule = { source: string; headers: Header[] };
type NextConfigFile = { headers: () => Promise<HeaderRule[]> };

/** The static policy next.config.js sends on /api/** for this NODE_ENV. */
async function staticPolicy(
  nodeEnv: 'production' | 'development'
): Promise<string> {
  const original = process.env['NODE_ENV'];
  Reflect.set(process.env, 'NODE_ENV', nodeEnv);
  try {
    let loaded: NextConfigFile | undefined;
    jest.isolateModules(() => {
      loaded = require('../../../next.config.js') as NextConfigFile;
    });
    const rules = await (loaded as NextConfigFile).headers();
    const values = rules.flatMap((rule) =>
      rule.headers
        .filter((h) => h.key === 'Content-Security-Policy')
        .map((h) => ({ source: rule.source, value: h.value }))
    );
    const value = values.find((v) => v.source === '/api/:path*')?.value;
    if (!value) throw new Error('next.config.js sends no CSP on /api/:path*');
    // one static policy, however many sources carry it
    expect(new Set(values.map((v) => v.value))).toEqual(new Set([value]));
    return value;
  } finally {
    if (original === undefined) {
      Reflect.deleteProperty(process.env, 'NODE_ENV');
    } else {
      Reflect.set(process.env, 'NODE_ENV', original);
    }
  }
}

const directive = (csp: string, name: string): string => {
  const found = csp.split('; ').find((part) => part.startsWith(`${name} `));
  if (!found) throw new Error(`CSP has no ${name} directive`);
  return found;
};

const HOSTS =
  'https://js.stripe.com https://checkout.stripe.com https://s3.tradingview.com https://challenges.cloudflare.com https://connect.facebook.net';

const ENVIRONMENTS = [
  ['production', true],
  ['development', false],
] as const;

describe('header names', () => {
  it('are the ones Next.js and the browser read', () => {
    expect(NONCE_HEADER).toBe('x-nonce');
    expect(CSP_HEADER).toBe('Content-Security-Policy');
    expect(CSP_REPORT_ONLY_HEADER).toBe('Content-Security-Policy-Report-Only');
  });
});

describe('generateCspNonce', () => {
  it('is a base64-encoded random UUID', () => {
    expect(atob(generateCspNonce())).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
  });

  it('is different every time', () => {
    const nonces = new Set(Array.from({ length: 200 }, generateCspNonce));

    expect(nonces.size).toBe(200);
  });
});

describe('buildContentSecurityPolicy', () => {
  it('builds the production script-src: nonce and strict-dynamic, hosts as fallback', () => {
    const csp = buildContentSecurityPolicy('abc123', { isProduction: true });

    expect(directive(csp, 'script-src')).toBe(
      `script-src 'self' 'nonce-abc123' 'strict-dynamic' ${HOSTS}`
    );
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it("adds 'unsafe-eval' outside production only", () => {
    const csp = buildContentSecurityPolicy('abc123', { isProduction: false });

    expect(directive(csp, 'script-src')).toBe(
      `script-src 'self' 'nonce-abc123' 'strict-dynamic' 'unsafe-eval' ${HOSTS}`
    );
  });

  it.each(ENVIRONMENTS)(
    "has no 'unsafe-inline' in script-src and keeps it in style-src (%s)",
    (_name, isProduction) => {
      const csp = buildContentSecurityPolicy('abc123', { isProduction });

      expect(directive(csp, 'script-src')).not.toContain("'unsafe-inline'");
      expect(directive(csp, 'style-src')).toBe(
        "style-src 'self' 'unsafe-inline'"
      );
    }
  );

  it.each(ENVIRONMENTS)(
    'is the static next.config.js policy with only that change (%s)',
    async (nodeEnv, isProduction) => {
      const fixed = await staticPolicy(nodeEnv);
      const expected = fixed
        .split('; ')
        .map((part) =>
          part.startsWith('script-src ')
            ? part.replace("'unsafe-inline'", "'nonce-abc123' 'strict-dynamic'")
            : part
        )
        .join('; ');

      expect(expected).not.toBe(fixed);
      expect(buildContentSecurityPolicy('abc123', { isProduction })).toBe(
        expected
      );
    }
  );

  it.each(ENVIRONMENTS)('keeps the Meta Pixel origins (%s)', (_name, prod) => {
    const csp = buildContentSecurityPolicy('abc123', { isProduction: prod });
    const has = (name: string, origin: string) =>
      directive(csp, name).split(' ').includes(origin);

    expect(has('script-src', 'https://connect.facebook.net')).toBe(true);
    expect(has('img-src', 'https://www.facebook.com')).toBe(true);
    expect(has('connect-src', 'https://www.facebook.com')).toBe(true);
  });

  it('carries a nonce that Next.js reads back from a Report-Only request header', () => {
    const nonce = generateCspNonce();
    const policy = buildContentSecurityPolicy(nonce, { isProduction: true });

    expect(
      getScriptNonceFromHeaders({
        'content-security-policy-report-only': policy,
      })
    ).toBe(nonce);
  });
});

describe('the reseller evidence bucket origin (View Bonus v2 M2)', () => {
  const ACCOUNT = '0123456789abcdef0123456789abcdef';
  const saved = {
    bucket: process.env['R2_RESELLER_BUCKET'],
    account: process.env['R2_ACCOUNT_ID'],
  };
  const restore = (name: string, value: string | undefined): void => {
    if (value === undefined) Reflect.deleteProperty(process.env, name);
    else process.env[name] = value;
  };
  afterEach(() => {
    restore('R2_RESELLER_BUCKET', saved.bucket);
    restore('R2_ACCOUNT_ID', saved.account);
  });

  it.each(ENVIRONMENTS)(
    'is the exact bucket host in both policies, never a wildcard (%s)',
    async (nodeEnv, isProduction) => {
      process.env['R2_RESELLER_BUCKET'] = 'reseller-evidence';
      process.env['R2_ACCOUNT_ID'] = ACCOUNT;
      const origin = `https://reseller-evidence.${ACCOUNT}.r2.cloudflarestorage.com`;

      expect(r2EvidenceOrigin()).toBe(origin);
      const nonce = buildContentSecurityPolicy('abc123', { isProduction });
      const fixed = await staticPolicy(nodeEnv);
      for (const csp of [nonce, fixed]) {
        expect(directive(csp, 'connect-src').split(' ')).toContain(origin);
        expect(csp).not.toContain('*.r2.cloudflarestorage.com');
        // only connect-src: no media-src, the admin viewer opens a new tab
        expect(csp.split(origin)).toHaveLength(2);
        expect(csp).not.toContain('media-src');
      }
    }
  );

  it.each([
    ['unset', undefined, ACCOUNT],
    ['a bucket with a space', 'a b', ACCOUNT],
    ['a bucket with a dot', 'a.b', ACCOUNT],
    ['an injected directive', "x; script-src 'unsafe-inline'", ACCOUNT],
    ['no account', 'reseller-evidence', undefined],
  ])('adds nothing for %s', async (_name, bucket, account) => {
    restore('R2_RESELLER_BUCKET', bucket);
    restore('R2_ACCOUNT_ID', account);
    expect(r2EvidenceOrigin()).toBeNull();
    const nonce = buildContentSecurityPolicy('abc123', { isProduction: true });
    const fixed = await staticPolicy('production');
    expect(nonce).not.toContain('r2.cloudflarestorage.com');
    expect(fixed).not.toContain('r2.cloudflarestorage.com');
  });
});

describe('the remittance proof bucket origin (Remittance Agent M4b)', () => {
  const ACCOUNT = '0123456789abcdef0123456789abcdef';
  const names = [
    'R2_REMITTANCE_BUCKET',
    'R2_RESELLER_BUCKET',
    'R2_ACCOUNT_ID',
  ] as const;
  const saved = names.map((name) => [name, process.env[name]] as const);
  afterEach(() => {
    for (const [name, value] of saved) {
      if (value === undefined) Reflect.deleteProperty(process.env, name);
      else process.env[name] = value;
    }
  });

  it.each([
    ['production', true],
    ['development', false],
  ] as const)(
    'is the exact bucket host, in connect-src only, of both policies (%s)',
    async (nodeEnv, isProduction) => {
      process.env['R2_REMITTANCE_BUCKET'] = 'remittance-files';
      process.env['R2_RESELLER_BUCKET'] = 'reseller-evidence';
      process.env['R2_ACCOUNT_ID'] = ACCOUNT;
      const origin = `https://remittance-files.${ACCOUNT}.r2.cloudflarestorage.com`;

      expect(r2RemittanceOrigin()).toBe(origin);
      const nonce = buildContentSecurityPolicy('abc123', { isProduction });
      const fixed = await staticPolicy(nodeEnv);
      for (const csp of [nonce, fixed]) {
        const connect = directive(csp, 'connect-src').split(' ');
        expect(connect).toContain(origin);
        expect(connect).toContain(r2EvidenceOrigin());
        // Proofs open in a new tab: never img-src, and never a wildcard.
        expect(csp.split(origin)).toHaveLength(2);
        expect(csp).not.toContain('*.r2.cloudflarestorage.com');
      }
    }
  );

  it.each([
    ['unset', undefined, ACCOUNT],
    ['an injected directive', 'x; img-src *', ACCOUNT],
    ['no account', 'remittance-files', undefined],
  ])('adds nothing for %s', async (_name, bucket, account) => {
    Reflect.deleteProperty(process.env, 'R2_RESELLER_BUCKET');
    for (const [name, value] of [
      ['R2_REMITTANCE_BUCKET', bucket],
      ['R2_ACCOUNT_ID', account],
    ] as const) {
      if (value === undefined) Reflect.deleteProperty(process.env, name);
      else process.env[name] = value;
    }
    expect(r2RemittanceOrigin()).toBeNull();
    const nonce = buildContentSecurityPolicy('abc123', { isProduction: true });
    const fixed = await staticPolicy('production');
    expect(nonce).not.toContain('r2.cloudflarestorage.com');
    expect(fixed).not.toContain('r2.cloudflarestorage.com');
  });
});
