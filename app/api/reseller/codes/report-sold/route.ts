/**
 * POST /api/reseller/codes/report-sold  (pre-merge polish)
 *
 * `{ codeIds, soldAt? }`: the reseller reports that unpaid codes were sold and the end user's money
 * collected. It stamps `ResellerCode.soldReportedAt`, the anchor of the 48 h remittance SLA that the
 * admin watchlist and the `reseller-sla-alerts` cron read. Ownership is enforced against the
 * reseller of the session (a code of another reseller answers 404), and `.strict()` refuses any
 * client-supplied reseller id.
 */

import { NextRequest } from 'next/server';

import { AdminApiError } from '@/lib/reseller/admin-api';
import { portalReportSoldSchema } from '@/lib/reseller/portal-schemas';
import { requireReseller } from '@/lib/reseller/guard';
import { reportCodesSold } from '@/lib/reseller/inventory-ops';
import {
  PORTAL_BUDGETS,
  clientIp,
  enforcePortalRateLimit,
  handlePortalError,
  portalJson,
} from '@/lib/reseller/portal-api';

export async function POST(request: NextRequest) {
  try {
    const { session, reseller } = await requireReseller();
    await enforcePortalRateLimit(session.user.id, PORTAL_BUDGETS.reportSold);

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      throw new AdminApiError(400, 'INVALID_INPUT', 'Invalid request body');
    }
    const input = portalReportSoldSchema.parse(raw);

    const result = await reportCodesSold({
      resellerId: reseller.id,
      codeIds: input.codeIds,
      ...(input.soldAt ? { soldAt: input.soldAt } : {}),
      actorId: session.user.id,
      actorRole: 'RESELLER',
      ipAddress: clientIp(request),
    });
    return portalJson(result);
  } catch (error) {
    return handlePortalError(error, 'POST /api/reseller/codes/report-sold');
  }
}
