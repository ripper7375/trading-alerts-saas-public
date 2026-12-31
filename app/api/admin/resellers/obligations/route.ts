/**
 * GET /api/admin/resellers/obligations
 *
 * What each reseller owes DavinTrade, and their open problem cases.
 *
 * @module app/api/admin/resellers/obligations/route
 */

import { requireAdmin } from '@/lib/auth/session';
import { adminJson, handleAdminError } from '@/lib/reseller/admin-api';
import { listResellerObligations } from '@/lib/reseller/obligation-ops';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requireAdmin();
    return adminJson({ resellers: await listResellerObligations() });
  } catch (error) {
    return handleAdminError(error, 'GET /api/admin/resellers/obligations');
  }
}
