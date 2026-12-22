/**
 * GET /api/reseller/dashboard  (Milestone 5)
 *
 * The signed-in reseller's own portal data: contract and countdown, inventory counts and the
 * ANONYMIZED code list, settlements, videos (compliance status, ad-code booleans and expiry only),
 * View Bonus claims. `requireReseller()` derives the reseller from the session; there is no id in
 * the URL to trust. `Cache-Control: no-store`.
 *
 * View Bonus v2 M3: while the YouTube feature is on, `youtube` says whether a channel is connected
 * (its title only; no token or channel id). View Bonus v2 M4: while the monthly Wise payout is on
 * and the reseller is paid through Wise, `wisePayout` tells the portal to show the bank card.
 */

import { requireReseller } from '@/lib/reseller/guard';
import { buildResellerDashboard } from '@/lib/reseller/portal-ops';
import { handlePortalError, portalJson } from '@/lib/reseller/portal-api';
import { getWisePayoutStatus } from '@/lib/reseller/wise-payout';
import { getYouTubeStatus } from '@/lib/reseller/youtube-connection-ops';

export async function GET() {
  try {
    const context = await requireReseller();
    const [dashboard, youtube, wise] = await Promise.all([
      buildResellerDashboard(context),
      getYouTubeStatus(context.reseller.id),
      getWisePayoutStatus(context.reseller.id),
    ]);
    return portalJson({
      ...dashboard,
      ...(youtube.enabled ? { youtube } : {}),
      ...(wise.enabled ? { wisePayout: wise } : {}),
    });
  } catch (error) {
    return handlePortalError(error, 'GET /api/reseller/dashboard');
  }
}
