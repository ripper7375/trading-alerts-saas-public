import type { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import {
  forwardBanAction,
  invalidBody,
  readBody,
  stepUpOf,
} from '@/lib/admin/user-ban/actions';
import { banError, banJson } from '@/lib/admin/user-ban/api';
import {
  BAN_REASON_MAX,
  BAN_TEXT_MIN,
  BLOCK_ENTRY_ID_PATTERN,
} from '@/lib/admin/user-ban/types';
import { requireAdmin } from '@/lib/auth/session';

const bodySchema = z.object({
  reason: z.string().trim().min(BAN_TEXT_MIN).max(BAN_REASON_MAX),
});

/**
 * POST /api/admin/user-ban/blocklist/[id]/remove (admin only, step-up, design §11.4): one entry
 * leaves the block list. operation-service writes it and the audit row.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    await requireAdmin();

    const { id } = await params;
    if (!BLOCK_ENTRY_ID_PATTERN.test(id)) {
      return banJson({ error: 'No such entry' }, 404);
    }
    const stepUp = stepUpOf(request);
    if (typeof stepUp !== 'string') return stepUp;
    const parsed = bodySchema.safeParse(await readBody(request));
    if (!parsed.success) return invalidBody();

    return await forwardBanAction(
      'remove-block-entry',
      { entryId: id, ...parsed.data },
      stepUp
    );
  } catch (error) {
    return banError(error, 'remove-block-entry');
  }
}
