/**
 * GET /api/admin/resellers/applications/[id]  (Milestone 6c)
 *
 * Masked detail: checklist, flags, gates and duplicate warnings (the other record's id and status,
 * nothing about its owner). Plaintext personal data needs `./reveal`.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { adminJson, handleAdminError } from '@/lib/reseller/admin-api';
import { getApplication } from '@/lib/reseller/application-admin-ops';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
    const { id } = await params;
    return adminJson({ application: await getApplication(id) });
  } catch (error) {
    return handleAdminError(
      error,
      'GET /api/admin/resellers/applications/[id]'
    );
  }
}
