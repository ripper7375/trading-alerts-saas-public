import type { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { banError, banJson } from '@/lib/admin/user-ban/api';
import { getBanCaseDetail } from '@/lib/admin/user-ban/read';
import { CASE_REF_PATTERN } from '@/lib/admin/user-ban/types';
import { requireAdmin } from '@/lib/auth/session';

const paramsSchema = z.object({ ref: z.string().regex(CASE_REF_PATTERN) });

/** GET /api/admin/user-ban/cases/[ref] (admin only). Reading it does not mark the case seen. */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ ref: string }> }
): Promise<NextResponse> {
  try {
    await requireAdmin();

    const parsed = paramsSchema.safeParse(await params);
    const detail = parsed.success
      ? await getBanCaseDetail(parsed.data.ref)
      : null;
    if (!detail) return banJson({ error: 'No such case' }, 404);

    return banJson(detail);
  } catch (error) {
    return banError(error, 'case');
  }
}
