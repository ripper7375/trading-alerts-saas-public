/**
 * GET /api/admin/resellers/code-reports: buyers' reports of suspect codes, open ones first.
 *
 * @module app/api/admin/resellers/code-reports/route
 */

import { requireAdmin } from '@/lib/auth/session';
import { adminJson, handleAdminError } from '@/lib/reseller/admin-api';
import { listCodeReports } from '@/lib/reseller/code-reports';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requireAdmin();
    return adminJson({ reports: await listCodeReports() });
  } catch (error) {
    return handleAdminError(error, 'GET /api/admin/resellers/code-reports');
  }
}
