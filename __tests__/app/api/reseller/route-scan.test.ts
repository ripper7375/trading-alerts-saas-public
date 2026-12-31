/**
 * @jest-environment node
 */

/**
 * Self-serve reseller routes (Milestone 5): a source scan.
 *
 *  - every `/api/reseller/**` route except the customer `redeem` (a signed-in user redeeming a code,
 *    not a reseller) calls `requireReseller()` FIRST, before any database or ops call;
 *  - none reads a reseller id, owner id or redirect URL from the client (path, query or body);
 *  - answers go through `portalJson` / `handlePortalError` (`Cache-Control: no-store`);
 *  - the dashboard shows no redeemer PII and no ciphertext: its builder never names them;
 *  - the checkout route has a budget, validates with zod and forwards (no local write, no Stripe SDK);
 *  - the report-sold route has a budget, validates with a strict zod body and writes only through
 *    `reportCodesSold` with the session reseller (never a reseller id from the client);
 *  - the admin-only video actions are not reachable from the portal schema.
 */

import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const BASE = 'app/api/reseller';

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

const read = (file: string): string =>
  fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');

/** Milestone 6c: the applicant is not a reseller yet, so these have their own gate (below). */
const APPLY_ROUTES = [
  `${BASE}/apply/documents/route.ts`,
  `${BASE}/apply/route.ts`,
];

/** Milestone 6d: the public directory has no session at all, so it has its own gate (below). */
const PUBLIC_ROUTES = [`${BASE}/directory/route.ts`];

/**
 * View Bonus v2 M3: the two OAuth redirect routes answer with a redirect (not JSON) and the callback
 * has to read Google's query, so they have their own gate (below).
 */
const OAUTH_ROUTES = [
  `${BASE}/integrations/youtube/callback/route.ts`,
  `${BASE}/integrations/youtube/connect/route.ts`,
];

/**
 * Claim on redeem: like `redeem`, these belong to a signed-in buyer rather than a reseller, so they
 * have their own gate (below).
 */
const BUYER_ROUTES = [
  `${BASE}/claims/route.ts`,
  `${BASE}/code-reports/route.ts`,
  // Ratings and reviews: the customer's own review
  `${BASE}/reviews/mine/route.ts`,
  // Problem cases (steps 4.5 and 6.5): the buyer's own cases, slip and appeal
  `${BASE}/problem-cases/route.ts`,
  `${BASE}/problem-cases/[caseId]/slip/route.ts`,
  `${BASE}/problem-cases/[caseId]/appeal/route.ts`,
  `${BASE}/problem-cases/[caseId]/reopen/route.ts`,
];

const PORTAL_ROUTES = walk(BASE)
  .filter(
    (f) =>
      f !== `${BASE}/redeem/route.ts` &&
      !APPLY_ROUTES.includes(f) &&
      !PUBLIC_ROUTES.includes(f) &&
      !BUYER_ROUTES.includes(f) &&
      !OAUTH_ROUTES.includes(f)
  )
  .sort();

const EXPECTED = [
  'app/api/reseller/codes/report-sold/route.ts',
  'app/api/reseller/dashboard/route.ts',
  'app/api/reseller/integrations/youtube/route.ts',
  'app/api/reseller/settlements/stripe-checkout/route.ts',
  'app/api/reseller/settlements/usdt-submit/route.ts',
  'app/api/reseller/videos/[videoId]/bonus-claim/route.ts',
  'app/api/reseller/videos/[videoId]/bonus-claim/upload-url/route.ts',
  'app/api/reseller/videos/route.ts',
  // View Bonus v2 M4: the Wise recipient of the monthly payout
  'app/api/reseller/payout-step-up/route.ts',
  'app/api/reseller/wise-recipient/requirements/refresh/route.ts',
  'app/api/reseller/wise-recipient/requirements/route.ts',
  'app/api/reseller/wise-recipient/route.ts',
  // Free sample codes M5: the reseller's own codes, and marking one handed out
  'app/api/reseller/samples/route.ts',
  'app/api/reseller/samples/[id]/route.ts',
  // Ratings and reviews: the reseller's own reviews, one reply each and a report
  'app/api/reseller/reviews/route.ts',
  'app/api/reseller/reviews/[reviewId]/reply/route.ts',
  'app/api/reseller/reviews/[reviewId]/report/route.ts',
].sort();

describe('self-serve reseller routes', () => {
  it('are exactly the four of the design plus report-sold, usdt-submit, the recording upload-url the YouTube disconnect, the Wise recipient and the free samples (and the customer redeem route, which is not one of them)', () => {
    expect(PORTAL_ROUTES).toEqual(EXPECTED);
    expect(walk(BASE)).toContain(`${BASE}/redeem/route.ts`);
  });

  it.each(EXPECTED)(
    '%s calls requireReseller() first, before any database or forward call',
    (file) => {
      const src = read(file);
      const guard = src.indexOf('requireReseller()');
      expect(guard).toBeGreaterThan(-1);
      for (const toucher of [
        'prisma.',
        'buildResellerDashboard(',
        'forwardStripeCheckout(',
        'isResellerStripeCheckoutEnabled(',
        'submitUsdtSettlement(',
        'submitVideo(',
        'patchVideo(',
        'submitBonusClaim(',
        'createEvidenceUpload(',
        'commitVideoBonusClaim(',
        'reportCodesSold(',
        'listResellerSamples(',
        'listReviewsForReseller(',
        'setReviewReply(',
        'reportReview(',
        'isResellerReviewsEnabled(',
        'markResellerSampleHandedOut(',
        'disconnectYouTube(',
        'getYouTubeStatus(',
        'getWisePayoutStatus(',
        'requireResellerWisePayout(',
        'readFromMoneyService<',
        'writeToMoneyService<',
        'portalReportSoldSchema.parse(',
        'enforcePortalRateLimit(',
        'parseJsonBody(',
        'parseMultipart(',
        'request.json(',
        'request.formData(',
      ]) {
        const at = src.indexOf(toucher);
        if (at > -1)
          expect([file, toucher, at > guard]).toEqual([file, toucher, true]);
      }
      expect(src).not.toMatch(/requireAdmin|requireAuth\(\)|getServerSession/);
    }
  );

  it.each(EXPECTED)(
    '%s answers no-store and maps errors through the portal helper',
    (file) => {
      const src = read(file);
      expect(src).toContain('portalJson(');
      // the sample routes use the handler that strips codes out of anything it logs
      expect(src).toContain(
        file.includes('/samples/')
          ? 'handleSampleCodeError('
          : 'handlePortalError('
      );
      expect(src).not.toMatch(/NextResponse\.json\(/);
      expect(src).not.toMatch(
        /headers:\s*\{[^}]*Cache-Control:\s*['"](?!no-store)/
      );
    }
  );

  it.each(EXPECTED)(
    '%s never takes a reseller id, owner id or URL from the client',
    (file) => {
      const src = read(file);
      // the one query value is a currency code, validated, and it selects nobody's data
      const query = file.endsWith('wise-recipient/requirements/route.ts')
        ? src.replace(
            "request.nextUrl.searchParams.get('targetCurrency')",
            "'currency'"
          )
        : src;
      expect(query).not.toMatch(/searchParams|nextUrl|params\.(id|resellerId)/);
      expect(src).not.toMatch(
        /resellerId\s*[:=]\s*(body|input|form|parsed|raw|params)/
      );
      expect(src).not.toMatch(
        /\b(successUrl|cancelUrl|returnUrl|redirectUrl|callbackUrl)\b/
      );
      // the only route parameter is the video id, and ownership is enforced against the session reseller
      if (file.includes('[videoId]')) {
        expect(src).toContain('resellerId: reseller.id');
      }
    }
  );

  it('every write takes its budget; only the checkout forwards, and never touches Stripe or the database', () => {
    // the dashboard, the sample list and the review list only read
    for (const file of EXPECTED.filter(
      (f) =>
        !f.includes('dashboard') &&
        !f.endsWith('samples/route.ts') &&
        !f.endsWith('reseller/reviews/route.ts')
    )) {
      expect(read(file)).toContain('enforcePortalRateLimit(');
    }
    const checkout = read(
      'app/api/reseller/settlements/stripe-checkout/route.ts'
    );
    expect(checkout).toContain('portalCheckoutSchema');
    expect(checkout).toContain('forwardStripeCheckout(');
    expect(checkout).not.toMatch(
      /from 'stripe'|getStripeClient|prisma|resellerSettlement|resellerCode/
    );
  });

  it('the recording routes take their own budgets, strict bodies and the session reseller, and run the AI after the answer', () => {
    const upload = read(
      'app/api/reseller/videos/[videoId]/bonus-claim/upload-url/route.ts'
    );
    expect(upload).toContain('PORTAL_BUDGETS.bonusClaimUploadUrl');
    expect(upload).not.toContain('PORTAL_BUDGETS.bonusClaim)');
    expect(upload).toContain('portalEvidenceUploadSchema');
    expect(upload).not.toMatch(/prisma|lib\/storage/);
    const commit = read(
      'app/api/reseller/videos/[videoId]/bonus-claim/route.ts'
    );
    expect(commit).toContain('PORTAL_BUDGETS.bonusClaim)');
    expect(commit).toContain('portalVideoClaimSchema');
    expect(commit).toContain('after(() => processBonusAiReview(claim.id))');
    // after() runs inside the route's own limit, so the AI job needs the headroom
    expect(commit).toMatch(/export const maxDuration = 300;/);
    expect(commit).not.toMatch(/prisma|lib\/storage/);
    const schemas = read('lib/reseller/portal-schemas.ts');
    for (const name of [
      'portalEvidenceUploadSchema',
      'portalVideoClaimSchema',
    ]) {
      const block = schemas.slice(schemas.indexOf(`export const ${name}`));
      expect(block.slice(0, block.indexOf(';'))).toContain('.strict()');
    }
  });

  it('usdt-submit takes its budget, a strict body and the session reseller, and unlocks nothing', () => {
    const src = read('app/api/reseller/settlements/usdt-submit/route.ts');
    expect(src).toContain('PORTAL_BUDGETS.usdtSubmit');
    expect(src).toContain('portalUsdtSubmitSchema');
    expect(src).toContain('resellerId: reseller.id');
    expect(src).not.toMatch(/prisma|forwardStripeCheckout|from 'stripe'/);
    const schemas = read('lib/reseller/portal-schemas.ts');
    const block = schemas.slice(
      schemas.indexOf('export const portalUsdtSubmitSchema')
    );
    const body = block.slice(0, block.indexOf('/** `{ codeIds, soldAt? }`'));
    expect(body).toContain('.strict()');
    expect(body).not.toMatch(/resellerId|amountUsd|totalAmount|priceUsd/);
  });

  it('the card checkout is refused before anything is forwarded while its switch is off', () => {
    const src = read('app/api/reseller/settlements/stripe-checkout/route.ts');
    const check = src.indexOf('isResellerStripeCheckoutEnabled()');
    expect(check).toBeGreaterThan(src.indexOf('requireReseller()'));
    expect(src.indexOf('forwardStripeCheckout(request')).toBeGreaterThan(check);
    expect(src).toContain("'STRIPE_CHECKOUT_DISABLED'");
  });

  it('report-sold takes its budget, parses a strict body and acts as the session reseller only', () => {
    const src = read('app/api/reseller/codes/report-sold/route.ts');
    expect(src).toContain('PORTAL_BUDGETS.reportSold');
    expect(src).toContain('portalReportSoldSchema.parse(raw)');
    expect(src).toContain('resellerId: reseller.id');
    expect(src).toContain("actorRole: 'RESELLER'");
    expect(src).not.toMatch(/prisma|forwardStripeCheckout|from 'stripe'/);
    const schemas = read('lib/reseller/admin-schemas.ts');
    const block = schemas.slice(
      schemas.indexOf('export const reportSoldSchema')
    );
    expect(
      block.slice(0, block.indexOf('export type ReportSoldInput'))
    ).toContain('.strict()');
    expect(schemas).not.toMatch(/reportSoldSchema[\s\S]{0,400}resellerId/);
  });

  it('the portal video schema refuses the admin-only actions before parsing', () => {
    const src = read('lib/reseller/portal-schemas.ts');
    expect(src).toContain("action === 'publish' || action === 'set_ad_codes'");
    expect(src).not.toMatch(/'review'|'strike'|'reveal'/);
    const code = read('app/api/reseller/videos/route.ts')
      .split('\n')
      .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
      .join('\n');
    expect(code).not.toMatch(/review|strike|revealAdCode/);
  });

  it('the forwarded checkout URL must be https on stripe.com', () => {
    const src = read('lib/reseller/portal-api.ts');
    expect(src).toContain("url.protocol === 'https:'");
    expect(src).toContain("endsWith('.stripe.com')");
  });
});

describe('the buyer routes (claim on redeem)', () => {
  it.each(BUYER_ROUTES)(
    '%s checks the session before any database work and answers no-store',
    (file) => {
      const src = read(file);
      const body = src.slice(src.indexOf('export async function'));
      const guard = body.indexOf("code: 'UNAUTHORIZED'");
      expect(guard).toBeGreaterThan(-1);
      for (const toucher of [
        'activateClaimsForUser(',
        'listClaimsForUser(',
        'enforcePortalRateLimit(',
        'parseJsonBody(',
        'createCodeReport(',
        'isResellerReviewsEnabled(',
        'prisma.',
        'resellerIdForHandle(',
        'listReviewPrompts(',
        'getMyReviewState(',
        'saveMyReview(',
        'deleteMyReview(',
        'listCasesForUser(',
        'attachSlip(',
        'fileAppeal(',
        'reopenCase(',
      ]) {
        const at = body.indexOf(toucher);
        if (at > -1) expect([toucher, at > guard]).toEqual([toucher, true]);
      }
      // The review route takes one query value, a public partner handle, and the only reseller id
      // it may use is the one looked up from that handle: it selects nobody else's data.
      const scanned = file.endsWith('reviews/mine/route.ts')
        ? src
            .replaceAll(
              "request.nextUrl.searchParams.get('handle')",
              "'handle'"
            )
            .replaceAll('resellerId: await resellerIdForHandle(', 'looked-up(')
            .replaceAll('resellerIdForHandle', 'idForHandle')
        : src;
      expect(scanned).not.toMatch(/requireAdmin|resellerId|searchParams/);
      expect(src).toMatch(/NO_STORE|portalJson\(/);
    }
  );

  it('limits the reports an account can send', () => {
    expect(read(`${BASE}/code-reports/route.ts`)).toContain(
      'PORTAL_BUDGETS.codeReport'
    );
  });
});

describe('the YouTube OAuth routes (View Bonus v2 M3)', () => {
  it('are exactly connect and callback, GET only', () => {
    expect(walk(`${BASE}/integrations`).sort()).toEqual(
      [...OAUTH_ROUTES, `${BASE}/integrations/youtube/route.ts`].sort()
    );
    for (const file of OAUTH_ROUTES) {
      expect(read(file)).toMatch(/export async function GET\(/);
      expect(read(file)).not.toMatch(
        /export (async )?function (POST|PUT|PATCH|DELETE)\b/
      );
    }
  });

  it.each(OAUTH_ROUTES)(
    '%s: requireReseller() first, then the switch and a budget; no-store, nothing logged from Google',
    (file) => {
      const src = read(file);
      const body = src.slice(src.indexOf('export async function GET'));
      const guard = body.indexOf('await requireReseller()');
      const gate = body.indexOf('isYouTubeApiEnabled()');
      const budget = body.indexOf('enforcePortalRateLimit(');
      expect(guard).toBeGreaterThan(-1);
      expect(gate).toBeGreaterThan(guard);
      expect(budget).toBeGreaterThan(gate);
      for (const toucher of [
        'startYouTubeConnect(',
        'consumeOAuthState(',
        'completeYouTubeConnect(',
      ]) {
        const at = body.indexOf(toucher);
        if (at > -1) expect([toucher, at > budget]).toEqual([toucher, true]);
      }
      expect(src).toContain("'Cache-Control': 'no-store'");
      expect(src).not.toMatch(/prisma|requireAdmin|getServerSession/);
      // `error.code` is our own short code; the `code` variable must never be logged
      expect(src).not.toMatch(
        /console\.\w+\([^)]*(?:(?<![.\w])(?:code|state|token)\b|request\.url)/
      );
    }
  );

  it('the callback takes nothing but state, code and error from the query, and checks the state first', () => {
    const src = read(`${BASE}/integrations/youtube/callback/route.ts`);
    expect(
      [...src.matchAll(/query\.get\('(\w+)'\)/g)].map((m) => m[1]).sort()
    ).toEqual(['code', 'error', 'state']);
    expect(src.indexOf('consumeOAuthState(')).toBeLessThan(
      src.indexOf('completeYouTubeConnect(reseller.id')
    );
    // the redirect target is built here, never taken from the request
    expect(src).toContain('`/reseller/dashboard?youtube=${result}`');
  });
});

describe('the dashboard builder (zero redeemer PII, zero ciphertext)', () => {
  const src = read('lib/reseller/portal-ops.ts');

  it('never names a redeemer column, a ciphertext column or an admin id', () => {
    expect(src).not.toMatch(
      /redeemedByUserId|redeemerCountry|subscriptionId|payoutDetailsEncrypted|taxIdEncrypted|sparkAdsAuthCodeEncrypted|metaPartnershipCodeEncrypted|screenshotKey|screenshotSha256|proofSlipSha256/
    );
    expect(src).not.toMatch(/\.reviewedBy|\.verifiedBy|\.paidBy/);
  });

  it('shows the code itself only while PENDING_PAYMENT or ACTIVE', () => {
    expect(src).toContain(
      "const CODE_VISIBLE_STATUSES = ['PENDING_PAYMENT', 'ACTIVE']"
    );
  });

  it('scopes each query by the session reseller id', () => {
    expect(
      (src.match(/where: \{ resellerId/g) ?? []).length
    ).toBeGreaterThanOrEqual(5);
    expect(src).not.toMatch(/findUnique\(/);
  });
});

describe('the /reseller page', () => {
  const page = read('app/reseller/dashboard/page.tsx');

  it('is dynamic, noindex, guarded on the server, and redirects as designed', () => {
    expect(page).toContain("export const dynamic = 'force-dynamic'");
    expect(page).toContain('index: false');
    expect(page).toContain('resolveResellerPageAccess()');
    expect(page).toContain(
      "redirect('/login?callbackUrl=/reseller/dashboard')"
    );
    expect(page).toContain("redirect('/dashboard')");
  });
});

describe('the applicant routes (Milestone 6c)', () => {
  it('are exactly the submit and the document upload', () => {
    expect(walk(`${BASE}/apply`).sort()).toEqual(APPLY_ROUTES);
  });

  it.each(APPLY_ROUTES)(
    '%s calls requireApplicant() first, takes a budget and answers no-store',
    (file) => {
      const src = read(file);
      const body = src.slice(src.indexOf('export async function POST'));
      const guard = body.indexOf('await requireApplicant()');
      expect(guard).toBeGreaterThan(-1);
      for (const toucher of [
        'enforcePortalRateLimit(',
        'parseJsonBody(',
        'parseMultipart(',
        'verifyTurnstile(',
        'submitApplication(',
        'uploadKycDocument(',
      ]) {
        const at = body.indexOf(toucher);
        if (at > -1) expect([toucher, at > guard]).toEqual([toucher, true]);
      }
      expect(body).toContain('enforcePortalRateLimit(');
      expect(body).toContain('portalJson(');
      expect(body).toContain('handlePortalError(');
      expect(src).not.toMatch(/NextResponse\.json\(|prisma|requireAdmin/);
      expect(src).not.toMatch(
        /searchParams|userId\s*[:=]\s*(body|data|fields)/
      );
    }
  );
});

describe('the public directory route (Milestone 6d)', () => {
  it('is exactly one route, GET only: no write method is exported', () => {
    expect(walk(`${BASE}/directory`).sort()).toEqual(PUBLIC_ROUTES);
    const src = read(PUBLIC_ROUTES[0]!);
    expect(src).toMatch(/export async function GET\(/);
    expect(src).not.toMatch(
      /export (async )?function (POST|PUT|PATCH|DELETE)\b/
    );
  });

  it('reads no session and no client-supplied owner (it is public by design)', () => {
    const src = read(PUBLIC_ROUTES[0]!);
    expect(src).not.toMatch(
      /requireReseller|requireAuth|requireAdmin|getServerSession|getSession/
    );
    expect(src).not.toMatch(/resellerId|ownerId|userId/);
  });

  it('is gated by the program switch and a per-address budget before it reads the database', () => {
    const src = read(PUBLIC_ROUTES[0]!);
    const gate = src.indexOf('isResellerProgramEnabled(');
    const budget = src.indexOf('checkRateLimit(');
    const lookup = src.indexOf('searchDirectory(');
    expect(gate).toBeGreaterThan(-1);
    expect(budget).toBeGreaterThan(gate);
    expect(lookup).toBeGreaterThan(budget);
    expect(src).not.toContain('prisma.');
  });

  it('validates its query with the strict schema and is never indexed', () => {
    const src = read(PUBLIC_ROUTES[0]!);
    expect(src).toContain('directoryQuerySchema.safeParse(');
    expect(src).toContain("'noindex, nofollow'");
  });
});
