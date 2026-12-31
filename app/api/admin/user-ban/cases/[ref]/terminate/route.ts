import { TERMINATE_BLOCK_KINDS } from '@trading-alerts/types/user-ban';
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
import { BAN_NOTE_MAX, BAN_TEXT_MIN } from '@/lib/admin/user-ban/types';
import { requireAdmin } from '@/lib/auth/session';

const bodySchema = z.object({
  expectedVersion: expectedVersionSchema,
  reason: z.string().trim().min(BAN_TEXT_MIN).max(BAN_NOTE_MAX),
  confirmation: z.string().max(64),
  // UB-5b: kinds only; operation-service derives every value from the database.
  block: z.array(z.enum(TERMINATE_BLOCK_KINDS)).max(5).optional(),
});

/**
 * POST /api/admin/user-ban/cases/[ref]/terminate (admin only, step-up). With two required
 * approvals the first admin's call records a request and a different admin's call terminates.
 */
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
      'terminate',
      { caseRef, ...parsed.data },
      stepUp
    );
  } catch (error) {
    return banError(error, 'terminate');
  }
}
