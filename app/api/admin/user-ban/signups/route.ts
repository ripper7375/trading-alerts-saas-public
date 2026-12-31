import type { NextRequest, NextResponse } from 'next/server';

import { banError, banJson } from '@/lib/admin/user-ban/api';
import { banSearchSchema, toBanSearchQuery } from '@/lib/admin/user-ban/query';
import { listSignupEvents } from '@/lib/admin/user-ban/read';
import { requireAdmin } from '@/lib/auth/session';

/**
 * GET /api/admin/user-ban/signups?q=&page= (admin only, order UB-5c): the sign-ups the guard
 * refused or sent to review. `q` searches by the reference the person quotes.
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

    return banJson(await listSignupEvents(toBanSearchQuery(parsed.data)));
  } catch (error) {
    return banError(error, 'signups');
  }
}
