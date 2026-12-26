import type { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { banError, banJson } from '@/lib/admin/user-ban/api';
import { CASE_REF_PATTERN } from '@/lib/admin/user-ban/types';
import { requireAdmin } from '@/lib/auth/session';
import {
  callOperationServiceWithTokenStatus,
  getOperationServiceToken,
} from '@/lib/operation-service/client';

const paramsSchema = z.object({ ref: z.string().regex(CASE_REF_PATTERN) });

/**
 * POST /api/admin/user-ban/cases/[ref]/seen (admin only). The case page calls it once. The write
 * is operation-service's, with the admin's own session (order UB3-2).
 */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ ref: string }> }
): Promise<NextResponse> {
  try {
    await requireAdmin();

    const parsed = paramsSchema.safeParse(await params);
    if (!parsed.success) return banJson({ error: 'No such case' }, 404);
    const token = await getOperationServiceToken();
    if (!token) return banJson({ error: 'Unauthorized' }, 401);

    const { body } = await callOperationServiceWithTokenStatus(
      '/internal/user-ban/seen',
      token,
      { method: 'POST', body: JSON.stringify({ caseRef: parsed.data.ref }) }
    );
    return banJson(body);
  } catch (error) {
    return banError(error, 'seen');
  }
}
