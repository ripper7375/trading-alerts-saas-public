/**
 * useAffiliateConfig Hook
 *
 * Fetches dynamic affiliate configuration from SystemConfig.
 * Admin can change discount and commission percentages from dashboard,
 * and all pages using this hook will automatically update within 5 minutes.
 *
 * @module lib/hooks/useAffiliateConfig
 */

'use client';

import useSWR from 'swr';

import {
  buildPublicPlans,
  type PublicPeriod,
} from '@/lib/billing/public-plans';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Affiliate configuration from SystemConfig
 */
export interface AffiliateConfig {
  /** Shape version of this response */
  schemaVersion: 1;
  /** `fallback` means SystemConfig did not answer and these are code defaults */
  source: 'live' | 'fallback';
  /** Customer discount percentage (e.g., 20 for 20%) */
  discountPercent: number;
  /** Affiliate commission percentage (e.g., 20 for 20%) */
  commissionPercent: number;
  /** Number of codes distributed per affiliate per month */
  codesPerMonth: number;
  /** Base subscription price in USD */
  regularPrice: number;
  /** 3-day trial plan price in USD (dLocal only) */
  threeDayPrice: number;
  /** Annual PRO price in USD, billed once a year */
  annualPrice: number;
  /**
   * Four-month PRO price in USD (WP-A2). Optional: a server from before the
   * change does not send it.
   */
  fourMonthPrice?: number;
  /**
   * The billing periods offered to new customers, from the server flag
   * (WP-A2). Optional for the same reason; absent means monthly and yearly.
   */
  publicPlans?: PublicPeriod[];
  /** Minimum approved balance (USD) before a payout (DECISION-LOG F83) */
  minimumPayoutUsd: number;
  /** ISO timestamp of when config was last updated */
  lastUpdated: string;
  /** Length of the PRO free trial */
  trialDays: number;
  /** Months of one referred subscription that earn commission */
  maxCommissionMonths: number;
  /** A code expires at the end of the month it was issued in */
  codeExpiry: 'END_OF_ISSUE_MONTH';
  payoutMethod: 'WISE';
  payoutFrequency: 'MONTHLY';
  /** Active price alerts allowed on each tier */
  maxAlertsFree: number;
  maxAlertsPro: number;
}

/**
 * Return type for useAffiliateConfig hook
 */
export interface UseAffiliateConfigReturn {
  /** Full configuration object (undefined while loading) */
  config: AffiliateConfig | undefined;
  /** Current discount percentage (default: 20) */
  discountPercent: number;
  /** Current commission percentage (default: 20) */
  commissionPercent: number;
  /** Number of codes distributed per month (default: 15) */
  codesPerMonth: number;
  /** Base subscription price (default: 29.00) */
  regularPrice: number;
  /** 3-day trial plan price (default: 1.99) */
  threeDayPrice: number;
  /** Annual PRO price, billed once a year (default: 290.00) */
  annualPrice: number;
  /** Four-month PRO price, billed every four months (default: 80.00) */
  fourMonthPrice: number;
  /** The billing periods on sale, from the server flag (today's monthly and yearly until it says otherwise) */
  publicPlans: PublicPeriod[];
  /** True when four-month and yearly are the plans on sale */
  pricingV2: boolean;
  /**
   * Percent saved by paying yearly (0 or more): against 12 monthly payments, or
   * against three four-month periods when four-month is the plan on sale.
   */
  annualSavingsPercent: number;
  /** Minimum payout in USD (default: 50) — admin-editable at /admin/disbursement/settings */
  minimumPayoutUsd: number;
  /** Helper function to calculate discounted price */
  calculateDiscountedPrice: (price: number) => number;
  /** Helper function to calculate commission amount */
  calculateCommissionAmount: (price: number) => number;
  /** Helper function to calculate discount amount */
  calculateDiscountAmount: (price: number) => number;
  /**
   * Whether the program may be advertised: the config has been read from
   * SystemConfig and the discount or the commission is above 0. While both
   * are 0 the program is neutral and hidden from public pages (it still
   * works by direct link); while the config is loading, failed or is the
   * code-default fallback it is hidden too, so nothing flashes on the page.
   */
  programVisible: boolean;
  /** Loading state */
  isLoading: boolean;
  /** Error state */
  error: Error | undefined;
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// DEFAULT VALUES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** Default values used when config is loading or unavailable */
const DEFAULTS = {
  discountPercent: 20,
  commissionPercent: 20,
  codesPerMonth: 15,
  regularPrice: 29.0,
  threeDayPrice: 1.99,
  annualPrice: 290.0,
  fourMonthPrice: 80.0,
  minimumPayoutUsd: 50,
} as const;

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// FETCHER
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Fetch affiliate config from API
 */
async function fetcher(url: string): Promise<AffiliateConfig> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Failed to fetch affiliate config');
  }
  return response.json();
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// HOOK
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Hook to fetch dynamic affiliate configuration from SystemConfig.
 *
 * Configuration is cached with SWR and auto-refreshes every 5 minutes.
 * Revalidates on window focus for near real-time updates.
 *
 * @returns Affiliate configuration with helper functions
 *
 * @example
 * ```tsx
 * 'use client';
 *
 * import { useAffiliateConfig } from '@/lib/hooks/useAffiliateConfig';
 *
 * export default function PricingComponent() {
 *   const {
 *     discountPercent,
 *     commissionPercent,
 *     calculateDiscountedPrice,
 *     isLoading
 *   } = useAffiliateConfig();
 *
 *   if (isLoading) return <div>Loading...</div>;
 *
 *   const regularPrice = 29.00;
 *   const discountedPrice = calculateDiscountedPrice(regularPrice);
 *
 *   return (
 *     <div>
 *       <p>Regular price: ${regularPrice.toFixed(2)}</p>
 *       <p>With affiliate code: ${discountedPrice.toFixed(2)}</p>
 *       <p>You save: {discountPercent}%</p>
 *       <p>Earn {commissionPercent}% commission per sale!</p>
 *     </div>
 *   );
 * }
 * ```
 */
export function useAffiliateConfig(): UseAffiliateConfigReturn {
  const { data, error, isLoading } = useSWR<AffiliateConfig>(
    '/api/config/affiliate',
    fetcher,
    {
      // Refresh every 5 minutes
      refreshInterval: 300000,
      // Deduplicate requests within 1 minute
      dedupingInterval: 60000,
      // Revalidate when user focuses window
      revalidateOnFocus: true,
      // Don't revalidate on reconnect (data is relatively static)
      revalidateOnReconnect: false,
      // Keep previous data while revalidating
      keepPreviousData: true,
      // Fallback data for SSR
      fallbackData: undefined,
    }
  );

  // Get current values with fallback to defaults
  const discountPercent = data?.discountPercent ?? DEFAULTS.discountPercent;
  const commissionPercent =
    data?.commissionPercent ?? DEFAULTS.commissionPercent;
  const codesPerMonth = data?.codesPerMonth ?? DEFAULTS.codesPerMonth;
  const regularPrice = data?.regularPrice ?? DEFAULTS.regularPrice;
  const threeDayPrice = data?.threeDayPrice ?? DEFAULTS.threeDayPrice;
  const annualPrice = data?.annualPrice ?? DEFAULTS.annualPrice;
  const fourMonthPrice = data?.fourMonthPrice ?? DEFAULTS.fourMonthPrice;
  // The plans on sale follow the server flag; absent (loading, an older
  // server) they are today's monthly and yearly, so nothing four-month is
  // promised before the server says so.
  const plans = buildPublicPlans({
    publicPlans: data?.publicPlans,
    regularPrice,
    fourMonthPrice,
    annualPrice,
  });
  // Flag off: against twelve months at the monthly price; on: against three
  // four-month periods.
  const annualSavingsPercent = plans.yearlySavingsPercent;
  const minimumPayoutUsd = data?.minimumPayoutUsd ?? DEFAULTS.minimumPayoutUsd;
  // Only a live answer counts: the loading defaults and the code-default
  // fallback are 20/20 and must not make the program appear.
  const programVisible =
    data !== undefined &&
    data.source !== 'fallback' &&
    (data.discountPercent > 0 || data.commissionPercent > 0);

  /**
   * Calculate price after applying affiliate discount
   * @param price - Original price
   * @returns Price after discount
   */
  const calculateDiscountedPrice = (price: number): number => {
    return price * (1 - discountPercent / 100);
  };

  /**
   * Calculate commission amount from discounted price
   * @param price - Original price (will apply discount first)
   * @returns Commission amount affiliate earns
   */
  const calculateCommissionAmount = (price: number): number => {
    const discountedPrice = calculateDiscountedPrice(price);
    return discountedPrice * (commissionPercent / 100);
  };

  /**
   * Calculate discount amount
   * @param price - Original price
   * @returns Amount saved with affiliate discount
   */
  const calculateDiscountAmount = (price: number): number => {
    return price * (discountPercent / 100);
  };

  return {
    config: data,
    discountPercent,
    commissionPercent,
    codesPerMonth,
    regularPrice,
    threeDayPrice,
    annualPrice,
    fourMonthPrice,
    publicPlans: plans.periods,
    pricingV2: plans.pricingV2,
    annualSavingsPercent,
    minimumPayoutUsd,
    calculateDiscountedPrice,
    calculateCommissionAmount,
    calculateDiscountAmount,
    programVisible,
    isLoading,
    error,
  };
}

export default useAffiliateConfig;
