/**
 * Public Affiliate Config API
 *
 * Returns current affiliate discount and commission percentages
 * from SystemConfig. This endpoint is public (no authentication required)
 * and is cached for 5 minutes.
 *
 * Also exposes `minimumPayoutUsd` (DECISION-LOG F83, spec §8A.2), resolved
 * through `getDisbursementSettings()` so there is one reader and one set of
 * defaults/bounds. ONLY the minimum is public — the pause switch, batch
 * size, approval window and provider are operational and never appear here.
 *
 * davintrade.com reads this too (M1.0), so it also carries the public program
 * and tier terms that live in code, `schemaVersion`, and `source`: `live`
 * when SystemConfig answered, `fallback` when the code defaults are standing
 * in. A fallback is `no-store`, so neither the CDN nor a consumer's last good
 * copy is replaced by defaults during a database outage.
 *
 * @module app/api/config/affiliate/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import {
  DISBURSEMENT_SETTING_DEFINITIONS,
  getDisbursementSettings,
} from '@/lib/disbursement/settings';
import { AFFILIATE_CONFIG } from '@/lib/affiliate/constants';
import { isPricingV2Enabled } from '@/lib/billing/pricing-flag';
import {
  FREE_TIER_CONFIG,
  PRO_TIER_CONFIG,
  TRIAL_CONFIG,
} from '@/lib/tier-config';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** Program and tier terms that are code constants, not admin settings. */
interface PublicTerms {
  trialDays: number;
  /** Months of one referred subscription that earn commission */
  maxCommissionMonths: number;
  /** A code expires at the end of the month it was issued in */
  codeExpiry: 'END_OF_ISSUE_MONTH';
  payoutMethod: (typeof AFFILIATE_CONFIG.PAYMENT_METHODS)[number];
  payoutFrequency: typeof AFFILIATE_CONFIG.PAYMENT_FREQUENCY;
  maxAlertsFree: number;
  maxAlertsPro: number;
}

type PublicPlan = 'monthly' | 'four_month' | 'yearly';

interface AffiliateConfigResponse extends PublicTerms {
  schemaVersion: 1;
  source: 'live' | 'fallback';
  discountPercent: number;
  commissionPercent: number;
  codesPerMonth: number;
  regularPrice: number;
  threeDayPrice: number;
  /** Annual PRO price in USD, billed once a year */
  annualPrice: number;
  /** Four-month PRO price in USD, billed once every four months */
  fourMonthPrice: number;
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
// DEFAULT VALUES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** Default values used when SystemConfig entries don't exist */
const DEFAULTS = {
  affiliate_discount_percent: '20.0',
  affiliate_commission_percent: '20.0',
  affiliate_codes_per_month: '15',
  affiliate_base_price: '29.0',
  affiliate_three_day_price: '1.99',
  affiliate_annual_price: '290.0',
  affiliate_four_month_price: '80',
} as const;

const PUBLIC_TERMS: PublicTerms = {
  trialDays: TRIAL_CONFIG.DURATION_DAYS,
  maxCommissionMonths: AFFILIATE_CONFIG.MAX_RECURRING_COMMISSION_MONTHS,
  // calculateEndOfMonth() in lib/affiliate/code-generator.ts and in
  // money-service's CodeGeneratorService.
  codeExpiry: 'END_OF_ISSUE_MONTH',
  payoutMethod: AFFILIATE_CONFIG.PAYMENT_METHODS[0],
  payoutFrequency: AFFILIATE_CONFIG.PAYMENT_FREQUENCY,
  maxAlertsFree: FREE_TIER_CONFIG.maxAlerts,
  maxAlertsPro: PRO_TIER_CONFIG.maxAlerts,
};

/** The billing periods a new customer may buy, by the PRICING_V2_ENABLED flag. */
function publicPlans(): PublicPlan[] {
  return isPricingV2Enabled()
    ? ['four_month', 'yearly']
    : ['monthly', 'yearly'];
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// GET HANDLER
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * GET /api/config/affiliate
 *
 * Returns current affiliate configuration.
 * Public endpoint - no authentication required.
 * Response is cached for 5 minutes for performance.
 */
export async function GET(
  _request: NextRequest
): Promise<NextResponse<AffiliateConfigResponse | { error: string }>> {
  try {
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

    // Parse values with fallbacks to defaults
    const response: AffiliateConfigResponse = {
      schemaVersion: 1,
      source: 'live',
      ...PUBLIC_TERMS,
      discountPercent: parseFloat(
        configMap['affiliate_discount_percent'] ??
          DEFAULTS['affiliate_discount_percent']
      ),
      commissionPercent: parseFloat(
        configMap['affiliate_commission_percent'] ??
          DEFAULTS['affiliate_commission_percent']
      ),
      codesPerMonth: parseInt(
        configMap['affiliate_codes_per_month'] ??
          DEFAULTS['affiliate_codes_per_month'],
        10
      ),
      regularPrice: parseFloat(
        configMap['affiliate_base_price'] ?? DEFAULTS['affiliate_base_price']
      ),
      threeDayPrice: parseFloat(
        configMap['affiliate_three_day_price'] ??
          DEFAULTS['affiliate_three_day_price']
      ),
      annualPrice: parseFloat(
        configMap['affiliate_annual_price'] ??
          DEFAULTS['affiliate_annual_price']
      ),
      fourMonthPrice: parseFloat(
        configMap['affiliate_four_month_price'] ??
          DEFAULTS['affiliate_four_month_price']
      ),
      publicPlans: publicPlans(),
      minimumPayoutUsd,
      lastUpdated: latestUpdate?.toISOString() ?? new Date().toISOString(),
    };

    // Return with cache headers (5 minutes)
    return NextResponse.json(response, {
      headers: {
        'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=60',
      },
    });
  } catch (error) {
    console.error('[Config API] Failed to fetch affiliate config:', error);

    // Return defaults on error to prevent UI breakage
    const fallbackResponse: AffiliateConfigResponse = {
      schemaVersion: 1,
      source: 'fallback',
      ...PUBLIC_TERMS,
      discountPercent: parseFloat(DEFAULTS.affiliate_discount_percent),
      commissionPercent: parseFloat(DEFAULTS.affiliate_commission_percent),
      codesPerMonth: parseInt(DEFAULTS.affiliate_codes_per_month, 10),
      regularPrice: parseFloat(DEFAULTS.affiliate_base_price),
      threeDayPrice: parseFloat(DEFAULTS.affiliate_three_day_price),
      annualPrice: parseFloat(DEFAULTS.affiliate_annual_price),
      fourMonthPrice: parseFloat(DEFAULTS.affiliate_four_month_price),
      publicPlans: publicPlans(),
      minimumPayoutUsd:
        DISBURSEMENT_SETTING_DEFINITIONS.minimumPayoutUsd.default,
      lastUpdated: new Date().toISOString(),
    };

    return NextResponse.json(fallbackResponse, {
      headers: { 'Cache-Control': 'no-store' },
    });
  }
}
