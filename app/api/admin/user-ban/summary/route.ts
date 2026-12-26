import type { NextResponse } from 'next/server';

import { banError, banJson } from '@/lib/admin/user-ban/api';
import { getBanSummary } from '@/lib/admin/user-ban/read';
import { requireAdmin } from '@/lib/auth/session';

/** GET /api/admin/user-ban/summary - the counts behind the nav badge (admin only). */
export async function GET(): Promise<NextResponse> {
  try {
    await requireAdmin();
    return banJson(await getBanSummary());
  } catch (error) {
    return banError(error, 'summary');
  }
}
