/**
 * @jest-environment node
 */

/**
 * Wholesale price confidentiality (Agreement 8.2, Reseller M2): a source guard.
 *
 *  1. Outside the admin console, no page, route or component may mention a
 *     wholesale figure (`settledWholesalePriceUsd`, `retailReferencePriceUsd`,
 *     `unitWholesalePriceUsd`, `wholesalePriceUsd`) or a `reseller_*` money key.
 *  2. `amountUsd` may appear only in the files that already handled it before
 *     the reseller program, each reviewed: a new file that reads it fails here
 *     and must be reviewed for the `RESELLER_*` providers (their `amountUsd` is
 *     0 and must stay out of every customer surface).
 *  3. The reseller pass files never reach Meta Pixel / CAPI code and carry no
 *     `value` for an ad event (`RESELLER_*` activations are not purchases).
 *
 * @module __tests__/lib/reseller/confidentiality-guard.test
 */

import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();

function walk(dir: string, out: string[] = []): string[] {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return out;
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next') continue;
      walk(rel, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(rel);
    }
  }
  return out;
}

const NON_ADMIN = [...walk('app'), ...walk('components')].filter(
  (f) => !f.startsWith('app/admin/') && !f.startsWith('app/api/admin/')
);

// Normalized to LF: a Windows checkout (core.autocrlf) reads source files with CRLF endings, and
// several checks below slice source by '\n}\n'.
const read = (file: string): string =>
  fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');

const WHOLESALE_FIGURES =
  /settledWholesalePriceUsd|retailReferencePriceUsd|unitWholesalePriceUsd|wholesalePriceUsd|reseller_(wholesale|retail|view_bonus)/;

describe('wholesale figures stay in the admin console', () => {
  it('scans a real set of files', () => {
    expect(NON_ADMIN.length).toBeGreaterThan(200);
    expect(NON_ADMIN).toContain('app/api/reseller/redeem/route.ts');
    expect(NON_ADMIN).toContain('components/reseller/redeem-view.tsx');
  });

  it('no non-admin page, route or component mentions one', () => {
    const offenders = NON_ADMIN.filter((f) => WHOLESALE_FIGURES.test(read(f)));
    expect(offenders).toEqual([]);
  });
});

/** Files outside the admin console that read or write `amountUsd`, each reviewed. */
const AMOUNT_USD_ALLOWLIST: Record<string, string> = {
  'app/api/subscription/route.ts':
    'returns the subscriber price; masked to null for RESELLER_CODE / RESELLER_COMP',
  'app/api/subscription/change-plan/route.ts':
    'Stripe plan change; refused for any non-Stripe provider',
  'app/api/webhooks/dlocal/route.ts': 'dLocal purchase row',
  'app/api/invoices/route.ts':
    'Payment/Invoice rows; a reseller redemption creates neither',
  'app/settings/billing/page.tsx':
    'hides the whole price block for RESELLER_*; never falls back to the list price',
  'components/billing/invoice-list.tsx': 'invoice rows',
  'components/remittance/agent/wallet.tsx':
    'amountUsdt: the USDT a remittance agent asks to withdraw, not a price',
};

describe('amountUsd outside the admin console', () => {
  it('appears only in the reviewed files', () => {
    const found = NON_ADMIN.filter((f) => /amountUsd/.test(read(f))).sort();
    expect(found).toEqual(Object.keys(AMOUNT_USD_ALLOWLIST).sort());
  });

  it('the subscription API masks it for both reseller providers', () => {
    const src = read('app/api/subscription/route.ts');
    expect(src).toContain('isResellerSubscriptionProvider(provider)');
  });

  it('the billing page never shows the public list price for a reseller plan', () => {
    const src = read('app/settings/billing/page.tsx');
    expect(src).toMatch(/const planPriceUsd = isResellerPlan\s*\? 0/);
    expect(src).toContain("subscription?.provider === 'RESELLER_CODE'");
  });
});

describe('the reseller pass files and ad tracking', () => {
  const FILES = [
    ...walk('lib/reseller'),
    ...walk('app/api/reseller'),
    ...walk('app/redeem'),
    ...walk('app/reseller'),
    ...walk('components/reseller'),
  ];

  it('finds the M2 files', () => {
    for (const f of [
      'lib/reseller/redeem.ts',
      'lib/reseller/redeem-throttle.ts',
      'lib/reseller/code-generator.ts',
      'app/api/reseller/redeem/route.ts',
      'app/redeem/page.tsx',
      'components/reseller/redeem-view.tsx',
    ]) {
      expect(FILES).toContain(f);
    }
  });

  it('none imports the tracking code or calls Pixel / CAPI', () => {
    const offenders = FILES.filter((f) =>
      /lib\/tracking|\bfbq\b|trackCustom|\bsendCapi\b|\bcapi\b|meta-pixel/i.test(
        read(f)
      )
    );
    expect(offenders).toEqual([]);
  });

  it('/redeem is a Pixel-free root', () => {
    expect(read('lib/consent/paths.ts')).toContain("'/redeem'");
  });
});

/**
 * Milestone 3 (C-11, C-14): the ciphertext columns of ResellerProfile are named ONLY by the
 * serializer (which masks them) and the profile writer (which encrypts into them). A route, page,
 * component or other lib file that selects or spreads them fails here.
 */
describe('ResellerProfile ciphertext columns', () => {
  const CIPHERTEXT = /payoutDetailsEncrypted|taxIdEncrypted/;
  const ALLOWED = new Set([
    'lib/reseller/serializers.ts',
    'lib/reseller/profile-ops.ts',
  ]);
  const SCANNED = [
    ...walk('app'),
    ...walk('components'),
    ...walk('lib'),
    ...walk('operation-service/src'),
  ];

  it('scans a real set of files and finds the two allowed ones', () => {
    expect(SCANNED.length).toBeGreaterThan(500);
    for (const f of ALLOWED) expect(SCANNED).toContain(f);
  });

  it('no other app, component or lib file names them', () => {
    const offenders = SCANNED.filter(
      (f) => !ALLOWED.has(f) && CIPHERTEXT.test(read(f))
    );
    expect(offenders).toEqual([]);
  });

  it('the profile writer only writes them (never selects, never decrypts)', () => {
    const src = read('lib/reseller/profile-ops.ts');
    expect(src).not.toMatch(
      /decryptPaymentDetails|readPaymentDetails|paymentDetailsForWrite/
    );
    expect(src).toContain('encryptPaymentDetails');
  });

  it('only the serializer (to mask) and the ad-code reveal in video-ops open a ciphertext', () => {
    const decryptors = walk('lib/reseller')
      .concat(walk('app/api/admin/resellers'), walk('app/admin/resellers'))
      .filter((f) => /decryptPaymentDetails/.test(read(f)));
    expect(decryptors.sort()).toEqual([
      // Milestone 6c: the audited reveal of an applicant's personal data
      'lib/reseller/application-admin-ops.ts',
      'lib/reseller/serializers.ts',
      'lib/reseller/video-ops.ts',
    ]);
  });

  it('the money-service reveal is the only place that returns a decrypted payout', () => {
    const src = fs.readFileSync(
      path.join(ROOT, 'money-service/src/reseller/reseller-admin.service.ts'),
      'utf8'
    );
    expect(src).toContain('decryptPaymentDetails');
    expect(src).not.toMatch(/paymentDetailsForWrite/);
  });
});

/**
 * Milestone 4 (C-11, C-14): the Spark Ads / Partnership Ads authorization codes of
 * ResellerVideoSubmission follow the SAME rules as the payout and tax ciphertexts. Only the
 * serializer (which turns them into the booleans `hasSparkAdsCode` / `hasMetaPartnershipCode`) and
 * `video-ops.ts` (which encrypts into them, nulls the expired ones and reveals one on an explicit,
 * audited request) may name the columns. money-service holds no grant on the table and no mirror of
 * it, so it never names them either.
 */
describe('ResellerVideoSubmission ad-code ciphertext columns', () => {
  const AD_CIPHERTEXT =
    /sparkAdsAuthCodeEncrypted|metaPartnershipCodeEncrypted/;
  const ALLOWED = new Set([
    'lib/reseller/serializers.ts',
    'lib/reseller/video-ops.ts',
  ]);
  const SCANNED = [
    ...walk('app'),
    ...walk('components'),
    ...walk('lib'),
    ...walk('operation-service/src'),
    ...walk('money-service/src'),
  ];

  it('scans a real set of files and finds the two allowed ones', () => {
    expect(SCANNED.length).toBeGreaterThan(600);
    for (const f of ALLOWED) expect(SCANNED).toContain(f);
  });

  it('no other app, component, lib, operation-service or money-service file names them', () => {
    const offenders = SCANNED.filter(
      (f) => !ALLOWED.has(f) && AD_CIPHERTEXT.test(read(f))
    );
    expect(offenders).toEqual([]);
  });

  it('the money-service schema does not mirror the video table or the ad-code columns', () => {
    const schema = read('money-service/prisma/schema.prisma')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line) => line.replace(/\/\/.*$/, ''))
      .join('\n');
    expect(schema).not.toMatch(
      /ResellerVideoSubmission|sparkAds|metaPartnership/
    );
  });

  it('video-ops decrypts in exactly one function, revealAdCode, and never selects an ad code for a list', () => {
    const src = read('lib/reseller/video-ops.ts');
    expect(src.match(/decryptPaymentDetails\(/g)).toHaveLength(1);
    const start = src.indexOf('export async function revealAdCode');
    const end = src.indexOf('\n}\n', start);
    expect(start).toBeGreaterThan(-1);
    const reveal = src.slice(start, end);
    expect(reveal).toContain('decryptPaymentDetails(');
    expect(src.slice(0, start)).not.toContain('decryptPaymentDetails(');
    // the audit row is written before the plaintext is returned
    expect(reveal.indexOf('writeResellerAudit(')).toBeGreaterThan(
      reveal.indexOf('decryptPaymentDetails(')
    );
    expect(reveal.indexOf('writeResellerAudit(')).toBeLessThan(
      reveal.lastIndexOf('return {')
    );
    // a list goes through the serializer's select, not a hand-written one
    const listStart = src.indexOf('export async function listResellerVideos');
    const list = src.slice(listStart, src.indexOf('\n}\n', listStart));
    expect(list).toContain('RESELLER_VIDEO_SELECT');
    expect(list).not.toMatch(AD_CIPHERTEXT);
  });

  it('the plaintext code is never put in an audit row, a log line or a thrown message', () => {
    const src = read('lib/reseller/video-ops.ts');
    expect(src).not.toMatch(/console\.(log|error|warn|info)/);
    const reveal = src.slice(src.indexOf('export async function revealAdCode'));
    const audit =
      /writeResellerAudit\(prisma, \{[\s\S]*?\}\);/.exec(reveal)?.[0] ?? '';
    expect(audit).toContain('metadata: { kind: input.kind }');
    expect(audit).not.toMatch(/\bcode\b/);
  });

  it('retention nulls expired codes through video-ops only (no file names the column to read it)', () => {
    const src = read('lib/reseller/retention.ts');
    expect(src).toContain('purgeExpiredAdCodes');
    expect(src).not.toMatch(AD_CIPHERTEXT);
    const purge = read('lib/reseller/video-ops.ts');
    expect(purge).toMatch(/data: \{ sparkAdsAuthCodeEncrypted: null \}/);
    expect(purge).toMatch(/data: \{ metaPartnershipCodeEncrypted: null \}/);
  });
});

const strip = (file: string): string =>
  read(file)
    .split('\n')
    .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
    .join('\n');

describe('ResellerViewBonusClaim R2 key', () => {
  it('only the serializer, bonus-ops and retention name screenshotKey', () => {
    const files = [
      ...walk('app'),
      ...walk('components'),
      ...walk('lib'),
    ].filter((f) => /screenshotKey/.test(read(f)));
    expect(files.sort()).toEqual([
      'lib/reseller/bonus-ops.ts',
      'lib/reseller/retention.ts',
      'lib/reseller/serializers.ts',
    ]);
  });

  it('no AI module, queue or evidence file names it (the worker gets the key from bonus-ops)', () => {
    for (const f of [
      'lib/reseller/ai-video-review.ts',
      'lib/reseller/bonus-queue-ops.ts',
      'lib/reseller/gemini-video-adapter.ts',
    ]) {
      expect(read(f)).not.toMatch(/screenshotKey/);
    }
  });

  it('only the adapter reads GEMINI_API_KEY (and the gate asks whether it is set)', () => {
    const users = [...walk('app'), ...walk('components'), ...walk('lib')]
      .filter((f) => /GEMINI_API_KEY/.test(strip(f)))
      .sort();
    expect(users).toEqual([
      'lib/reseller/evidence-gates.ts',
      'lib/reseller/gemini-video-adapter.ts',
    ]);
  });
});

/**
 * Milestone 5: `/reseller/dashboard` shows the partner's OWN contract rates, and only behind
 * `requireReseller()`. Customer surfaces (`/redeem`, billing, e-mails) stay locked down, and the
 * portal never exposes a redeemer, a ciphertext or another reseller's data.
 */
describe('the reseller portal (Milestone 5)', () => {
  const PORTAL = [
    ...walk('app/reseller'),
    ...walk('components/reseller/dashboard'),
    ...walk('app/api/reseller').filter((f) => !f.includes('/redeem/')),
  ];
  const strip = (file: string): string =>
    read(file)
      .split('\n')
      .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
      .join('\n');

  it('finds the portal pages, components and routes', () => {
    for (const f of [
      'app/reseller/dashboard/page.tsx',
      'components/reseller/dashboard/codes-tab.tsx',
      'components/reseller/dashboard/overview-tab.tsx',
      'app/api/reseller/dashboard/route.ts',
      'app/api/reseller/settlements/stripe-checkout/route.ts',
    ]) {
      expect(PORTAL).toContain(f);
      expect(NON_ADMIN).toContain(f);
    }
  });

  it('shows the partner their own contract price under a neutral name, never the wholesale field names', () => {
    expect(read('lib/reseller/portal-ops.ts')).toContain(
      'codePriceUsd: contractRow.wholesalePriceUsd.toString()'
    );
    expect(PORTAL.filter((f) => WHOLESALE_FIGURES.test(read(f)))).toEqual([]);
    // the contract block is read for the session reseller only
    expect(read('lib/reseller/portal-ops.ts')).toMatch(
      /resellerContract\.findFirst\(\{\s*where: \{ resellerId,/
    );
  });

  it('no portal file names a redeemer, a ciphertext column, a screenshot key or an admin identity', () => {
    const offenders = PORTAL.filter((f) =>
      /authorUserId|redeemedByUserId|redeemerCountry|subscriptionId|payoutDetailsEncrypted|taxIdEncrypted|sparkAdsAuthCodeEncrypted|metaPartnershipCodeEncrypted|screenshotKey|screenshotSha256|reviewedBy|verifiedBy|paidBy/.test(
        strip(f)
      )
    );
    expect(offenders).toEqual([]);
  });

  it('only the dashboard route builds the DTO, and customer surfaces never import the portal modules', () => {
    const importers = [
      ...walk('app'),
      ...walk('components'),
      ...walk('lib'),
    ].filter((f) => /reseller\/portal-ops|reseller\/guard/.test(strip(f)));
    expect(importers.sort()).toEqual(
      [
        'app/api/reseller/codes/report-sold/route.ts',
        'app/api/reseller/dashboard/route.ts',
        // View Bonus v2 M3: the YouTube routes use the reseller guard
        'app/api/reseller/integrations/youtube/callback/route.ts',
        'app/api/reseller/integrations/youtube/connect/route.ts',
        'app/api/reseller/integrations/youtube/route.ts',
        // View Bonus v2 M4: the Wise recipient routes use the reseller guard
        'app/api/reseller/payout-step-up/route.ts',
        // Ratings and reviews: the reseller's own reviews, replies and reports
        'app/api/reseller/reviews/[reviewId]/reply/route.ts',
        'app/api/reseller/reviews/[reviewId]/report/route.ts',
        'app/api/reseller/reviews/route.ts',
        // Free sample codes M5
        'app/api/reseller/samples/[id]/route.ts',
        'app/api/reseller/samples/route.ts',
        'app/api/reseller/settlements/stripe-checkout/route.ts',
        'app/api/reseller/settlements/usdt-submit/route.ts',
        'app/api/reseller/videos/[videoId]/bonus-claim/route.ts',
        'app/api/reseller/videos/[videoId]/bonus-claim/upload-url/route.ts',
        'app/api/reseller/videos/route.ts',
        'app/api/reseller/wise-recipient/requirements/refresh/route.ts',
        'app/api/reseller/wise-recipient/requirements/route.ts',
        'app/api/reseller/wise-recipient/route.ts',
        'app/reseller/dashboard/page.tsx',
        'components/reseller/dashboard/types.ts',
      ].sort()
    );
    for (const customer of [
      'app/redeem/page.tsx',
      'components/reseller/redeem-view.tsx',
      'app/api/reseller/redeem/route.ts',
      'app/settings/billing/page.tsx',
    ]) {
      expect(read(customer)).not.toMatch(
        /portal-ops|reseller\/guard|codePriceUsd/
      );
    }
  });

  it('/redeem and the billing page stay Pixel-free / price-free, and /reseller is not a Pixel-free root', () => {
    const paths = read('lib/consent/paths.ts');
    expect(paths).toContain("'/redeem'");
    expect(paths).not.toMatch(/'\/reseller'/);
  });

  it('no portal file imports the tracking code or a payment SDK (the card payment happens on Stripe, not here)', () => {
    const offenders = PORTAL.filter((f) =>
      /lib\/tracking|\bfbq\b|trackCustom|from 'stripe'|@stripe\//i.test(read(f))
    );
    expect(offenders).toEqual([]);
  });

  it('the dashboard component never marks a payment as paid from the URL', () => {
    const src = read('components/reseller/dashboard/reseller-dashboard.tsx');
    expect(src).toContain("checkout !== 'success'");
    expect(src).toContain("'PENDING_VERIFICATION'");
    expect(src).not.toMatch(/setData\([^)]*checkout/);
  });
});

/**
 * Milestone 6c: the applicant's KYC data. File keys, the encrypted blob and the two keyed hashes
 * are named only by the application's own server modules; no public or reseller-portal file, and
 * no admin page or route, names them.
 */
describe('reseller application KYC columns', () => {
  const KYC_COLUMNS =
    /personalInfoEncrypted|idNumberHmac|bankAccountHmac|idDocKey|bankBookKey|proofOfAddressKey/;
  const ALLOWED = [
    'lib/reseller/application-admin-ops.ts',
    'lib/reseller/application-crypto.ts', // computes the two keyed hashes
    'lib/reseller/application-duplicates.ts',
    'lib/reseller/application-ops.ts',
    'lib/reseller/retention.ts',
  ];
  const SCANNED = [
    ...walk('app'),
    ...walk('components'),
    ...walk('lib'),
    ...walk('operation-service/src'),
    ...walk('money-service/src'),
  ];
  const APPLICANT_SURFACES = [
    ...walk('app/api/reseller/apply'),
    ...walk('app/reseller/apply'),
    ...walk('components/reseller/apply'),
  ];

  it('are named only by the application modules', () => {
    expect(SCANNED.filter((f) => KYC_COLUMNS.test(read(f))).sort()).toEqual(
      ALLOWED
    );
  });

  it('the applicant page, form and routes carry no score, hash, key or other code', () => {
    expect(APPLICANT_SURFACES.length).toBeGreaterThanOrEqual(5);
    const offenders = APPLICANT_SURFACES.filter((f) =>
      /validationScore|validationTier|hardGatesPassed|docIntegrityFlags|objectKey|Sha256|phoneMasked|application-admin-ops|application-duplicates/.test(
        read(f)
      )
    );
    expect(offenders).toEqual([]);
  });

  it('only admin routes and admin pages import the admin operations', () => {
    const importers = [...walk('app'), ...walk('components')].filter((f) =>
      /application-admin-ops/.test(read(f))
    );
    expect(importers.length).toBeGreaterThan(0);
    for (const file of importers) {
      expect(file).toMatch(/^app\/(api\/)?admin\//);
    }
  });

  it('the queue and detail serializers never emit a ciphertext, hash or storage key', () => {
    const src = read('lib/reseller/application-admin-ops.ts');
    const start = src.indexOf('function summary(');
    const end = src.indexOf('const personalInfoSchema');
    expect(start).toBeGreaterThan(-1);
    const serializers = src.slice(start, end);
    expect(serializers).not.toMatch(
      /personalInfoEncrypted|idNumberHmac|bankAccountHmac|Sha256/
    );
    // keys appear only as booleans ("is there a file")
    expect(
      serializers.match(/(idDocKey|bankBookKey|proofOfAddressKey)[^,\n]*/g)
    ).toEqual([
      'idDocKey !== null',
      'bankBookKey !== null',
      'proofOfAddressKey !== null',
    ]);
    expect(serializers).not.toMatch(/\.\.\.row\b/);
  });
});

/**
 * Milestone 6d: the public Authorized Reseller Directory answers anybody, with no session. It may
 * say who is authorized (handle, country, three-value status, and for a verified AND published
 * partner the public brand and chat handle). It must NEVER carry a legal name, e-mail, KYC datum,
 * payout or tax field, score, suspension reason, note, private messaging handle, contract number or
 * any commercial figure (PDPA, Agreement 8.2).
 */
describe('the public reseller directory (Milestone 6d)', () => {
  const DIRECTORY_FILES = [
    'lib/reseller/directory.ts',
    'app/api/reseller/directory/route.ts',
    'app/reseller/directory/page.tsx',
    'components/reseller/directory/directory-card.tsx',
    'components/reseller/directory/directory-view.tsx',
    // Ratings and reviews: one partner's reviews page
    'app/reseller/directory/[handle]/page.tsx',
    'components/reseller/directory/reviews-view.tsx',
  ];

  // Code only: a comment may say what the file refuses to read.
  const code = (file: string): string =>
    read(file)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');

  const FORBIDDEN_NAMES =
    /\b(fullLegalName|entityName|contactEmail|validationScore|validationTier|hardGatesPassed|verificationChecklist|personalInfoEncrypted|payoutMethod|payoutDetailsEncrypted|payoutDetailsMasked|taxIdEncrypted|taxDocKey|taxDocStatus|suspensionReason|suspendedAt|messagingHandle|messagingChannel|contractNumber|scheduleASha256|registeredTronWallet|payoutWalletTrc20|complianceStrikes|utmUrl|idNumberHmac|bankAccountHmac|phoneMasked|notes)\b|wholesalePriceUsd|retailPriceUsd|viewBonus|amountUsd|reseller_(wholesale|retail|view_bonus)/;

  it('finds the directory files', () => {
    for (const file of DIRECTORY_FILES) {
      expect(fs.existsSync(path.join(ROOT, file))).toBe(true);
    }
  });

  it.each(DIRECTORY_FILES)(
    '%s names no private column, score, payout or price',
    (file) => {
      expect(code(file)).not.toMatch(FORBIDDEN_NAMES);
    }
  );

  it('only the admin operations touch the listing table; the directory reaches it through the relation select', () => {
    const accessors = [...walk('app'), ...walk('components'), ...walk('lib')]
      .filter((f) => /\.resellerPublicListing\b/.test(code(f)))
      .sort();
    expect(accessors).toEqual(['lib/reseller/public-listing-ops.ts']);
    expect(code('lib/reseller/directory.ts')).toContain('publicListing:');
  });

  it('is a Pixel-free root and is never indexed (page robots, API X-Robots-Tag)', () => {
    expect(read('lib/consent/paths.ts')).toContain("'/reseller/directory'");
    expect(read('app/reseller/directory/page.tsx')).toMatch(
      /robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/
    );
    expect(read('app/api/reseller/directory/route.ts')).toContain(
      "'noindex, nofollow'"
    );
  });

  it('never indexes the reviews page', () => {
    expect(read('app/reseller/directory/[handle]/page.tsx')).toMatch(
      /robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/
    );
  });

  it('opens external channel links with noopener noreferrer', () => {
    expect(read('components/reseller/directory/directory-card.tsx')).toContain(
      'rel="noopener noreferrer"'
    );
  });
});

describe('the public reseller directory never returns what it was not meant to', () => {
  // Every private field a ResellerProfile / listing could carry, with a sentinel value.
  const POISON = {
    id: 'SENTINEL-ID',
    userId: 'SENTINEL-USER',
    fullLegalName: 'SENTINEL-LEGAL-NAME',
    entityName: 'SENTINEL-ENTITY',
    contactEmail: 'sentinel-email@example.com',
    messagingChannel: 'SENTINEL-CHAN',
    messagingHandle: 'SENTINEL-PRIVATE-HANDLE',
    validationScore: 987654,
    validationTier: 'SENTINEL-TIER',
    hardGatesPassed: true,
    verificationChecklist: { s: 'SENTINEL-CHECKLIST' },
    personalInfoEncrypted: 'SENTINEL-PII',
    payoutMethod: 'SENTINEL-PAYOUT',
    payoutDetailsEncrypted: 'SENTINEL-PAYOUT-CIPHER',
    taxIdEncrypted: 'SENTINEL-TAX-CIPHER',
    taxDocKey: 'SENTINEL-TAXKEY',
    suspensionReason: 'SENTINEL-SUSPENSION-REASON',
    notes: 'SENTINEL-NOTES',
    contractNumber: 'SENTINEL-DT-RSL-2026-0001',
    wholesalePriceUsd: '123456.78',
    retailPriceUsd: '765432.10',
    viewBonusRatePer1kUsd: '4242.42',
    registeredTronWallet: 'SENTINEL-WALLET',
    utmUrl: 'https://davintrade.com/SENTINEL-UTM',
    updatedBy: 'SENTINEL-ADMIN',
    consentedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  function poisonedRow(status: string, published: boolean) {
    return {
      ...POISON,
      partnerHandle: 'TONY',
      country: 'TH',
      status,
      primaryPlatform: 'TIKTOK',
      primaryChannelUrl: 'https://tiktok.com/@tony',
      contracts: [
        {
          ...POISON,
          status: status === 'TERMINATED' ? 'TERMINATED_BREACH' : 'ACTIVE',
          startDate: new Date('2026-03-15T00:00:00.000Z'),
          endDate: new Date(Date.now() + 200 * 86_400_000),
        },
      ],
      publicListing: {
        ...POISON,
        isPublished: published,
        displayName: 'Tony Gold Deals',
        publicContactChannel: 'LINE',
        publicContactHandle: '@tonygold',
      },
    };
  }

  const findFirst = jest.fn();
  const findMany = jest.fn();
  const count = jest.fn();
  const findCodes = jest.fn();
  let reviewsOn = false;

  beforeEach(() => {
    reviewsOn = false;
    findCodes.mockReset().mockResolvedValue([]);
    jest.resetModules();
    jest.doMock('server-only', () => ({}));
    jest.doMock('@/lib/db/prisma', () => ({
      prisma: {
        resellerProfile: {
          findFirst: (...a: unknown[]) => findFirst(...a),
          findMany: (...a: unknown[]) => findMany(...a),
          count: (...a: unknown[]) => count(...a),
        },
        resellerCode: { findMany: (...a: unknown[]) => findCodes(...a) },
      },
    }));
    jest.doMock('@/lib/reseller/config', () => ({
      isResellerProgramEnabled: async () => true,
      isResellerReviewsEnabled: async () => reviewsOn,
    }));
    jest.doMock('@/lib/rate-limit', () => ({
      checkRateLimit: async () => ({ success: true }),
    }));
    findFirst.mockReset();
    findMany.mockReset().mockResolvedValue([]);
    count.mockReset().mockResolvedValue(0);
  });

  async function call(query: string): Promise<string> {
    const { NextRequest } = await import('next/server');
    const { GET } = await import('@/app/api/reseller/directory/route');
    const response = await GET(
      new NextRequest(`http://localhost:3000/api/reseller/directory${query}`, {
        headers: { 'x-real-ip': '203.0.113.9' },
      })
    );
    expect(response.status).toBe(200);
    return await response.text();
  }

  const FORBIDDEN_KEYS = [
    'fullLegalName',
    'contactEmail',
    'validationScore',
    'payoutDetailsEncrypted',
    'taxIdEncrypted',
    'suspensionReason',
    'notes',
    'messagingHandle',
    'contractNumber',
    'wholesalePriceUsd',
    'retailPriceUsd',
    'viewBonusRatePer1kUsd',
    'personalInfoEncrypted',
    'updatedBy',
    'consentedAt',
    '"id"',
    'userId',
  ];

  function expectClean(body: string): void {
    expect(body).not.toMatch(/SENTINEL|987654|123456\.78|765432\.10|4242\.42/);
    for (const key of FORBIDDEN_KEYS) expect(body).not.toContain(key);
  }

  it('browse: a published, verified partner exposes only the public card fields', async () => {
    count.mockResolvedValue(1);
    findMany.mockResolvedValue([poisonedRow('ACTIVE', true)]);

    const body = await call('');

    expectClean(body);
    const item = JSON.parse(body).items[0];
    expect(Object.keys(item).sort()).toEqual(
      [
        'country',
        'displayName',
        'partnerHandle',
        'primaryChannelUrl',
        'primaryPlatform',
        'publicContactChannel',
        'publicContactHandle',
        'status',
        'verifiedSinceYearMonth',
      ].sort()
    );
  });

  it('with reviews on it adds the rating and the on-time share, never the sum', async () => {
    reviewsOn = true;
    count.mockResolvedValue(1);
    findMany.mockResolvedValue([
      { ...poisonedRow('ACTIVE', true), ratingCount: 3, ratingSum: 13 },
    ]);
    findCodes.mockResolvedValue(
      Array.from({ length: 5 }, () => ({
        claimedAt: new Date(Date.now() - 10 * 86_400_000),
        contract: { remittanceSlaHours: 48 },
        settlement: null,
        reseller: { partnerHandle: 'TONY' },
      }))
    );

    const body = await call('');

    expectClean(body);
    expect(body).not.toMatch(/ratingSum|ratingRank/);
    expect(Object.keys(JSON.parse(body).items[0]).sort()).toEqual(
      [
        'country',
        'displayName',
        'paidOnTimePct',
        'partnerHandle',
        'primaryChannelUrl',
        'primaryPlatform',
        'publicContactChannel',
        'publicContactHandle',
        'ratingAverage',
        'ratingCount',
        'status',
        'verifiedSinceYearMonth',
      ].sort()
    );
  });

  it.each([
    ['SUSPENDED', true],
    ['TERMINATED', true],
    ['ACTIVE', false],
  ])(
    'verify: %s (published: %s) exposes only handle, country and status',
    async (status, published) => {
      findFirst.mockResolvedValue(poisonedRow(status, published));

      const body = await call('?q=%40tony');

      expectClean(body);
      expect(body).not.toMatch(/Tony Gold|tonygold|tiktok/i);
      const item = JSON.parse(body).items[0];
      expect(Object.keys(item).sort()).toEqual(
        ['country', 'partnerHandle', 'status'].sort()
      );
    }
  );

  it('the select the directory sends names none of the poisoned fields', async () => {
    findFirst.mockResolvedValue(poisonedRow('ACTIVE', true));
    await call('?q=tony');
    const select = JSON.stringify(findFirst.mock.calls[0][0].select);
    for (const key of Object.keys(POISON)) {
      expect(select).not.toContain(`"${key}"`);
    }
  });
});
