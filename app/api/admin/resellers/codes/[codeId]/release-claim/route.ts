/**
 * POST /api/admin/resellers/codes/[codeId]/release-claim
 *
 * Releases a customer's registration on a reseller code (claim on redeem) with a written reason,
 * for a mistaken or disputed registration. The code itself keeps its status.
 */

import { NextRequest } from 'next/server';
import { z } from 'zod';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { releaseClaim } from '@/lib/reseller/inventory-ops';

const bodySchema = z
  .object({ reason: z.string().trim().min(3).max(500) })
  .strict();

interface RouteContext {
  params: Promise<{ codeId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { codeId } = await params;
    const { reason } = await parseJsonBody(request, bodySchema);
    await releaseClaim(codeId, reason, session.user.id, clientIp(request));
    return adminJson({ ok: true });
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/codes/[codeId]/release-claim'
    );
  }
}
