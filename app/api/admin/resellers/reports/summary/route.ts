/**
 * GET /api/admin/resellers/reports/summary
 *
 * Wholesale cash received vs View Bonus payouts = Net Program Contribution (all time and month to
 * date), the code conversion funnel, and the watchlists: unpaid codes past the remittance SLA,
 * approved bonuses due within 2 business days or overdue, contracts ending within 7 days and ad
 * codes expiring within 7 days. Read-only, `no-store`.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { adminJson, handleAdminError } from '@/lib/reseller/admin-api';
import { buildResellerReport } from '@/lib/reseller/report-ops';

export async function GET(_request: NextRequest) {
  try {
    await requireAdmin();
    return adminJson(await buildResellerReport());
  } catch (error) {
    return handleAdminError(error, 'GET /api/admin/resellers/reports/summary');
  }
}
