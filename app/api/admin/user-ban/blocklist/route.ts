import type { NextRequest, NextResponse } from 'next/server';

import { banError, banJson } from '@/lib/admin/user-ban/api';
import { banSearchSchema, toBanSearchQuery } from '@/lib/admin/user-ban/query';
import { listBlockList } from '@/lib/admin/user-ban/read';
import { requireAdmin } from '@/lib/auth/session';

/**
 * GET /api/admin/user-ban/blocklist?q=&page= (admin only, order UB-5c): the block-list entries in
 * force, by case. `q` searches by case reference. No value of an entry is answered.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requireAdmin();

    const params = Object.fromEntries(new URL(request.url).searchParams);
    const parsed = banSearchSchema.safeParse(
      // An empty field of the search form is no filter.
      Object.fromEntries(Object.entries(params).filter(([, value]) => value))
    );
    if (!parsed.success) return banJson({ error: 'Invalid query' }, 400);

    return banJson(await listBlockList(toBanSearchQuery(parsed.data)));
  } catch (error) {
    return banError(error, 'blocklist');
  }
}
