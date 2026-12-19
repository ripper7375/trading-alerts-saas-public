/**
 * GET /api/admin/resellers/bonus-claims/[claimId]/screenshot
 *
 * A 60-second presigned URL of the Day-30 analytics screenshot, prefix-asserted under
 * `reseller-analytics/`, with an `ANALYTICS_VIEWED` audit row. A screenshot already deleted by the
 * 90-day retention job answers 410.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
} from '@/lib/reseller/admin-api';
import { signBonusScreenshot } from '@/lib/reseller/bonus-ops';

interface RouteContext {
  params: Promise<{ claimId: string }>;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { claimId } = await params;
    const signed = await signBonusScreenshot(
      claimId,
      session.user.id,
      clientIp(request)
    );
    return adminJson(signed);
  } catch (error) {
    return handleAdminError(
      error,
      'GET /api/admin/resellers/bonus-claims/[claimId]/screenshot'
    );
  }
}
