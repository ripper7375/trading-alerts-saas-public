/**
 * POST /api/admin/resellers/videos/[videoId]/ad-code/reveal   body: { kind: 'SPARK' | 'META_PARTNERSHIP' }
 *
 * The ONLY way a Spark Ads / Partnership Ads authorization code leaves the database in plaintext:
 * an explicit, audited admin action. The audit row (`AD_CODE_REVEALED`) is written before the value
 * is returned, the answer is `Cache-Control: no-store`, and ResellerVideoSubmission is not granted
 * to the money-service role, so this runs here and nowhere else.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { revealAdCodeSchema } from '@/lib/reseller/admin-schemas';
import { revealAdCode } from '@/lib/reseller/video-ops';

interface RouteContext {
  params: Promise<{ videoId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { videoId } = await params;
    const { kind } = await parseJsonBody(request, revealAdCodeSchema);
    const revealed = await revealAdCode({
      videoId,
      kind,
      adminId: session.user.id,
      ipAddress: clientIp(request),
    });
    return adminJson(revealed);
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/videos/[videoId]/ad-code/reveal'
    );
  }
}
