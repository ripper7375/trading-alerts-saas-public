import type { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import {
  forwardBanAction,
  invalidBody,
  readBody,
} from '@/lib/admin/user-ban/actions';
import { banError, banJson } from '@/lib/admin/user-ban/api';
import { searchBanCandidates } from '@/lib/admin/user-ban/read';
import {
  BAN_REASON_MAX,
  BAN_SEARCH_MIN,
  BAN_TEXT_MIN,
} from '@/lib/admin/user-ban/types';
import { requireAdmin } from '@/lib/auth/session';

const searchSchema = z.object({
  q: z.string().trim().min(BAN_SEARCH_MIN).max(100),
});

const bodySchema = z.object({
  userId: z.string().min(1).max(64),
  reason: z.string().trim().min(BAN_TEXT_MIN).max(BAN_REASON_MAX),
});

/** GET /api/admin/user-ban/manual-ban?q= (admin only): the accounts the dialog can choose from. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requireAdmin();

    const parsed = searchSchema.safeParse({
      q: new URL(request.url).searchParams.get('q') ?? '',
    });
    if (!parsed.success) return banJson({ error: 'Invalid query' }, 400);

    return banJson({ users: await searchBanCandidates(parsed.data.q) });
  } catch (error) {
    return banError(error, 'manual-ban search');
  }
}

/** POST /api/admin/user-ban/manual-ban (admin only). */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    await requireAdmin();

    const parsed = bodySchema.safeParse(await readBody(request));
    if (!parsed.success) return invalidBody();

    return await forwardBanAction('ban', parsed.data);
  } catch (error) {
    return banError(error, 'manual-ban');
  }
}
