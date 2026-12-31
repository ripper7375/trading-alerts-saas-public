/**
 * @jest-environment node
 */

/**
 * Reseller admin routes (Milestones 3 and 4): a source scan plus the forwarding helper's behaviour.
 *
 *  - every `/api/admin/resellers/**` route calls `requireAdmin()` BEFORE any database or ops call;
 *  - the five Step-Up routes (payout reveal, settlement confirm / refund, breach termination, and
 *    the View Bonus decision `bonus-claims/[claimId]`) validate the body first, forward to
 *    money-service, and have NO local fallback (no write, no feature-flag branch, no ops import);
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
  'app/api/admin/resellers/[id]/codes/report-sold/route.ts',
  'app/api/admin/resellers/[id]/codes/route.ts',
  'app/api/admin/resellers/[id]/contracts/[contractId]/document/route.ts',
  'app/api/admin/resellers/[id]/contracts/[contractId]/draft-docx/route.ts',
  'app/api/admin/resellers/[id]/contracts/[contractId]/serve-notice/route.ts',
  'app/api/admin/resellers/[id]/contracts/[contractId]/terminate-breach/route.ts',
  'app/api/admin/resellers/[id]/contracts/route.ts',
  'app/api/admin/resellers/[id]/payout-details/reveal/route.ts',
  'app/api/admin/resellers/[id]/payout-wallet/route.ts',
  'app/api/admin/resellers/[id]/public-listing/route.ts',
  'app/api/admin/resellers/[id]/route.ts',
  'app/api/admin/resellers/[id]/settlements/route.ts',
  'app/api/admin/resellers/[id]/videos/route.ts',
  'app/api/admin/resellers/applications/[id]/checklist/route.ts',
  'app/api/admin/resellers/applications/[id]/decide/route.ts',
  'app/api/admin/resellers/applications/[id]/document/route.ts',
  'app/api/admin/resellers/applications/[id]/onboard/route.ts',
  'app/api/admin/resellers/applications/[id]/reveal/route.ts',
  'app/api/admin/resellers/applications/[id]/route.ts',
  'app/api/admin/resellers/applications/[id]/verify-phone/route.ts',
  'app/api/admin/resellers/applications/route.ts',
  'app/api/admin/resellers/bonus-claims/[claimId]/route.ts',
  'app/api/admin/resellers/bonus-claims/[claimId]/screenshot/route.ts',
  'app/api/admin/resellers/bonus-claims/[claimId]/retry-ai/route.ts',
  'app/api/admin/resellers/bonus-claims/batch-decide/route.ts',
  'app/api/admin/resellers/bonus-claims/queue/route.ts',
  'app/api/admin/resellers/codes/[codeId]/revoke/route.ts',
  // claim on redeem: releasing a registration, and buyers' reports of suspect codes
  'app/api/admin/resellers/codes/[codeId]/release-claim/route.ts',
  'app/api/admin/resellers/code-reports/route.ts',
  'app/api/admin/resellers/code-reports/[reportId]/route.ts',
  // problem cases: the appeal queue, the decision, the buyer's slip, the debt, and who owes what
  'app/api/admin/resellers/obligations/route.ts',
  'app/api/admin/resellers/problem-cases/route.ts',
  'app/api/admin/resellers/problem-cases/[caseId]/route.ts',
  'app/api/admin/resellers/problem-cases/[caseId]/slip/route.ts',
  'app/api/admin/resellers/problem-cases/[caseId]/debt-settled/route.ts',
  'app/api/admin/resellers/problem-cases/[caseId]/debt-waived/route.ts',
  'app/api/admin/resellers/crypto-ledger/import/route.ts',
  'app/api/admin/resellers/crypto-ledger/route.ts',
  'app/api/admin/resellers/payout-batches/[batchId]/[action]/route.ts',
  'app/api/admin/resellers/payout-batches/[batchId]/route.ts',
  'app/api/admin/resellers/payout-batches/preview/route.ts',
  'app/api/admin/resellers/payout-batches/route.ts',
  'app/api/admin/resellers/reports/export/route.ts',
  // ratings and reviews: the moderation queues and the decision
  'app/api/admin/resellers/reviews/route.ts',
  'app/api/admin/resellers/reviews/[reviewId]/route.ts',
  'app/api/admin/resellers/reports/summary/route.ts',
  'app/api/admin/resellers/route.ts',
  'app/api/admin/resellers/settlements/[settlementId]/confirm/route.ts',
  'app/api/admin/resellers/settlements/[settlementId]/refund/route.ts',
  'app/api/admin/resellers/settlements/[settlementId]/reject/route.ts',
  'app/api/admin/resellers/settlements/[settlementId]/slip/route.ts',
  'app/api/admin/resellers/videos/[videoId]/ad-code/reveal/route.ts',
  'app/api/admin/resellers/videos/[videoId]/bonus-claim/route.ts',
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
  it('is exactly the 54 documented routes (6 from problem cases, 15 from Milestone 3, 6 from Milestone 4, 2 from the pre-merge polish, 1 from Milestone 6a, 2 from Milestone 6b, 8 from Milestone 6c, 1 from the payout-wallet hardening, 1 from Milestone 6d, 3 from View Bonus v2 M2, 4 from View Bonus v2 M4, 3 from claim on redeem, 2 from ratings and reviews)', () => {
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
  [
    'app/api/admin/resellers/bonus-claims/[claimId]/route.ts',
    '/v1/reseller/bonus-claims/',
    true,
  ],
  [
    'app/api/admin/resellers/[id]/payout-wallet/route.ts',
    '/v1/reseller/resellers/',
    true,
  ],
  [
    'app/api/admin/resellers/bonus-claims/batch-decide/route.ts',
    '/v1/reseller/bonus-claims/batch-decide',
    true,
  ],
  [
    'app/api/admin/resellers/payout-batches/[batchId]/[action]/route.ts',
    '/v1/reseller/payout-batches/',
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

describe('the View Bonus decision route (Milestone 4)', () => {
  const file = 'app/api/admin/resellers/bonus-claims/[claimId]/route.ts';
  const source = read(file)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

  it('is a PATCH only, and forwards to the money-service decide endpoint with the encoded claim id', () => {
    expect(source).toMatch(/export async function PATCH\b/);
    expect(source).not.toMatch(/export async function (GET|POST|PUT|DELETE)\b/);
    expect(source).toContain(
      '`/v1/reseller/bonus-claims/${encodeURIComponent(claimId)}/decide`'
    );
  });

  it('has NO local fallback: no prisma, no ops module, no storage, no audit write', () => {
    expect(source).not.toMatch(/prisma|@\/lib\/db/);
    expect(source).not.toMatch(/-ops'|reseller\/(storage|audit)'/);
    expect(source).not.toMatch(
      /\.(update|updateMany|create|createMany|delete|deleteMany|upsert|\$transaction)\(/
    );
  });

  it('validates with the bonus decision schema before forwarding the VALIDATED value', () => {
    expect(source).toContain('parseJsonBody(request, bonusDecisionSchema)');
    expect(source).toMatch(
      /forwardPrivileged\(\s*request,\s*`[^`]+`,\s*input\s*\)/
    );
    expect(source.indexOf('requireAdmin()')).toBeLessThan(
      source.indexOf('parseJsonBody(')
    );
  });
});

describe('the batch approval route (View Bonus v2 M2)', () => {
  const source = read(
    'app/api/admin/resellers/bonus-claims/batch-decide/route.ts'
  )
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

  it('is a POST only, needs an Idempotency-Key and validates before the drift check', () => {
    expect(source).toMatch(/export async function POST\b/);
    expect(source).not.toMatch(
      /export async function (GET|PATCH|PUT|DELETE)\b/
    );
    expect(source).toContain("request.headers.get('Idempotency-Key')");
    expect(source).toContain(
      'parseJsonBody(request, bonusBatchDecisionSchema)'
    );
    expect(source.indexOf('parseJsonBody(')).toBeLessThan(
      source.indexOf('checkBatchAgainstReviews(')
    );
  });

  it('has no local decision: it forwards APPROVE and writes nothing', () => {
    expect(source).not.toMatch(/prisma|@\/lib\/db/);
    expect(source).not.toMatch(/'PAY'/);
    expect(source).not.toMatch(
      /\.(update|updateMany|create|createMany|delete|deleteMany|upsert|\$transaction)\(/
    );
  });
});

describe('Milestone 4 routes that read or write nothing privileged', () => {
  it('the ad-code reveal route reveals through video-ops only and answers via adminJson (no-store)', () => {
    const source = read(
      'app/api/admin/resellers/videos/[videoId]/ad-code/reveal/route.ts'
    );
    expect(source).toContain('revealAdCode(');
    expect(source).not.toMatch(/decryptPaymentDetails|prisma\./);
    expect(source).toContain('adminJson(revealed)');
    // POST only: a plaintext secret never sits behind a cacheable GET
    expect(source).not.toMatch(/export async function GET\b/);
  });

  it('the reveal is reachable from exactly one route', () => {
    const users = ROUTES.filter((f) => /revealAdCode\(/.test(read(f)));
    expect(users).toEqual([
      'app/api/admin/resellers/videos/[videoId]/ad-code/reveal/route.ts',
    ]);
  });

  it('the screenshot route signs through the analytics prefix helper (no raw key leaves)', () => {
    const source = read(
      'app/api/admin/resellers/bonus-claims/[claimId]/screenshot/route.ts'
    );
    expect(source).toContain('signBonusScreenshot(');
    expect(source).not.toMatch(/screenshotKey/);
  });

  it('the report route only reads', () => {
    const source = read(
      'app/api/admin/resellers/reports/summary/route.ts'
    ).replace(/\/\*[\s\S]*?\*\//g, '');
    expect(source).toContain('buildResellerReport(');
    expect(source).not.toMatch(
      /export async function (POST|PATCH|PUT|DELETE)\b/
    );
    expect(source).not.toMatch(
      /\.(update|updateMany|create|createMany|delete|deleteMany|upsert|\$transaction)\(/
    );
  });

  it('the bonus-claim upload and the videos route spend no Step-Up token', () => {
    for (const f of [
      'app/api/admin/resellers/videos/[videoId]/bonus-claim/route.ts',
      'app/api/admin/resellers/[id]/videos/route.ts',
    ]) {
      expect(read(f)).not.toMatch(
        /forwardPrivileged|X-Payout-Step-Up|withStepUp|StepUp/
      );
    }
  });
});

describe('the pre-merge polish routes', () => {
  it('report-sold validates a strict body, passes the admin as actor and writes through reportCodesSold only', () => {
    const source = read(
      'app/api/admin/resellers/[id]/codes/report-sold/route.ts'
    );
    expect(source).toContain('parseJsonBody(request, reportSoldSchema)');
    expect(source).toContain("actorRole: 'ADMIN'");
    expect(source).toContain('resellerId: id');
    expect(source).toContain('adminJson(result)');
    expect(source).not.toMatch(/prisma|forwardPrivileged|StepUp/);
    expect(source.indexOf('requireAdmin()')).toBeLessThan(
      source.indexOf('parseJsonBody(')
    );
  });

  it('draft-docx is GET only, scopes the contract to the reseller in the path, audits and never caches', () => {
    const file =
      'app/api/admin/resellers/[id]/contracts/[contractId]/draft-docx/route.ts';
    const source = read(file)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    expect(source).toMatch(/export async function GET\b/);
    expect(source).not.toMatch(
      /export async function (POST|PATCH|PUT|DELETE)\b/
    );
    expect(source).toContain('contract.resellerId !== id');
    expect(source).toContain('CONTRACT_DRAFT_DOWNLOADED');
    expect(source).toContain('...NO_STORE');
    expect(source).toContain(
      "'application/vnd.openxmlformats-officedocument.wordprocessingml.document'"
    );
    expect(source).toMatch(/Content-Disposition.*attachment; filename=/);
    // the stored hash must equal the recomputed one, and the audit row names no plaintext secret
    expect(source).toContain(
      'computeScheduleASha256(terms) !== contract.scheduleASha256'
    );
    expect(source).not.toMatch(/signedDocumentKey|decryptPaymentDetails/);
    expect(source.indexOf('requireAdmin()')).toBeLessThan(
      source.indexOf('prisma.')
    );
  });

  it('the .docx templates are bundled and traced into the draft-docx function', () => {
    for (const name of [
      'DavinTrade_LLC_Reseller_Agreement_EN-v3.docx',
      'DavinTrade_LLC_Reseller_Agreement_TH-v3.docx',
    ]) {
      expect(
        fs.existsSync(path.join(ROOT, 'lib/reseller/templates', name))
      ).toBe(true);
    }
    const config = read('next.config.js');
    expect(config).toContain('outputFileTracingIncludes');
    expect(config).toContain(
      "'/api/admin/resellers/[id]/contracts/[contractId]/draft-docx'"
    );
    expect(config).toContain("'./lib/reseller/templates/*.docx'");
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
