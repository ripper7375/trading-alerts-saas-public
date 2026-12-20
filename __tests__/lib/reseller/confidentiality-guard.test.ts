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
      /redeemedByUserId|redeemerCountry|subscriptionId|payoutDetailsEncrypted|taxIdEncrypted|sparkAdsAuthCodeEncrypted|metaPartnershipCodeEncrypted|screenshotKey|screenshotSha256|reviewedBy|verifiedBy|paidBy/.test(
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
        'app/api/reseller/settlements/stripe-checkout/route.ts',
        'app/api/reseller/settlements/usdt-submit/route.ts',
        'app/api/reseller/videos/[videoId]/bonus-claim/route.ts',
        'app/api/reseller/videos/route.ts',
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
