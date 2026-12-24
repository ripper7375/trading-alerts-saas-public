/**
 * Server reader of the two PRO terms held in SystemConfig: what enforcement,
 * checkout and e-mails apply.
 *
 * With no row the built-in value applies (it is what the system did before the
 * setting existed). A database error is not hidden: it is thrown, so a
 * checkout or a new alert is refused rather than given a term the admin may
 * have changed.
 *
 * @module lib/billing/plan-terms
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';
import {
  DEFAULT_PLAN_TERMS,
  type PlanTerms,
} from '@/lib/billing/plan-terms-text';

export const PLAN_TERM_KEYS = {
  trialDays: 'pro_trial_days',
  maxAlerts: 'pro_max_alerts',
} as const;

/** Whole numbers only; a row outside these is ignored. */
export const PLAN_TERM_BOUNDS = {
  trialDays: { min: 1, max: 90 },
  maxAlerts: { min: 1, max: 1000 },
} as const;

export function isPlanTerm(name: keyof PlanTerms, value: unknown): boolean {
  const { min, max } = PLAN_TERM_BOUNDS[name];
  return (
    Number.isInteger(value) && Number(value) >= min && Number(value) <= max
  );
}

/** `values` maps SystemConfig keys to their stored strings. */
export function planTermsFromRows(values: Record<string, string>): PlanTerms {
  const read = (name: keyof PlanTerms): number => {
    const stored = Number(values[PLAN_TERM_KEYS[name]] ?? '');
    return isPlanTerm(name, stored) ? stored : DEFAULT_PLAN_TERMS[name];
  };
  return { trialDays: read('trialDays'), maxAlerts: read('maxAlerts') };
}

export async function getPlanTerms(): Promise<PlanTerms> {
  const rows = await prisma.systemConfig.findMany({
    where: { key: { in: Object.values(PLAN_TERM_KEYS) } },
  });
  return planTermsFromRows(
    Object.fromEntries(rows.map((row) => [row.key, row.value]))
  );
}
