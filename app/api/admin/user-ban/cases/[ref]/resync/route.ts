import type { NextRequest, NextResponse } from 'next/server';

import {
  caseRefOf,
  forwardBanAction,
  noSuchCase,
} from '@/lib/admin/user-ban/actions';
import { banError } from '@/lib/admin/user-ban/api';
import { requireAdmin } from '@/lib/auth/session';

/**
 * POST /api/admin/user-ban/cases/[ref]/resync (admin only): make the live gate say what the
 * database says (order UB3-4).
 */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ ref: string }> }
): Promise<NextResponse> {
  try {
    await requireAdmin();

    const caseRef = await caseRefOf(params);
    if (!caseRef) return noSuchCase();

    return await forwardBanAction('resync', { caseRef });
  } catch (error) {
    return banError(error, 'resync');
  }
}
