/**
 * GET /api/admin/fraud-alerts/[id]/samples
 *
 * The accounts of a free sample cluster finding: each one's sample, and whether it may be ended
 * or restored.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { adminJson } from '@/lib/reseller/admin-api';
import { readSampleCluster } from '@/lib/sample-code/cluster-actions';
import { handleSampleCodeError } from '@/lib/sample-code/route-helpers';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { id } = await params;
    return adminJson(await readSampleCluster(id));
  } catch (error) {
    return handleSampleCodeError(
      error,
      'GET /api/admin/fraud-alerts/[id]/samples'
    );
  }
}
