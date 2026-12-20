/**
 * GET /api/admin/resellers/applications/[id]/document?kind=id|bank|poa  (Milestone 6c)
 *
 * A 60-second download URL for one KYC file, recorded as `KYC_DOC_VIEWED`.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminError,
  adminJson,
  clientIp,
  handleAdminError,
} from '@/lib/reseller/admin-api';
import { viewApplicationDocument } from '@/lib/reseller/application-admin-ops';
import { DOCUMENT_KINDS } from '@/lib/reseller/application-schemas';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const kind = new URL(request.url).searchParams.get('kind');
    const document = DOCUMENT_KINDS.find((k) => k === kind);
    if (!document) {
      return adminError(400, 'INVALID_INPUT', 'kind must be id, bank or poa');
    }
    return adminJson(
      await viewApplicationDocument({
        id,
        document,
        adminId: session.user.id,
        ipAddress: clientIp(request),
      })
    );
  } catch (error) {
    return handleAdminError(
      error,
      'GET /api/admin/resellers/applications/[id]/document'
    );
  }
}
