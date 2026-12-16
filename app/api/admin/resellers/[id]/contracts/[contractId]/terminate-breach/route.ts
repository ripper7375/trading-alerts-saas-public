/**
 * POST /api/admin/resellers/[id]/contracts/[contractId]/terminate-breach  (Clause 9.4)
 *
 * Step-Up route: `requireAdmin()`, zod-validate the body FIRST (a bad body never spends the
 * admin's one-time token downstream), verify the contract belongs to this reseller (404 on
 * mismatch), then FORWARD to money-service. No local fallback.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import {
  AdminApiError,
  forwardPrivileged,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { terminateBreachSchema } from '@/lib/reseller/admin-schemas';

interface RouteContext {
  params: Promise<{ id: string; contractId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { id, contractId } = await params;

    const body = await parseJsonBody(request, terminateBreachSchema);

    const contract = await prisma.resellerContract.findUnique({
      where: { id: contractId },
      select: { resellerId: true },
    });
    if (!contract || contract.resellerId !== id) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Contract not found');
    }

    return await forwardPrivileged(
      request,
      `/v1/reseller/contracts/${encodeURIComponent(contractId)}/terminate-breach`,
      body
    );
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/[id]/contracts/[contractId]/terminate-breach'
    );
  }
}
