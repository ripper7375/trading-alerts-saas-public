/**
 * POST /api/admin/resellers/applications/[id]/reveal  (Milestone 6c)
 *
 * Decrypts the personal data on demand and records `APPLICATION_PII_REVEALED`.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
} from '@/lib/reseller/admin-api';
import { revealApplication } from '@/lib/reseller/application-admin-ops';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const personal = await revealApplication({
      id,
      adminId: session.user.id,
      ipAddress: clientIp(request),
    });
    return adminJson({ personal });
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/applications/[id]/reveal'
    );
  }
}
