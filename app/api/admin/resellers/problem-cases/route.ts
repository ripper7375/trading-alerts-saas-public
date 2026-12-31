/**
 * GET /api/admin/resellers/problem-cases
 *
 * The appeal queue and the other problem cases.
 *
 * @module app/api/admin/resellers/problem-cases/route
 */

import { requireAdmin } from '@/lib/auth/session';
import { adminJson, handleAdminError } from '@/lib/reseller/admin-api';
import { listCases } from '@/lib/reseller/case-admin-ops';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requireAdmin();
    return adminJson({ cases: await listCases() });
  } catch (error) {
    return handleAdminError(error, 'GET /api/admin/resellers/problem-cases');
  }
}
