/**
 * The server flag that switches the public plans to four-month and yearly
 * (WP-A2). Off by default: with it unset the checkout, the plan change and the
 * dLocal routes behave as they did before.
 *
 * The flag is read in each service from its own environment, so it must be set
 * on the web app AND on the money-service, or the two stacks disagree. Import-
 * free; a byte-copy test keeps money-service/src/stripe/pricing-flag.ts
 * identical.
 *
 * @module lib/billing/pricing-flag
 */

/** True only for the exact value `true` of `PRICING_V2_ENABLED`. */
export function isPricingV2Enabled(
  env: Readonly<Record<string, string | undefined>> = process.env
): boolean {
  return env['PRICING_V2_ENABLED'] === 'true';
}
