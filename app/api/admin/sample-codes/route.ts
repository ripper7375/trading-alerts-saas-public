/**
 * GET /api/admin/sample-codes
 *
 * Search free sample codes by holder (`holderType`, `resellerId`, `mine=1`), `status` (including
 * the derived EXPIRED), `batchId` and the last four characters (`last4`); paged.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { adminJson, parsePaging } from '@/lib/reseller/admin-api';
import { searchCodes } from '@/lib/sample-code/admin-ops';
import { handleSampleCodeError } from '@/lib/sample-code/route-helpers';
import { queryOf, sampleCodeSearchSchema } from '@/lib/sample-code/schemas';

export async function GET(request: NextRequest) {
  try {
    const session = await requireAdmin();
    const url = new URL(request.url);
    const search = sampleCodeSearchSchema.parse(queryOf(url));
    return adminJson(
      await searchCodes(search, session.user.id, parsePaging(url))
    );
  } catch (error) {
    return handleSampleCodeError(error, 'GET /api/admin/sample-codes');
  }
}
