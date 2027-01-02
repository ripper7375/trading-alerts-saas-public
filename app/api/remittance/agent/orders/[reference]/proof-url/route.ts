/**
 * GET /api/remittance/agent/orders/{reference}/proof-url
 *
 * A 60-second link to the proof of an order assigned to the signed-in agent, opened in a new tab.
 * Another agent's order and an unknown one are the same 404 (and are reported, see OBJECT_ROUTES).
 *
 * @module app/api/remittance/agent/orders/[reference]/proof-url/route
 */

import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';

import { authOptions } from '@/lib/auth/auth-options';
import { findActiveRemittanceAgent } from '@/lib/remittance/agent-access';
import {
  PROOF_VIEW_SECONDS,
  remittanceProofView,
} from '@/lib/remittance/proof-view';
import { remittanceError, remittanceJson } from '@/lib/remittance/proxy';
import { REMITTANCE_REFERENCE } from '@/lib/remittance/reference';
import { reportObjectRefusal } from '@/lib/security/user-ban/object-signal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteParams {
  params: Promise<{ reference: string }>;
}

export async function GET(
  request: NextRequest,
  { params }: RouteParams
): Promise<NextResponse> {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return remittanceJson(
        { error: 'Unauthorized', code: 'UNAUTHORIZED' },
        401
      );
    }
    const agent = await findActiveRemittanceAgent(session.user.id);
    if (!agent) {
      return remittanceJson(
        {
          error: 'This account is not an active remittance agent',
          code: 'REMITTANCE_AGENT_REQUIRED',
        },
        403
      );
    }

    const { reference } = await params;
    const view = REMITTANCE_REFERENCE.test(reference)
      ? await remittanceProofView({
          reference,
          assignedAgentId: agent.agentId,
        })
      : ({ found: false } as const);
    if (!view.found) {
      reportObjectRefusal(
        {
          route: '/api/remittance/agent/orders/[reference]/proof-url',
          user: { id: session.user.id, role: session.user.role },
          request,
          objectId: reference,
        },
        404
      );
      return remittanceJson(
        { error: 'Order not found', code: 'NOT_FOUND' },
        404
      );
    }
    if (!view.url) {
      return remittanceJson(
        {
          error: 'There is no file for this order',
          code: 'REMITTANCE_PROOF_GONE',
        },
        410
      );
    }
    return remittanceJson({
      url: view.url,
      expiresInSeconds: PROOF_VIEW_SECONDS,
    });
  } catch (error) {
    return remittanceError(
      error,
      'GET /api/remittance/agent/orders/[reference]/proof-url'
    );
  }
}
