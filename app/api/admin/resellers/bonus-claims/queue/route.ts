/**
 * GET /api/admin/resellers/bonus-claims/queue?lane=GREEN|AMBER|RED|PENDING|MANUAL
 *
 * The triage queue of undecided View Bonus claims (View Bonus v2 M2), oldest first, with each
 * claim's AI review and a count per lane. Also re-runs nothing and decides nothing.
 */

import { NextRequest } from 'next/server';
import { z } from 'zod';

import { requireAdmin } from '@/lib/auth/session';
import { adminJson, handleAdminError } from '@/lib/reseller/admin-api';
import { QUEUE_LANES, listBonusQueue } from '@/lib/reseller/bonus-queue-ops';

const laneSchema = z.enum(QUEUE_LANES).nullable();

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    const lane = laneSchema.parse(request.nextUrl.searchParams.get('lane'));
    return adminJson(await listBonusQueue(lane));
  } catch (error) {
    return handleAdminError(
      error,
      'GET /api/admin/resellers/bonus-claims/queue'
    );
  }
}
