/**
 * GET /api/admin/resellers/applications  (Milestone 6c)
 *
 * The review queue, masked data only. Filters: `status`, `validationTier`.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  handleAdminError,
  parsePaging,
} from '@/lib/reseller/admin-api';
import { listApplications } from '@/lib/reseller/application-admin-ops';

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    const url = new URL(request.url);
    return adminJson(
      await listApplications({
        status: url.searchParams.get('status'),
        tier: url.searchParams.get('validationTier'),
        ...parsePaging(url),
      })
    );
  } catch (error) {
    return handleAdminError(error, 'GET /api/admin/resellers/applications');
  }
}
