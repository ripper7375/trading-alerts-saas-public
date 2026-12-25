/**
 * POST /api/reseller/code-reports  (claim on redeem, Stage 1)
 *
 * A signed-in buyer reports a code that raised a warning: who sold it to them and where. The server
 * decides what is wrong with the code. Five an hour per account.
 *
 * @module app/api/reseller/code-reports/route
 */

import { NextRequest } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';

import { authOptions } from '@/lib/auth/auth-options';
import { MESSAGING_CHANNELS } from '@/lib/reseller/application-constants';
import { createCodeReport } from '@/lib/reseller/code-reports';
import { isResellerClaimEnabled } from '@/lib/reseller/config';
import {
  PORTAL_BUDGETS,
  enforcePortalRateLimit,
  handlePortalError,
  parseJsonBody,
  portalJson,
} from '@/lib/reseller/portal-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const details = {
  sellerContact: z.string().trim().min(1).max(100),
  channel: z.enum(MESSAGING_CHANNELS).optional(),
  note: z.string().trim().max(500).optional(),
};

const bodySchema = z.union([
  z.object({ rawCode: z.string().min(1).max(64), ...details }).strict(),
  z.object({ codeId: z.string().min(1).max(64), ...details }).strict(),
]);

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;
    if (!userId) {
      return portalJson({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
    }
    await enforcePortalRateLimit(userId, PORTAL_BUDGETS.codeReport);
    const input = await parseJsonBody(request, bodySchema);
    // A claimant may always report their own code; a typed code is part of claim on redeem.
    if ('rawCode' in input && !(await isResellerClaimEnabled())) {
      return portalJson({ error: 'Not found', code: 'NOT_FOUND' }, 404);
    }
    const result = await createCodeReport({ userId, ...input });
    return portalJson(result, 201);
  } catch (error) {
    return handlePortalError(error, 'POST /api/reseller/code-reports');
  }
}
