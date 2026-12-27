import type { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import {
  caseRefOf,
  forwardBanAction,
  invalidBody,
  noSuchCase,
  readBody,
} from '@/lib/admin/user-ban/actions';
import { banError } from '@/lib/admin/user-ban/api';
import { BAN_NOTE_MAX, BAN_TEXT_MIN } from '@/lib/admin/user-ban/types';
import { requireAdmin } from '@/lib/auth/session';

const bodySchema = z.object({
  text: z.string().trim().min(BAN_TEXT_MIN).max(BAN_NOTE_MAX),
});

/** POST /api/admin/user-ban/cases/[ref]/note (admin only): a note in the audit trail. */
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

    return await forwardBanAction('note', { caseRef, ...parsed.data });
  } catch (error) {
    return banError(error, 'note');
  }
}
