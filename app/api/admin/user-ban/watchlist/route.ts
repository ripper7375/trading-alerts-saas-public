import type { NextRequest, NextResponse } from 'next/server';

import { banError, banJson } from '@/lib/admin/user-ban/api';
import { banSearchSchema } from '@/lib/admin/user-ban/query';
import { listWatchlist } from '@/lib/admin/user-ban/read';
import { requireAdmin } from '@/lib/auth/session';

/**
 * GET /api/admin/user-ban/watchlist?page= (admin only, order UB-6a): the accounts whose stored
 * signals reached "watch" or "would ban". Read only.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requireAdmin();

    const page = new URL(request.url).searchParams.get('page') ?? undefined;
    const parsed = banSearchSchema.safeParse(page ? { page } : {});
    if (!parsed.success) return banJson({ error: 'Invalid query' }, 400);

    return banJson(await listWatchlist(parsed.data.page));
  } catch (error) {
    return banError(error, 'watchlist');
  }
}
