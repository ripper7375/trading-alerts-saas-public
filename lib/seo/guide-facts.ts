/**
 * The live figures and switches the guide quotes: SystemConfig prices and
 * limits, the Thai trial switch and whether the AI analyst is on.
 *
 * @module lib/seo/guide-facts
 */

import 'server-only';

import { seedPublicConfig } from '@/lib/billing/public-config';
import { formatCurrencyAmount } from '@/lib/country-config';
import { replyAvailability } from '@/lib/reply/server/flags';
import { isThTransferEnabled } from '@/lib/trial/th-transfer-flag';
import type { GuideFacts, GuidePlan } from './guide-content';

const PRICE_FIELD = {
  monthly: 'regularPrice',
  four_month: 'fourMonthPrice',
  yearly: 'annualPrice',
} as const;

/** A plan with no readable price is left out: never a figure written here. */
export async function getGuideFacts(language: string): Promise<GuideFacts> {
  const config = await seedPublicConfig();
  const figures = 'maxAlertsPro' in config ? config : null;

  const plans: GuidePlan[] = [];
  for (const id of config.publicPlans) {
    const usd = figures?.[PRICE_FIELD[id]];
    if (typeof usd !== 'number') continue;
    plans.push({
      id,
      price: formatCurrencyAmount(usd, { currency: 'USD', language }),
    });
  }

  return {
    maxAlerts: figures?.maxAlertsPro ?? null,
    plans,
    thaiTrialDays: figures && isThTransferEnabled() ? figures.trialDays : null,
    aiAnalystPending: replyAvailability(process.env) !== 'live',
  };
}
