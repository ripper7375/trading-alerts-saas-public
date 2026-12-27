import type { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import {
  caseRefOf,
  expectedVersionSchema,
  forwardBanAction,
  invalidBody,
  noSuchCase,
  readBody,
  stepUpOf,
} from '@/lib/admin/user-ban/actions';
import { banError } from '@/lib/admin/user-ban/api';
import { requireAdmin } from '@/lib/auth/session';

const bodySchema = z.object({ expectedVersion: expectedVersionSchema });

/** POST /api/admin/user-ban/cases/[ref]/undo-terminate (admin only, step-up). */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ ref: string }> }
): Promise<NextResponse> {
  try {
    await requireAdmin();

    const caseRef = await caseRefOf(params);
    if (!caseRef) return noSuchCase();
    const stepUp = stepUpOf(request);
    if (typeof stepUp !== 'string') return stepUp;
    const parsed = bodySchema.safeParse(await readBody(request));
    if (!parsed.success) return invalidBody();

    return await forwardBanAction(
      'undo-terminate',
      { caseRef, ...parsed.data },
      stepUp
    );
  } catch (error) {
    return banError(error, 'undo-terminate');
  }
}
