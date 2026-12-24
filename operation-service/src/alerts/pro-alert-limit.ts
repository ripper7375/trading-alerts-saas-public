import { PrismaService } from '../prisma/prisma.service';

// Mirrors the monolith's lib/billing/plan-terms.ts (L24/V7: its own copy, no
// cross-package import): the admin setting, or 100 while no row exists.
const PRO_ALERT_LIMIT_KEY = 'pro_max_alerts';
const DEFAULT_PRO_ALERT_LIMIT = 100;
const MAX_PRO_ALERT_LIMIT = 1000;

export async function getProAlertLimit(prisma: PrismaService): Promise<number> {
  const row = await prisma.systemConfig.findUnique({
    where: { key: PRO_ALERT_LIMIT_KEY },
  });
  const stored = Number(row?.value ?? '');
  return Number.isInteger(stored) &&
    stored >= 1 &&
    stored <= MAX_PRO_ALERT_LIMIT
    ? stored
    : DEFAULT_PRO_ALERT_LIMIT;
}
