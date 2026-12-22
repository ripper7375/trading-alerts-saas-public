/**
 * GET  /api/admin/sample-codes/batches  issue history with derived status counts (and totals)
 * POST /api/admin/sample-codes/batches  issue a batch to the admin or to one reseller
 *                                       (lib/sample-code/issue.ts)
 *
 * The POST answer carries no codes; they are read from the search or the CSV export.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  parseJsonBody,
  parsePaging,
} from '@/lib/reseller/admin-api';
import { listBatches } from '@/lib/sample-code/admin-ops';
import { issueSampleBatch } from '@/lib/sample-code/issue';
import { handleSampleCodeError } from '@/lib/sample-code/route-helpers';
import {
  issueSampleBatchSchema,
  queryOf,
  sampleCodeSearchSchema,
} from '@/lib/sample-code/schemas';

const WHERE = '/api/admin/sample-codes/batches';

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    const url = new URL(request.url);
    const { holderType, resellerId } = sampleCodeSearchSchema.parse(
      queryOf(url)
    );
    return adminJson(
      await listBatches(parsePaging(url), { holderType, resellerId })
    );
  } catch (error) {
    return handleSampleCodeError(error, `GET ${WHERE}`);
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireAdmin();
    const input = await parseJsonBody(request, issueSampleBatchSchema);
    const batch = await issueSampleBatch(
      input,
      session.user.id,
      clientIp(request)
    );
    return adminJson(batch, 201);
  } catch (error) {
    return handleSampleCodeError(error, `POST ${WHERE}`);
  }
}
