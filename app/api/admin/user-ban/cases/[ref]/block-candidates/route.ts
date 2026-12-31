import type { NextRequest, NextResponse } from 'next/server';

import {
  caseRefOf,
  forwardBanAction,
  noSuchCase,
} from '@/lib/admin/user-ban/actions';
import { banError } from '@/lib/admin/user-ban/api';
import { requireAdmin } from '@/lib/auth/session';

/**
 * GET /api/admin/user-ban/cases/[ref]/block-candidates (admin only, read only). What Terminate can
 * keep to block new sign-ups, with how many other accounts use each (order UB-5b).
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ ref: string }> }
): Promise<NextResponse> {
  try {
    await requireAdmin();

    const caseRef = await caseRefOf(params);
    if (!caseRef) return noSuchCase();

    return await forwardBanAction('block-candidates', { caseRef });
  } catch (error) {
    return banError(error, 'block-candidates');
  }
}
