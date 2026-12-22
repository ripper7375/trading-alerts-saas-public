/**
 * GET /api/admin/sample-codes/holders
 *
 * What the issue form needs: the resellers who may be issued codes now with their unused count
 * against the cap, the batch limits and whether the program is switched on.
 */

import { requireAdmin } from '@/lib/auth/session';
import { adminJson } from '@/lib/reseller/admin-api';
import { listHolders } from '@/lib/sample-code/admin-ops';
import { handleSampleCodeError } from '@/lib/sample-code/route-helpers';

export async function GET() {
  try {
    await requireAdmin();
    return adminJson(await listHolders());
  } catch (error) {
    return handleSampleCodeError(error, 'GET /api/admin/sample-codes/holders');
  }
}
