/**
 * POST /api/admin/resellers/[id]/codes/report-sold  (pre-merge polish)
 *
 * `{ codeIds, soldAt? }`: an admin marks unpaid codes of this reseller as sold on the reseller's
 * behalf (e.g. told in chat). Same operation as the portal route (`reportCodesSold`), audited with
 * `actorRole: 'ADMIN'`.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { reportSoldSchema } from '@/lib/reseller/admin-schemas';
import { reportCodesSold } from '@/lib/reseller/inventory-ops';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const input = await parseJsonBody(request, reportSoldSchema);

    const result = await reportCodesSold({
      resellerId: id,
      codeIds: input.codeIds,
      ...(input.soldAt ? { soldAt: input.soldAt } : {}),
      actorId: session.user.id,
      actorRole: 'ADMIN',
      ipAddress: clientIp(request),
    });
    return adminJson(result);
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/[id]/codes/report-sold'
    );
  }
}
