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
import { BAN_NOTE_MAX } from '@/lib/admin/user-ban/types';
import { requireAdmin } from '@/lib/auth/session';

const bodySchema = z.object({
  expectedVersion: expectedVersionSchema,
  note: z.string().trim().max(BAN_NOTE_MAX).optional(),
});

/** POST /api/admin/user-ban/cases/[ref]/keep-suspended (admin only): answers a waiting appeal. */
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

    return await forwardBanAction('keep-suspended', {
      caseRef,
      ...parsed.data,
    });
  } catch (error) {
    return banError(error, 'keep-suspended');
  }
}
