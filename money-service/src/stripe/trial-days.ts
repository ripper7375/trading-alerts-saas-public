import { PrismaService } from '../prisma/prisma.service';

/**
 * Length of the single-use free trial (TA-X1 / D12) while SystemConfig has no
 * `pro_trial_days` row. Mirrors the monolith's `TRIAL_CONFIG.DURATION_DAYS`;
 * money-service cannot import the monolith.
 */
export const TRIAL_PERIOD_DAYS = 7;

/** Mirrors the monolith's lib/billing/plan-terms.ts bounds. */
export async function getTrialDays(prisma: PrismaService): Promise<number> {
  const row = await prisma.systemConfig.findUnique({
    where: { key: 'pro_trial_days' },
  });
  const stored = Number(row?.value ?? '');
  return Number.isInteger(stored) && stored >= 1 && stored <= 90
    ? stored
    : TRIAL_PERIOD_DAYS;
}
