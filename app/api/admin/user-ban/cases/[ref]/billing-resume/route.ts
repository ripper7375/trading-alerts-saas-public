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
import { BAN_REASON_MAX, BAN_TEXT_MIN } from '@/lib/admin/user-ban/types';
import { requireAdmin } from '@/lib/auth/session';

const bodySchema = z.object({
  expectedVersion: expectedVersionSchema,
  reason: z.string().trim().min(BAN_TEXT_MIN).max(BAN_REASON_MAX),
});

/** POST /api/admin/user-ban/cases/[ref]/billing-resume (admin only, order UB-3e). */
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

    return await forwardBanAction('billing-resume', {
      caseRef,
      ...parsed.data,
    });
  } catch (error) {
    return banError(error, 'billing-resume');
  }
}
