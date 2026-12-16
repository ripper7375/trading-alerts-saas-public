/**
 * GET /api/admin/resellers/settlements/[settlementId]/slip
 *
 * A 60-second presigned URL of the payment slip image, prefix-asserted under `reseller-slips/`,
 * with a `SLIP_VIEWED` audit row. A slip already purged by the 90-day retention cron is a 410.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import {
  AdminApiError,
  adminJson,
  clientIp,
  handleAdminError,
} from '@/lib/reseller/admin-api';
import {
  RESELLER_ADMIN_ACTION,
  writeResellerAudit,
} from '@/lib/reseller/audit';
import { RESELLER_PREFIXES, signResellerObject } from '@/lib/reseller/storage';

interface RouteContext {
  params: Promise<{ settlementId: string }>;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { settlementId } = await params;

    const settlement = await prisma.resellerSettlement.findUnique({
      where: { id: settlementId },
      select: {
        id: true,
        resellerId: true,
        proofSlipKey: true,
        retentionPurgedAt: true,
      },
    });
    if (!settlement) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Settlement not found');
    }
    if (!settlement.proofSlipKey) {
      throw new AdminApiError(
        settlement.retentionPurgedAt ? 410 : 404,
        settlement.retentionPurgedAt ? 'SLIP_PURGED' : 'NO_SLIP',
        settlement.retentionPurgedAt
          ? 'The slip image was deleted after the 90-day retention period'
          : 'This settlement has no slip image'
      );
    }

    const url = await signResellerObject({
      key: settlement.proofSlipKey,
      prefix: RESELLER_PREFIXES.slips,
    });
    await writeResellerAudit(prisma, {
      resellerId: settlement.resellerId,
      actorId: session.user.id,
      action: RESELLER_ADMIN_ACTION.SLIP_VIEWED,
      entityType: 'ResellerSettlement',
      entityId: settlement.id,
      ipAddress: clientIp(request),
    });
    return adminJson({ url, expiresInSeconds: 60 });
  } catch (error) {
    return handleAdminError(
      error,
      'GET /api/admin/resellers/settlements/[settlementId]/slip'
    );
  }
}
