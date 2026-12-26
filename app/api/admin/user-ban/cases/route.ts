import type { NextRequest, NextResponse } from 'next/server';

import { banError, banJson } from '@/lib/admin/user-ban/api';
import { banListQuerySchema, toBanListQuery } from '@/lib/admin/user-ban/query';
import { listBanCases } from '@/lib/admin/user-ban/read';
import { requireAdmin } from '@/lib/auth/session';

/**
 * GET /api/admin/user-ban/cases?tab=review|active|terminated&q=&type=&page= (admin only).
 * The list masks the e-mail; the case page shows it.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requireAdmin();

    const params = Object.fromEntries(new URL(request.url).searchParams);
    const parsed = banListQuerySchema.safeParse(
      // An empty field of the search form is no filter.
      Object.fromEntries(Object.entries(params).filter(([, value]) => value))
    );
    if (!parsed.success) return banJson({ error: 'Invalid query' }, 400);

    return banJson(await listBanCases(toBanListQuery(parsed.data)));
  } catch (error) {
    return banError(error, 'cases');
  }
}
