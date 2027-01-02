import type { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import {
  forwardBanAction,
  invalidBody,
  readBody,
} from '@/lib/admin/user-ban/actions';
import { banError } from '@/lib/admin/user-ban/api';
import {
  BAN_REASON_MAX,
  BAN_REVIEW_VERDICTS,
  BAN_TEXT_MIN,
} from '@/lib/admin/user-ban/types';
import { requireAdmin } from '@/lib/auth/session';

const userIdSchema = z.string().min(1).max(64);

const bodySchema = z
  .object({
    verdict: z.enum(BAN_REVIEW_VERDICTS),
    note: z.string().trim().min(BAN_TEXT_MIN).max(BAN_REASON_MAX),
    /** The time of the newest signal on the row that was read. */
    seenAt: z.string().datetime(),
  })
  .strict();

/**
 * POST /api/admin/user-ban/watchlist/[userId]/review (order UB-7d1; admin only): "real" or "false
 * positive" for an account on the Watchlist. operation-service writes the audit row.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
): Promise<NextResponse> {
  try {
    await requireAdmin();

    const userId = userIdSchema.safeParse((await params).userId);
    const parsed = bodySchema.safeParse(await readBody(request));
    if (!userId.success || !parsed.success) return invalidBody();

    return await forwardBanAction('review-signals', {
      userId: userId.data,
      ...parsed.data,
    });
  } catch (error) {
    return banError(error, 'watchlist review');
  }
}
