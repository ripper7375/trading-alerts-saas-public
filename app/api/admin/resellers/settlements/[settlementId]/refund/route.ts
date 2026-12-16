/**
 * POST /api/admin/resellers/settlements/[settlementId]/refund  (Clause 4.2, L9)
 *
 * Step-Up route: `requireAdmin()`, zod-validate the body FIRST (`reason`, `refundNotes`), then
 * FORWARD to money-service (CONFIRMED -> REFUNDED, still-ACTIVE codes -> REVOKED). No local
 * fallback.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  forwardPrivileged,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { refundSettlementSchema } from '@/lib/reseller/admin-schemas';

interface RouteContext {
  params: Promise<{ settlementId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { settlementId } = await params;
    const body = await parseJsonBody(request, refundSettlementSchema);
    return await forwardPrivileged(
      request,
      `/v1/reseller/settlements/${encodeURIComponent(settlementId)}/refund`,
      body
    );
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/settlements/[settlementId]/refund'
    );
  }
}
