/**
 * GET /api/admin/sample-codes/summary
 *
 * The free sample funnel by batch, holder and campaign (lib/sample-code/reporting.ts). Numbers and
 * labels only: no code and nothing about a redeemer.
 */

import { requireAdmin } from '@/lib/auth/session';
import { adminJson } from '@/lib/reseller/admin-api';
import { getSampleFunnelSummary } from '@/lib/sample-code/reporting';
import { handleSampleCodeError } from '@/lib/sample-code/route-helpers';

export async function GET() {
  try {
    await requireAdmin();
    return adminJson(await getSampleFunnelSummary());
  } catch (error) {
    return handleSampleCodeError(error, 'GET /api/admin/sample-codes/summary');
  }
}
