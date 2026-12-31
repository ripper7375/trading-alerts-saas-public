import type { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import {
  forwardBanAction,
  invalidBody,
  readBody,
} from '@/lib/admin/user-ban/actions';
import { banError, banJson } from '@/lib/admin/user-ban/api';
import {
  BAN_REASON_MAX,
  BAN_TEXT_MIN,
  SIGNUP_REF_PATTERN,
} from '@/lib/admin/user-ban/types';
import { requireAdmin } from '@/lib/auth/session';

const bodySchema = z.object({
  reason: z.string().trim().min(BAN_TEXT_MIN).max(BAN_REASON_MAX),
});

/**
 * POST /api/admin/user-ban/signups/[ref]/allow (admin only, order UB-5c): the refused person may
 * sign up for a week. operation-service writes the allowance and the audit row.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ ref: string }> }
): Promise<NextResponse> {
  try {
    await requireAdmin();

    const { ref } = await params;
    if (!SIGNUP_REF_PATTERN.test(ref)) {
      return banJson({ error: 'No such sign-up' }, 404);
    }
    const parsed = bodySchema.safeParse(await readBody(request));
    if (!parsed.success) return invalidBody();

    return await forwardBanAction('allow-signup', {
      signupRef: ref,
      ...parsed.data,
    });
  } catch (error) {
    return banError(error, 'allow-signup');
  }
}
