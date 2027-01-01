/**
 * PATCH /api/reseller/samples/[id]  (free sample codes M5)
 *
 * `{ note? }`: the reseller marks one of their own codes as given to someone, with an optional short
 * label (no personal data about the recipient). Another reseller's code, or an admin's, answers 404.
 * The body is strict, so a client-supplied reseller id is refused.
 */

import { NextRequest } from 'next/server';

import { requireReseller } from '@/lib/reseller/guard';
import {
  clientIp,
  enforcePortalRateLimit,
  parseJsonBody,
  portalJson,
  type PortalRateLimit,
} from '@/lib/reseller/portal-api';
import { markResellerSampleHandedOut } from '@/lib/sample-code/reporting';
import { handleSampleCodeError } from '@/lib/sample-code/route-helpers';
import { handedOutSchema } from '@/lib/sample-code/schemas';
import { reportingMissing } from '@/lib/security/user-ban/object-signal';

/** A batch can hold 100 codes, so this is above marking a whole one in an hour. */
const HAND_OUT_BUDGET: PortalRateLimit = {
  prefix: 'reseller:sample-handout',
  limit: 120,
  windowSeconds: 3600,
};

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    const { session, reseller } = await requireReseller();
    await enforcePortalRateLimit(session.user.id, HAND_OUT_BUDGET);
    const { id } = await params;
    const { note } = await parseJsonBody(request, handedOutSchema);
    return portalJson(
      await reportingMissing(
        markResellerSampleHandedOut({
          codeId: id,
          note,
          resellerId: reseller.id,
          actorId: session.user.id,
          ipAddress: clientIp(request),
        }),
        {
          route: '/api/reseller/samples/[id]',
          user: session.user,
          request,
          objectId: id,
        },
        'Code not found'
      )
    );
  } catch (error) {
    return handleSampleCodeError(error, 'PATCH /api/reseller/samples/[id]');
  }
}
