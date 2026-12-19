/**
 * GET /api/reseller/dashboard  (Milestone 5)
 *
 * The signed-in reseller's own portal data: contract and countdown, inventory counts and the
 * ANONYMIZED code list, settlements, videos (compliance status, ad-code booleans and expiry only),
 * View Bonus claims. `requireReseller()` derives the reseller from the session; there is no id in
 * the URL to trust. `Cache-Control: no-store`.
 */

import { requireReseller } from '@/lib/reseller/guard';
import { buildResellerDashboard } from '@/lib/reseller/portal-ops';
import { handlePortalError, portalJson } from '@/lib/reseller/portal-api';

export async function GET() {
  try {
    const context = await requireReseller();
    return portalJson(await buildResellerDashboard(context));
  } catch (error) {
    return handlePortalError(error, 'GET /api/reseller/dashboard');
  }
}
