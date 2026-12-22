/**
 * GET /api/admin/sample-codes/batches/[id]/export
 *
 * The batch as CSV (formula-injection escaped). Every download is written to the audit trail.
 */

import { NextRequest, NextResponse } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { NO_STORE, clientIp } from '@/lib/reseller/admin-api';
import { exportBatchCsv } from '@/lib/sample-code/admin-ops';
import { handleSampleCodeError } from '@/lib/sample-code/route-helpers';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const { filename, csv } = await exportBatchCsv(
      id,
      session.user.id,
      clientIp(request)
    );
    return new NextResponse(csv, {
      headers: {
        ...NO_STORE,
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    return handleSampleCodeError(
      error,
      'GET /api/admin/sample-codes/batches/[id]/export'
    );
  }
}
