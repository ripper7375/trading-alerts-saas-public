import type { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import {
  caseRefOf,
  expectedVersionSchema,
  forwardBanAction,
  invalidBody,
  noSuchCase,
  readBody,
} from '@/lib/admin/user-ban/actions';
import { banError } from '@/lib/admin/user-ban/api';
import { requireAdmin } from '@/lib/auth/session';

const bodySchema = z.object({ expectedVersion: expectedVersionSchema });

/** POST /api/admin/user-ban/cases/[ref]/cancel-termination (admin only). Any admin may. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ ref: string }> }
): Promise<NextResponse> {
  try {
    await requireAdmin();

    const caseRef = await caseRefOf(params);
    if (!caseRef) return noSuchCase();
    const parsed = bodySchema.safeParse(await readBody(request));
    if (!parsed.success) return invalidBody();

    return await forwardBanAction('cancel-termination-request', {
      caseRef,
      ...parsed.data,
    });
  } catch (error) {
    return banError(error, 'cancel-termination');
  }
}
