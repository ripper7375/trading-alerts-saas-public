/**
 * GET /api/admin/remittance/orders/[reference]/proof-url   a 60-second link, opened in a new tab
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  PROOF_VIEW_SECONDS,
  remittanceProofView,
} from '@/lib/remittance/proof-view';
import { remittanceError, remittanceJson } from '@/lib/remittance/proxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ reference: string }>;
}

export async function GET(_request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { reference } = await params;
    const view = await remittanceProofView({ reference });
    if (!view.found) {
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
      'GET /api/admin/remittance/orders/[reference]/proof-url'
    );
  }
}
