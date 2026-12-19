/**
 * GET /api/admin/resellers/[id]/contracts/[contractId]/document
 *
 * A 60-second presigned URL of the signed agreement PDF (`Content-Disposition: attachment`),
 * prefix-asserted under `reseller-contracts/`, with a `CONTRACT_DOCUMENT_VIEWED` audit row.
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
  params: Promise<{ id: string; contractId: string }>;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { id, contractId } = await params;

    const contract = await prisma.resellerContract.findUnique({
      where: { id: contractId },
      select: {
        resellerId: true,
        contractNumber: true,
        signedDocumentKey: true,
      },
    });
    if (!contract || contract.resellerId !== id) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Contract not found');
    }
    if (!contract.signedDocumentKey) {
      throw new AdminApiError(
        404,
        'NO_DOCUMENT',
        'No signed document is stored'
      );
    }

    const url = await signResellerObject({
      key: contract.signedDocumentKey,
      prefix: RESELLER_PREFIXES.contracts,
      attachmentFilename: `${contract.contractNumber}.pdf`,
    });
    await writeResellerAudit(prisma, {
      resellerId: id,
      actorId: session.user.id,
      action: RESELLER_ADMIN_ACTION.CONTRACT_DOCUMENT_VIEWED,
      entityType: 'ResellerContract',
      entityId: contractId,
      ipAddress: clientIp(request),
    });
    return adminJson({ url, expiresInSeconds: 60 });
  } catch (error) {
    return handleAdminError(
      error,
      'GET /api/admin/resellers/[id]/contracts/[contractId]/document'
    );
  }
}
