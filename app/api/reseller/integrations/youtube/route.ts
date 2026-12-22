/**
 * DELETE /api/reseller/integrations/youtube  (View Bonus v2 M3)
 *
 * Disconnects the session reseller's channel: revoke at Google (best effort), wipe the stored token
 * and every API figure. It works even while `RESELLER_YOUTUBE_API_ENABLED` is off: a revocation is
 * always honoured.
 */

import { NextRequest } from 'next/server';

import { requireReseller } from '@/lib/reseller/guard';
import {
  PORTAL_BUDGETS,
  clientIp,
  enforcePortalRateLimit,
  handlePortalError,
  portalJson,
} from '@/lib/reseller/portal-api';
import { disconnectYouTube } from '@/lib/reseller/youtube-connection-ops';

export const runtime = 'nodejs';

export async function DELETE(request: NextRequest) {
  try {
    const { session, reseller } = await requireReseller();
    await enforcePortalRateLimit(session.user.id, PORTAL_BUDGETS.youtube);
    await disconnectYouTube(reseller.id, {
      actorId: session.user.id,
      actorRole: 'RESELLER',
      ipAddress: clientIp(request),
    });
    return portalJson({ connected: false });
  } catch (error) {
    return handlePortalError(
      error,
      'DELETE /api/reseller/integrations/youtube'
    );
  }
}
