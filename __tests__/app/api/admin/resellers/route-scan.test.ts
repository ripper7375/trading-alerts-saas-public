/**
 * @jest-environment node
 */

/**
 * Reseller admin routes (Milestone 3): a source scan plus the forwarding helper's behaviour.
 *
 *  - every `/api/admin/resellers/**` route calls `requireAdmin()` BEFORE any database or ops call;
 *  - the four Step-Up routes (payout reveal, settlement confirm / refund, breach termination)
 *    validate the body first, forward to money-service, and have NO local fallback (no write,
 *    no feature-flag branch);
 *  - settlement creation (step 1) never touches Step-Up;
 *  - answers are `no-store`.
 */

import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const BASE = 'app/api/admin/resellers';

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), {
    withFileTypes: true,
  })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) walk(rel, out);
    else if (entry.name === 'route.ts') out.push(rel);
  }
  return out;
}

const ROUTES = walk(BASE).sort();
const read = (file: string): string =>
  fs.readFileSync(path.join(ROOT, file), 'utf8');

const EXPECTED = [
  'app/api/admin/resellers/[id]/batches/route.ts',
  'app/api/admin/resellers/[id]/codes/route.ts',
  'app/api/admin/resellers/[id]/contracts/[contractId]/document/route.ts',
  'app/api/admin/resellers/[id]/contracts/[contractId]/serve-notice/route.ts',
  'app/api/admin/resellers/[id]/contracts/[contractId]/terminate-breach/route.ts',
  'app/api/admin/resellers/[id]/contracts/route.ts',
  'app/api/admin/resellers/[id]/payout-details/reveal/route.ts',
  'app/api/admin/resellers/[id]/route.ts',
  'app/api/admin/resellers/[id]/settlements/route.ts',
  'app/api/admin/resellers/codes/[codeId]/revoke/route.ts',
  'app/api/admin/resellers/route.ts',
  'app/api/admin/resellers/settlements/[settlementId]/confirm/route.ts',
  'app/api/admin/resellers/settlements/[settlementId]/refund/route.ts',
  'app/api/admin/resellers/settlements/[settlementId]/reject/route.ts',
  'app/api/admin/resellers/settlements/[settlementId]/slip/route.ts',
].sort();

/** Names that reach the database: prisma itself and everything imported from an `*-ops` module. */
function dbTouchers(source: string): string[] {
  const names = ['prisma.'];
  for (const m of source.matchAll(
    /import\s*\{([^}]*)\}\s*from\s*'@\/lib\/reseller\/[\w-]+-ops'/g
  )) {
    for (const part of (m[1] ?? '').split(',')) {
      const name = part
        .trim()
        .split(/\s+as\s+/)
        .pop();
      if (name) names.push(`${name}(`);
    }
  }
  for (const m of source.matchAll(
    /import\s*\{([^}]*)\}\s*from\s*'@\/lib\/reseller\/(?:audit|storage)'/g
  )) {
    for (const part of (m[1] ?? '').split(',')) {
      const name = part.trim();
      if (/^(writeResellerAudit|signResellerObject)$/.test(name))
        names.push(`${name}(`);
    }
  }
  return names;
}

describe('the route set', () => {
  it('is exactly the 15 documented routes', () => {
    expect(ROUTES).toEqual(EXPECTED);
  });
});

describe.each(ROUTES)('%s', (file) => {
  const source = read(file);

  it('calls requireAdmin() before any database or ops access', () => {
    const guard = source.indexOf('await requireAdmin()');
    expect(guard).toBeGreaterThan(-1);
    for (const toucher of dbTouchers(source)) {
      const first = source.indexOf(toucher);
      if (first === -1) continue;
      // an import line also contains the name: look only past the imports
      const body = source.slice(source.indexOf('export async function'));
      const at = body.indexOf(toucher);
      if (at === -1) continue;
      expect({
        toucher,
        afterGuard: body.indexOf('await requireAdmin()') < at,
      }).toEqual({
        toucher,
        afterGuard: true,
      });
    }
  });

  it('never trusts a client session (no getServerSession) and never returns an un-cached body', () => {
    expect(source).not.toMatch(/getServerSession/);
    expect(source).not.toMatch(/NextResponse\.json\(/); // all answers go through adminJson (no-store)
  });
});

const PRIVILEGED: Array<[string, string, boolean]> = [
  [
    'app/api/admin/resellers/[id]/payout-details/reveal/route.ts',
    '/v1/reseller/resellers/',
    false,
  ],
  [
    'app/api/admin/resellers/settlements/[settlementId]/confirm/route.ts',
    '/v1/reseller/settlements/',
    true,
  ],
  [
    'app/api/admin/resellers/settlements/[settlementId]/refund/route.ts',
    '/v1/reseller/settlements/',
    true,
  ],
  [
    'app/api/admin/resellers/[id]/contracts/[contractId]/terminate-breach/route.ts',
    '/v1/reseller/contracts/',
    true,
  ],
];

describe.each(PRIVILEGED)('Step-Up route %s', (file, moneyPath, hasBody) => {
  const full = read(file);
  // code only: the header comment may say "no local fallback"
  const source = full
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

  it('forwards to money-service and has no local fallback', () => {
    expect(source).toContain('forwardPrivileged(');
    expect(source).toContain(moneyPath);
    expect(source).not.toMatch(
      /\.(update|updateMany|create|createMany|delete|deleteMany|upsert|\$transaction)\(/
    );
    expect(source).not.toMatch(
      /shouldUseMoneyService|MIGRATE_WRITE_APIS|local fallback:/i
    );
    expect(source).not.toMatch(/decryptPaymentDetails|paymentDetailsForWrite/);
  });

  it('validates the body with zod BEFORE forwarding', () => {
    if (!hasBody) return;
    expect(source.indexOf('parseJsonBody(')).toBeGreaterThan(-1);
    expect(source.indexOf('parseJsonBody(')).toBeLessThan(
      source.indexOf('forwardPrivileged(')
    );
  });
});

describe('settlement creation (step 1)', () => {
  const source = read('app/api/admin/resellers/[id]/settlements/route.ts');
  it('spends no Step-Up token and forwards nothing', () => {
    expect(source).not.toMatch(
      /forwardPrivileged|X-Payout-Step-Up|withStepUp|StepUp/
    );
  });
});

describe('forwardPrivileged and handleAdminError', () => {
  const mockForward = jest.fn();
  jest.mock('server-only', () => ({}));
  jest.mock('@/lib/money-service/write-routes', () => {
    class MoneyServiceError extends Error {
      constructor(
        public status: number,
        public body: Record<string, unknown>
      ) {
        super('money');
      }
    }
    return {
      MoneyServiceError,
      forwardWriteRequestToMoneyService: (...a: unknown[]) => mockForward(...a),
    };
  });
  jest.mock('@/lib/auth/session', () => ({ requireAdmin: jest.fn() }));

  beforeEach(() => mockForward.mockReset());

  it('forwards only the validated body, the step-up token and the idempotency key', async () => {
    const { NextRequest } = await import('next/server');
    const { forwardPrivileged } = await import('@/lib/reseller/admin-api');
    mockForward.mockResolvedValue({ ok: true });

    const request = new NextRequest('http://localhost/api/admin/resellers/x', {
      method: 'POST',
      headers: {
        cookie: 'session=secret',
        authorization: 'Bearer browser-token',
        'x-payout-step-up': 'tok',
        'idempotency-key': 'idem-1',
      },
      body: JSON.stringify({ raw: 'unvalidated', reason: 'x' }),
    });
    const response = await forwardPrivileged(request, '/v1/reseller/x', {
      reason: 'validated',
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ ok: true });
    const [forwarded, pathArg, options] = mockForward.mock.calls[0] as [
      Request,
      string,
      { forwardHeaders: string[] },
    ];
    expect(pathArg).toBe('/v1/reseller/x');
    expect(options.forwardHeaders).toEqual(['X-Payout-Step-Up']);
    expect(await forwarded.text()).toBe(
      JSON.stringify({ reason: 'validated' })
    );
    expect(forwarded.headers.get('x-payout-step-up')).toBe('tok');
    expect(forwarded.headers.get('idempotency-key')).toBe('idem-1');
    // the browser's own cookie and Authorization never cross
    expect(forwarded.headers.get('cookie')).toBeNull();
    expect(forwarded.headers.get('authorization')).toBeNull();
  });

  it('passes a money-service refusal (status and body) straight back', async () => {
    const { MoneyServiceError } = await import(
      '@/lib/money-service/write-routes'
    );
    const { handleAdminError } = await import('@/lib/reseller/admin-api');
    const response = handleAdminError(
      new MoneyServiceError(403, {
        error: 'step up',
        code: 'PAYOUT_STEP_UP_REQUIRED',
      }),
      'test'
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: 'step up',
      code: 'PAYOUT_STEP_UP_REQUIRED',
    });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('maps a pricing-unset error to 503 RESELLER_PRICING_UNSET and hides unknown errors', async () => {
    const { ResellerPricingUnsetError } = await import('@/lib/reseller/config');
    const { handleAdminError } = await import('@/lib/reseller/admin-api');
    const unset = handleAdminError(
      new ResellerPricingUnsetError(['reseller_wholesale_price_usd']),
      't'
    );
    expect(unset.status).toBe(503);
    expect((await unset.json()).code).toBe('RESELLER_PRICING_UNSET');

    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const unknown = handleAdminError(
      new Error('relation "ResellerCode" does not exist'),
      't'
    );
    expect(unknown.status).toBe(500);
    expect(JSON.stringify(await unknown.json())).not.toContain('relation');
  });
});
