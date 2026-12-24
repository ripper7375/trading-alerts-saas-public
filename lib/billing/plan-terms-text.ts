/**
 * The two PRO terms an admin can change (/admin/settings/affiliate): the length
 * of the free trial and the number of active alerts. Safe in the browser.
 *
 * Text carries them as `{trialDays}` and `{maxAlerts}`; the translator fills
 * them in, so a change needs no new translation.
 *
 * @module lib/billing/plan-terms-text
 */

import { PRO_TIER_CONFIG, TRIAL_CONFIG } from '@/lib/tier-config';

export interface PlanTerms {
  trialDays: number;
  maxAlerts: number;
}

/** What the system applies while SystemConfig has no row. */
export const DEFAULT_PLAN_TERMS: PlanTerms = {
  trialDays: TRIAL_CONFIG.DURATION_DAYS,
  maxAlerts: PRO_TIER_CONFIG.maxAlerts,
};

/** The terms of a config answer; the applied default for one it does not carry. */
export function planTermsFrom(config: object | null | undefined): PlanTerms {
  const terms = (config ?? {}) as {
    trialDays?: number;
    maxAlertsPro?: number;
  };
  return {
    trialDays: terms.trialDays ?? DEFAULT_PLAN_TERMS.trialDays,
    maxAlerts: terms.maxAlertsPro ?? DEFAULT_PLAN_TERMS.maxAlerts,
  };
}

export function fillPlanTerms(
  text: string,
  terms: PlanTerms = DEFAULT_PLAN_TERMS
): string {
  if (!text.includes('{')) return text;
  return text
    .replace(/\{trialDays\}/g, String(terms.trialDays))
    .replace(/\{maxAlerts\}/g, String(terms.maxAlerts));
}
