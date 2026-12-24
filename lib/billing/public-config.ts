/**
 * The public plan prices and program terms: one reader of SystemConfig for the
 * `/api/config/affiliate` route, the server render of the pages and the admin
 * save.
 *
 * No price is written in this file. A price SystemConfig has no row for is
 * `null`, and checkout refuses to charge it (lib/affiliate/db).
 *
 * How the figures stay current:
 * - a page render reads SystemConfig at most once a minute per server instance;
 * - the public API reads it on every request the CDN does not answer
 *   (the CDN keeps an answer for one minute);
 * - saving on /admin/settings/affiliate reads it again at once.
 *
 * Every successful read is kept as the "last real value", in memory and in
 * Redis (shared by all instances and kept across deploys). It is used only
 * while SystemConfig does not answer, and only for 24 hours.
 *
 * @module lib/billing/public-config
 */

import { prisma } from '@/lib/db/prisma';
import { getCache, setCache } from '@/lib/cache/cache-manager';
import { getDisbursementSettings } from '@/lib/disbursement/settings';
import { AFFILIATE_CONFIG } from '@/lib/affiliate/constants';
import { isPricingV2Enabled } from '@/lib/billing/pricing-flag';
import { PLAN_TERM_KEYS, planTermsFromRows } from '@/lib/billing/plan-terms';
import { FREE_TIER_CONFIG } from '@/lib/tier-config';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** Program and tier terms. */
export interface PublicTerms {
  /** Admin setting `pro_trial_days` */
  trialDays: number;
  /** Months of one referred subscription that earn commission */
  maxCommissionMonths: number;
  /** A code expires at the end of the month it was issued in */
  codeExpiry: 'END_OF_ISSUE_MONTH';
  payoutMethod: (typeof AFFILIATE_CONFIG.PAYMENT_METHODS)[number];
  payoutFrequency: typeof AFFILIATE_CONFIG.PAYMENT_FREQUENCY;
  maxAlertsFree: number;
  /** Admin setting `pro_max_alerts` */
  maxAlertsPro: number;
}

type PublicPlan = 'monthly' | 'four_month' | 'yearly';

export interface AffiliateConfigResponse extends PublicTerms {
  schemaVersion: 1;
  /** `fallback`: SystemConfig did not answer and these are the last real figures */
  source: 'live' | 'fallback';
  /** `null` while SystemConfig has no row for it; the same for each price */
  discountPercent: number | null;
  commissionPercent: number;
  codesPerMonth: number;
  regularPrice: number | null;
  threeDayPrice: number | null;
  /** Annual PRO price in USD, billed once a year */
  annualPrice: number | null;
  /** Four-month PRO price in USD, billed once every four months */
  fourMonthPrice: number | null;
  /**
   * The billing periods offered to new customers: `monthly` and `yearly`
   * today, `four_month` and `yearly` while PRICING_V2_ENABLED is on. The
   * client follows the server flag instead of keeping its own.
   */
  publicPlans: PublicPlan[];
  /** Minimum approved balance (USD) before an affiliate is paid */
  minimumPayoutUsd: number;
  lastUpdated: string;
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// PROGRAM RATES WITHOUT A ROW
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * While these two rows do not exist, commissions and code distribution apply
 * these values (lib/affiliate/db), so they are what is true to show. Prices
 * and the discount have no such stand-in: checkout refuses without their rows.
 */
const APPLIED_WITHOUT_ROW = {
  affiliate_commission_percent: '20.0',
  affiliate_codes_per_month: '15',
} as const;

const CODE_TERMS: Omit<PublicTerms, 'trialDays' | 'maxAlertsPro'> = {
  maxCommissionMonths: AFFILIATE_CONFIG.MAX_RECURRING_COMMISSION_MONTHS,
  // calculateEndOfMonth() in lib/affiliate/code-generator.ts and in
  // money-service's CodeGeneratorService.
  codeExpiry: 'END_OF_ISSUE_MONTH',
  payoutMethod: AFFILIATE_CONFIG.PAYMENT_METHODS[0],
  payoutFrequency: AFFILIATE_CONFIG.PAYMENT_FREQUENCY,
  maxAlertsFree: FREE_TIER_CONFIG.maxAlerts,
};

/** The billing periods a new customer may buy, by the PRICING_V2_ENABLED flag. */
function publicPlans(): PublicPlan[] {
  return isPricingV2Enabled()
    ? ['four_month', 'yearly']
    : ['monthly', 'yearly'];
}

/** What SystemConfig says now. Throws when the database does not answer. */
export async function readPublicConfig(): Promise<AffiliateConfigResponse> {
  // Fetch all affiliate config keys from SystemConfig
  const configs = await prisma.systemConfig.findMany({
    where: {
      key: {
        in: [
          'affiliate_discount_percent',
          'affiliate_commission_percent',
          'affiliate_codes_per_month',
          'affiliate_base_price',
          'affiliate_three_day_price',
          'affiliate_annual_price',
          'affiliate_four_month_price',
          ...Object.values(PLAN_TERM_KEYS),
        ],
      },
    },
  });

  // Payout minimum via the disbursement settings reader (never throws)
  const { minimumPayoutUsd } = await getDisbursementSettings(prisma);

  // Create a map for easy lookup
  const configMap: Record<string, string> = {};
  let latestUpdate: Date | null = null;

  for (const config of configs) {
    configMap[config.key] = config.value;
    if (!latestUpdate || config.updatedAt > latestUpdate) {
      latestUpdate = config.updatedAt;
    }
  }

  const stored = (key: string): number | null => {
    const value = Number.parseFloat(configMap[key] ?? '');
    return Number.isFinite(value) ? value : null;
  };

  const terms = planTermsFromRows(configMap);

  return {
    schemaVersion: 1,
    source: 'live',
    ...CODE_TERMS,
    trialDays: terms.trialDays,
    maxAlertsPro: terms.maxAlerts,
    discountPercent: stored('affiliate_discount_percent'),
    commissionPercent: parseFloat(
      configMap['affiliate_commission_percent'] ??
        APPLIED_WITHOUT_ROW['affiliate_commission_percent']
    ),
    codesPerMonth: parseInt(
      configMap['affiliate_codes_per_month'] ??
        APPLIED_WITHOUT_ROW['affiliate_codes_per_month'],
      10
    ),
    regularPrice: stored('affiliate_base_price'),
    threeDayPrice: stored('affiliate_three_day_price'),
    annualPrice: stored('affiliate_annual_price'),
    fourMonthPrice: stored('affiliate_four_month_price'),
    publicPlans: publicPlans(),
    minimumPayoutUsd,
    lastUpdated: latestUpdate?.toISOString() ?? new Date().toISOString(),
  };
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// LAST REAL VALUE
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** How long one server instance reuses what it read for page renders. */
const FRESH_MS = 60_000;
/** A page never waits longer than this for SystemConfig. */
const READ_TIMEOUT_MS = 1_500;
/** Nor longer than this for Redis. */
const STORE_TIMEOUT_MS = 500;
/** How old a last real value may be before no figure is better than it. */
const LAST_REAL_MAX_AGE_SECONDS = 24 * 60 * 60;
/** Versioned: change it when the shape of the stored answer changes. */
const LAST_REAL_KEY = 'public-config:last-real:v1';

interface Reading {
  at: number;
  value: AffiliateConfigResponse;
}

let memory: Reading | null = null;

/** Without Redis (a local run, a build) the value lives in memory only. */
const hasSharedStore = (): boolean => Boolean(process.env['REDIS_URL']);

/** `work`, or `null` when it takes longer than `ms`. */
async function within<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Read SystemConfig now and keep the answer as the last real value. Throws when
 * the database does not answer.
 */
export async function refreshPublicConfig(): Promise<AffiliateConfigResponse> {
  const value = await readPublicConfig();
  memory = { at: Date.now(), value };
  if (hasSharedStore()) {
    await within(
      setCache(LAST_REAL_KEY, memory, LAST_REAL_MAX_AGE_SECONDS),
      STORE_TIMEOUT_MS
    );
  }
  return value;
}

/** The newest real answer of the last 24 hours, marked `fallback`, or `null`. */
export async function lastRealPublicConfig(): Promise<AffiliateConfigResponse | null> {
  const shared = hasSharedStore()
    ? await within(getCache<Reading>(LAST_REAL_KEY), STORE_TIMEOUT_MS)
    : null;
  const newest = shared && (!memory || shared.at > memory.at) ? shared : memory;
  if (!newest || Date.now() - newest.at > LAST_REAL_MAX_AGE_SECONDS * 1000) {
    return null;
  }
  // the plans on sale are an environment flag, so they are never stale
  return { ...newest.value, source: 'fallback', publicPlans: publicPlans() };
}

/** What can be said with no database and no last real value: no figure. */
export function unavailablePublicConfig(): Pick<
  AffiliateConfigResponse,
  'schemaVersion' | 'source' | 'publicPlans'
> {
  return { schemaVersion: 1, source: 'fallback', publicPlans: publicPlans() };
}

/** What the first HTML carries: figures, or only what needs no database. */
export type PublicConfigSeed =
  | AffiliateConfigResponse
  | Pick<AffiliateConfigResponse, 'source' | 'publicPlans'>;

/**
 * The config for the server render. When SystemConfig cannot be read quickly,
 * the last real value; with none, only the plans on sale, so the page prints
 * `—` for every price.
 */
export async function seedPublicConfig(): Promise<PublicConfigSeed> {
  if (memory && Date.now() - memory.at < FRESH_MS) return memory.value;

  try {
    const value = await within(refreshPublicConfig(), READ_TIMEOUT_MS);
    if (value) return value;
  } catch {
    // fall through to the last real value
  }
  return (await lastRealPublicConfig()) ?? unavailablePublicConfig();
}
