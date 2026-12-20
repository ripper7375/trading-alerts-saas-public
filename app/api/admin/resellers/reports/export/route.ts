/**
 * GET /api/admin/resellers/reports/export?format=csv&from=YYYY-MM-DD&to=YYYY-MM-DD[&type=bonuses]
 *
 * The full sales / settlement / tax export (Milestone 6a): settled wholesale sales, or with
 * `type=bonuses` the paid View Bonuses. `from` / `to` are inclusive Bangkok days. Admin only,
 * `no-store`, formula-safe CSV, and every download is audited (`REPORTS_EXPORTED`).
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { requireAdmin } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { NO_STORE, clientIp, handleAdminError } from '@/lib/reseller/admin-api';
import {
  RESELLER_ADMIN_ACTION,
  writeResellerAudit,
} from '@/lib/reseller/audit';
import { buildBonusCsv, buildSalesCsv } from '@/lib/reseller/export-ops';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'A date as YYYY-MM-DD');

const querySchema = z
  .object({
    format: z.literal('csv').default('csv'),
    type: z.enum(['sales', 'bonuses']).default('sales'),
    from: day,
    to: day,
  })
  .strict();

export async function GET(request: NextRequest) {
  try {
    const session = await requireAdmin();
    const { type, from, to } = querySchema.parse(
      Object.fromEntries(new URL(request.url).searchParams)
    );

    const build = type === 'bonuses' ? buildBonusCsv : buildSalesCsv;
    const { csv, rowCount } = await build({ from, to });

    // recorded before the file leaves: a download that cannot be audited is refused
    await writeResellerAudit(prisma, {
      resellerId: null,
      actorId: session.user.id,
      action: RESELLER_ADMIN_ACTION.REPORTS_EXPORTED,
      entityType: 'ResellerReport',
      entityId: type,
      metadata: { from, to, rowCount },
      ipAddress: clientIp(request),
    });

    return new NextResponse(csv, {
      headers: {
        ...NO_STORE,
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="reseller-${type}-${from}-to-${to}.csv"`,
      },
    });
  } catch (error) {
    return handleAdminError(error, 'GET /api/admin/resellers/reports/export');
  }
}
