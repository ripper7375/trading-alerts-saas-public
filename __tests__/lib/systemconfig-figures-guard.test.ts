/**
 * @jest-environment node
 */
/**
 * Guard: admin-configurable business figures must come from SystemConfig.
 *
 * The PRO price, the 3-day price, the affiliate discount and commission
 * percentages, codes per month and the payout minimum are set by the admin
 * (/admin/settings/affiliate and /admin/disbursement/settings) and change
 * without a deploy. A figure written into source or into a translation stays
 * behind when the admin changes it: pages, emails and charges then disagree
 * with the setting (found 2026-09-26: dLocal charged a fixed $29, /docs
 * promised 30% commission while 20% was configured, affiliates received a
 * fixed 15 codes). Read them with getAffiliateConfigFromDB()/getBasePriceUsd()
 * (lib/affiliate/db) on the server, useAffiliateConfig() in the browser, or
 * AffiliateConfigService in money-service, and put {percent}/{price}/{count}
 * placeholders in dictionary text.
 */
import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const SOURCE_DIRS = ['app', 'components', 'lib', 'hooks', 'money-service/src'];

function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), {
      withFileTypes: true,
    })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) {
        if (!/node_modules|__tests__|dictionaries/.test(rel)) walk(rel);
      } else if (
        /\.tsx?$/.test(e.name) &&
        !/\.(test|spec)\.tsx?$/.test(e.name)
      ) {
        out.push(rel);
      }
    }
  };
  SOURCE_DIRS.forEach(walk);
  return out;
}

/** Source lines without comments (JSDoc, // and block-comment lines). */
function codeLines(file: string): Array<[number, string]> {
  return fs
    .readFileSync(path.join(ROOT, file), 'utf8')
    .split('\n')
    .map((line, i): [number, string] => [i + 1, line])
    .filter(([, line]) => !/^\s*(\*|\/\/|\/\*)/.test(line));
}

const FILES = sourceFiles();

/** Where the defaults themselves are defined (fallbacks for a failed read). */
const DEFAULT_DEFINITIONS = new Set([
  'lib/affiliate/constants.ts',
  'lib/affiliate/db.ts',
  'lib/affiliate/commission-calculator.ts',
  'lib/dlocal/constants.ts',
  // Browser fallback shown until /api/config/affiliate answers
  'lib/hooks/useAffiliateConfig.ts',
  'money-service/src/affiliate/affiliate.constants.ts',
  'money-service/src/affiliate/affiliate-config.service.ts',
  'money-service/src/affiliate/commission-calculator.ts',
  'money-service/src/dlocal/dlocal.constants.ts',
]);

function offenders(pattern: RegExp, allow: Set<string> = new Set()): string[] {
  const hits: string[] = [];
  for (const file of FILES) {
    if (allow.has(file)) continue;
    for (const [n, line] of codeLines(file)) {
      if (pattern.test(line)) hits.push(`${file}:${n}: ${line.trim()}`);
    }
  }
  return hits;
}

describe('SystemConfig figures are never hardcoded', () => {
  it('finds the source tree', () => {
    expect(FILES.length).toBeGreaterThan(500);
    expect(FILES).toContain('app/api/payments/dlocal/create/route.ts');
    expect(FILES).toContain(
      'money-service/src/dlocal/dlocal-payment.controller.ts'
    );
  });

  it('no user-facing text states a price or a discount/commission rate', () => {
    const figure = new RegExp(
      [
        String.raw`\$\s?(29|49|290|490|50|75|1\.99|23\.20|5\.80|4\.64)(\.00)?\b`,
        String.raw`\b(10|15|20|25|30)\s?%\s?(off|discount|commission|recurring|revshare|lifetime|monthly|share)`,
        String.raw`\b(commission|discount)\s?\(?(10|20|25|30)\s?%`,
        String.raw`SAVE \d+%`,
      ].join('|'),
      'i'
    );
    expect(offenders(figure)).toEqual([]);
  });

  it('charge, email and display code reads prices from SystemConfig, not the static defaults', () => {
    const staticDefault =
      /PRICING\.(MONTHLY_USD|THREE_DAY_USD)|AFFILIATE_CONFIG\.(DISCOUNT_PERCENT|COMMISSION_PERCENT|BASE_PRICE_USD|CODES_PER_MONTH)/;
    expect(offenders(staticDefault, DEFAULT_DEFINITIONS)).toEqual([]);
  });

  it('no price is assigned as a number literal', () => {
    // e.g. `amountUsd = 29`, `const PRO_MONTHLY_PRICE = 29`, `? 290 : 29`
    const literalPrice =
      /\b(amount\w*|\w*[Pp]rice\w*|PRICE\w*)\s*(:\s*number\s*)?[=:]\s*(29|49|290|1\.99)(\.0+)?\b|\?\s*290\s*:\s*29\b/;
    const allow = new Set([
      ...DEFAULT_DEFINITIONS,
      // The shared catalog default, documented as "not the live price"
      'lib/tier-config.ts',
      // Admin settings form: initial state until the saved values load
      'app/admin/settings/affiliate/page.tsx',
      // Test-mode mock status only (NODE_ENV=test / no API key)
      'lib/dlocal/dlocal-payment.service.ts',
      'money-service/src/dlocal/dlocal-payment.service.ts',
    ]);
    expect(offenders(literalPrice, allow)).toEqual([]);
  });

  it('the retired NEXT_PUBLIC_PRO_PRICE_* env price is not read again', () => {
    expect(offenders(/process\.env\[?['".]?NEXT_PUBLIC_PRO_PRICE/)).toEqual([]);
  });

  it('no dictionary text states a business figure (placeholders instead)', () => {
    const en = JSON.parse(
      fs.readFileSync(
        path.join(ROOT, 'lib/i18n/dictionaries/en-GB.json'),
        'utf8'
      )
    ) as Record<string, string>;
    const figure = /(\$\s?\d|\d+(\.\d+)?\s?%|%\s?\d)/;
    const business =
      /(commission|discount|off\b|payout|threshold|price|pro\b|\/mo|annual|monthly|revshare|share|pool|save|earn|promo|minimum|renewal|referr|subscri|charge|billed)/i;
    // Figures that are not SystemConfig settings: sample XAUUSD alert
    // prices, alert tolerance, VAT, a mock dashboard metric.
    const allow = new Set([
      '82% PRO Conversion',
      'Price < $2,634.50',
      'Price = $2,634.50',
      'Price > $2,648.00',
      'Price > $2,648.50',
      'XAUUSD Price > $2,648.50',
      'alerts.condition_equals_desc',
      'alerts.equals_tolerance_note',
      'billing.reverse_charge',
      'worldGold.notes.jp',
      'worldGold.notes.in',
    ]);
    const hits = Object.entries(en)
      .filter(([k, v]) => !allow.has(k) && figure.test(v) && business.test(v))
      .map(([k, v]) => `${JSON.stringify(k)} => ${v}`);
    expect(hits).toEqual([]);
  });
});

describe('Reseller SystemConfig keys stay in admin / reseller server modules', () => {
  /** Where `reseller_*` SystemConfig keys may be written as string literals. */
  const RESELLER_KEY_HOMES = [
    'lib/reseller/',
    'app/api/admin/settings/reseller/',
    'app/admin/settings/reseller/',
    'money-service/src/reseller/',
  ];
  const homed = (file: string): boolean =>
    RESELLER_KEY_HOMES.some((prefix) => file.startsWith(prefix));

  it('scans lib/reseller and the reseller admin settings page and route', () => {
    expect(FILES).toContain('lib/reseller/config.ts');
    expect(FILES).toContain('lib/reseller/agreement-template.ts');
    expect(FILES).toContain('app/admin/settings/reseller/page.tsx');
    expect(FILES).toContain('app/api/admin/settings/reseller/route.ts');
  });

  it('a reseller_* SystemConfig key literal appears nowhere else in the source tree', () => {
    const keyLiteral = /['"`]reseller_[a-z0-9_]+['"`]/;
    const outside = FILES.filter((file) => !homed(file));
    const hits: string[] = [];
    for (const file of outside) {
      for (const [n, line] of codeLines(file)) {
        if (keyLiteral.test(line)) hits.push(`${file}:${n}: ${line.trim()}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it('no public config route and no NEXT_PUBLIC_* variable carries reseller settings (Agreement 8.2)', () => {
    const publicRoutes = FILES.filter(
      (file) =>
        file.startsWith('app/api/config/') ||
        file.startsWith('app/api/public/') ||
        file === 'lib/hooks/useAffiliateConfig.ts'
    );
    expect(publicRoutes.length).toBeGreaterThan(0);
    expect(
      offenders(
        /reseller/i,
        new Set(FILES.filter((f) => !publicRoutes.includes(f)))
      )
    ).toEqual([]);
    expect(offenders(/NEXT_PUBLIC_[A-Z_]*RESELLER/i)).toEqual([]);
  });

  it('the four money keys have no code default and the others stay inside their bounds', () => {
    const source = fs.readFileSync(
      path.join(ROOT, 'lib/reseller/config.ts'),
      'utf8'
    );
    for (const name of [
      'wholesalePriceUsd',
      'retailPriceUsd',
      'viewBonusRatePer1kUsd',
      'viewBonusCapUsd',
    ]) {
      const block = new RegExp(`\\n  ${name}: \\{[\\s\\S]*?\\n  \\},`).exec(
        source
      );
      expect(block?.[0]).toBeDefined();
      expect(block?.[0]).toMatch(/default: null,/);
      expect(block?.[0]).toMatch(/money: true,/);
    }
  });

  it('lib/reseller and the reseller admin page hold no price literal', () => {
    const resellerFiles = FILES.filter(homed);
    const literalMoney =
      /\b(\w*[Pp]rice\w*|\w*Usd|\w*Rate\w*|\w*Cap\w*)\s*(:\s*number\s*)?[=:]\s*\d+(\.\d+)?\b/;
    const allowedFiles = new Set(['lib/reseller/config.ts']);
    const hits: string[] = [];
    for (const file of resellerFiles) {
      if (allowedFiles.has(file)) continue;
      for (const [n, line] of codeLines(file)) {
        // `amountUsd: 0` is not a price: it is the confidentiality sentinel a
        // redeemed pass is stored with (Agreement 8.2), so MRR and every customer
        // surface read "no price". Any other figure still fails.
        if (/\bamountUsd:\s*0,?\s*$/.test(line)) continue;
        if (literalMoney.test(line)) hits.push(`${file}:${n}: ${line.trim()}`);
      }
    }
    expect(hits).toEqual([]);
  });
});

describe('Remittance SystemConfig figures come only from SystemConfig (S-2)', () => {
  /**
   * Remittance-owned source: a folder named `remittance*`, or `/pay/local`. The Reseller program's
   * own "remittance" (its wholesale payments) is a different domain and stays outside.
   */
  const isRemittanceFile = (file: string): boolean =>
    /(^|\/)(remittance[^/]*|pay\/local)\//.test(file) &&
    !/(^|\/)reseller\//.test(file);

  const OURS = FILES.filter(isRemittanceFile);

  /** `?? 20`, `|| 20`, `?? '30'`, `??= 15` */
  const NUMERIC_FALLBACK = /(\?\?|\|\|)=?\s*\(?\s*['"`]?[-+]?\$?\.?\d/;
  /** `placeholder="20.00"`, `defaultValue={15}`, `.default('30')`, `@default(20)` */
  const PREFILLED_FIGURE =
    /(\b(placeholder|defaultValue)\s*=\s*\{?|\bdefault\()\s*['"`]?\$?\d/;
  /** `priceUsd = 20`, `feePct: 15`, `const DAYS = '30'` */
  const LITERAL_FIGURE =
    /\b\w*(price|Price|PRICE|fee|Fee|FEE|days|Days|DAYS|duration|Duration|DURATION|Usd|USD|Pct|PCT)\w*\??\s*(:\s*number\s*)?(=(?!=)|:)\s*['"`]?[-+]?\$?\d/;
  /** "$20.00", "15% fee", "30-day pass" written into text */
  const FIGURE_IN_TEXT =
    /\$\s?(\d+\.\d{2}|\d{2,})|(?<![[\w-])\d+(\.\d+)?\s?%(?![\]\w])|\b\d+[\s-]days?\b/i;

  function hitsIn(files: string[], pattern: RegExp): string[] {
    return offenders(pattern, new Set(FILES.filter((f) => !files.includes(f))));
  }

  it('scans the remittance readers in both services', () => {
    expect(OURS).toEqual(
      expect.arrayContaining([
        'lib/remittance/config.ts',
        'money-service/src/remittance/remittance-config.rules.ts',
        'money-service/src/remittance/remittance-config.service.ts',
      ])
    );
  });

  it('the patterns catch what they ban and let ordinary code through', () => {
    for (const line of [
      'const price = row ?? 20;',
      'const fee = stored || 15;',
      "const days = stored ?? '30';",
      'days ??= 30;',
    ]) {
      expect([line, NUMERIC_FALLBACK.test(line)]).toEqual([line, true]);
    }
    for (const line of [
      '<Input placeholder="20.00" />',
      "<Input defaultValue={'15'} />",
      'z.number().default(30)',
    ]) {
      expect([line, PREFILLED_FIGURE.test(line)]).toEqual([line, true]);
    }
    for (const line of [
      'const monthlyRetailPriceUsd = 20;',
      '  feePct: 15,',
      "  durationDays: '30',",
    ]) {
      expect([line, LITERAL_FIGURE.test(line)]).toEqual([line, true]);
    }
    for (const line of ["title: 'Pay $20.00'", "'15% fee'", "'30-day pass'"]) {
      expect([line, FIGURE_IN_TEXT.test(line)]).toEqual([line, true]);
    }
    for (const line of [
      "const fraction = match[1] ?? '';",
      '  default: null,',
      'if (durationDays === 0) return;',
      'className="translate-x-[-50%]"',
    ]) {
      expect([
        line,
        [
          NUMERIC_FALLBACK,
          PREFILLED_FIGURE,
          LITERAL_FIGURE,
          FIGURE_IN_TEXT,
        ].some((pattern) => pattern.test(line)),
      ]).toEqual([line, false]);
    }
  });

  it('a remittance_* SystemConfig key literal appears only in remittance folders', () => {
    const outside = FILES.filter((file) => !isRemittanceFile(file));
    expect(hitsIn(outside, /['"`]remittance_[a-z0-9_]+['"`]/)).toEqual([]);
  });

  it('remittance code has no numeric fallback', () => {
    expect(hitsIn(OURS, NUMERIC_FALLBACK)).toEqual([]);
  });

  it('no code anywhere falls back to a number for a remittance figure', () => {
    expect(
      offenders(
        /\b(monthlyRetailPriceUsd|planDurationDays|remittanceFeePct\w*|agentFeePct\w*)\b[^;]*(\?\?|\|\|)\s*['"`]?\d/
      )
    ).toEqual([]);
  });

  it('remittance code writes no price, fee or number of days', () => {
    expect(hitsIn(OURS, PREFILLED_FIGURE)).toEqual([]);
    expect(hitsIn(OURS, LITERAL_FIGURE)).toEqual([]);
    expect(hitsIn(OURS, FIGURE_IN_TEXT)).toEqual([]);
  });

  it.each([
    'lib/remittance/config.ts',
    'money-service/src/remittance/remittance-config.rules.ts',
  ])('%s gives price, duration and fee no code default', (file) => {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const name of [
      'monthlyRetailPriceUsd',
      'planDurationDays',
      'feePct',
    ]) {
      const block = new RegExp(`\\n  ${name}: \\{[\\s\\S]*?\\n  \\},`).exec(
        source
      );
      expect(block?.[0]).toBeDefined();
      expect(block?.[0]).toMatch(/default: null,/);
    }
  });

  it('the seed migration stores the price and the duration, and nothing ever seeds the fee', () => {
    const sql = (file: string): string =>
      fs
        .readFileSync(path.join(ROOT, file), 'utf8')
        .split('\n')
        .filter((line) => !/^\s*--/.test(line))
        .join('\n');
    const seed = sql(
      'prisma/migrations/20270102020000_seed_remittance_defaults/migration.sql'
    );
    expect(seed).toMatch(
      /INSERT INTO "SystemConfig"[\s\S]*'remittance_monthly_retail_price_usd'/
    );
    expect(seed).toMatch(
      /INSERT INTO "SystemConfig"[\s\S]*'remittance_plan_duration_days'/
    );

    const migrations = fs
      .readdirSync(path.join(ROOT, 'prisma/migrations'), {
        withFileTypes: true,
      })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `prisma/migrations/${entry.name}/migration.sql`);
    expect(migrations.length).toBeGreaterThan(70);
    const seeders = [...migrations, 'prisma/seed.ts'].filter((file) =>
      sql(file).includes('remittance_fee_pct')
    );
    expect(seeders).toEqual([]);
  });
});
