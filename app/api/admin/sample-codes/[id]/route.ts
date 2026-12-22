/**
 * PATCH /api/admin/sample-codes/[id]
 *
 * Marks a code the signed-in admin holds as given to someone, with an optional short note (no
 * personal data about the recipient). Anyone else's code answers 404.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { adminJson, clientIp, parseJsonBody } from '@/lib/reseller/admin-api';
import { markHandedOut } from '@/lib/sample-code/admin-ops';
import { handleSampleCodeError } from '@/lib/sample-code/route-helpers';
import { handedOutSchema } from '@/lib/sample-code/schemas';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const { note } = await parseJsonBody(request, handedOutSchema);
    return adminJson(
      await markHandedOut(id, note, session.user.id, clientIp(request))
    );
  } catch (error) {
    return handleSampleCodeError(error, 'PATCH /api/admin/sample-codes/[id]');
  }
}
