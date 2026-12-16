/**
 * GET /api/admin/resellers/[id]/codes
 *
 * A paginated table of the reseller's codes, or (`?format=csv`) a CSV download. The CSV defaults
 * to the PENDING_PAYMENT stock, defuses spreadsheet formulas with the shared `cell()` sanitizer,
 * is `no-store`, and writes a `CODES_EXPORTED` audit row (count only, never a code).
 */

import { NextRequest, NextResponse } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  NO_STORE,
  adminJson,
  clientIp,
  handleAdminError,
  parsePaging,
} from '@/lib/reseller/admin-api';
import {
  exportCodesCsv,
  listCodes,
  parseCodeFilter,
} from '@/lib/reseller/inventory-ops';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const url = new URL(request.url);
    const filter = parseCodeFilter(url);

    if (url.searchParams.get('format') === 'csv') {
      const csv = await exportCodesCsv(
        id,
        filter,
        session.user.id,
        clientIp(request)
      );
      return new NextResponse(csv, {
        status: 200,
        headers: {
          ...NO_STORE,
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="reseller-codes-${id}.csv"`,
        },
      });
    }

    const { page, pageSize } = parsePaging(url);
    return adminJson(await listCodes(id, filter, page, pageSize));
  } catch (error) {
    return handleAdminError(error, 'GET /api/admin/resellers/[id]/codes');
  }
}
