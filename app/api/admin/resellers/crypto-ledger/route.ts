/**
 * GET /api/admin/resellers/crypto-ledger?direction&matchStatus&from&to&page&pageSize
 *
 * The Binance TH ledger (Milestone 6b) with totals that keep DavinTrade's money apart from
 * unrelated money. `from` / `to` are inclusive Bangkok (UTC+7) days. With `format=csv`, every
 * filtered row as a formula-safe CSV download, audited (`REPORTS_EXPORTED`). Admin only,
 * `no-store`.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { requireAdmin } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import {
  NO_STORE,
  adminJson,
  clientIp,
  handleAdminError,
  parsePaging,
} from '@/lib/reseller/admin-api';
import {
  RESELLER_ADMIN_ACTION,
  writeResellerAudit,
} from '@/lib/reseller/audit';
import { ledgerFilterSchema } from '@/lib/reseller/crypto-ledger';
import {
  buildCryptoLedgerCsv,
  listCryptoLedger,
} from '@/lib/reseller/crypto-ledger-ops';

const querySchema = ledgerFilterSchema
  .extend({
    format: z.literal('csv').optional(),
    page: z.string().optional(),
    pageSize: z.string().optional(),
  })
  .strict();

export async function GET(request: NextRequest) {
  try {
    const session = await requireAdmin();
    const url = new URL(request.url);
    const {
      format,
      page: _page,
      pageSize: _pageSize,
      ...filter
    } = querySchema.parse(Object.fromEntries(url.searchParams));

    if (format !== 'csv') {
      return adminJson(
        await listCryptoLedger({ ...filter, ...parsePaging(url) })
      );
    }

    const { csv, rowCount } = await buildCryptoLedgerCsv(filter);
    // recorded before the file leaves: a download that cannot be audited is refused
    await writeResellerAudit(prisma, {
      resellerId: null,
      actorId: session.user.id,
      action: RESELLER_ADMIN_ACTION.REPORTS_EXPORTED,
      entityType: 'ResellerReport',
      entityId: 'crypto-ledger',
      metadata: { ...filter, rowCount },
      ipAddress: clientIp(request),
    });
    return new NextResponse(csv, {
      headers: {
        ...NO_STORE,
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="binance-th-ledger.csv"',
      },
    });
  } catch (error) {
    return handleAdminError(error, 'GET /api/admin/resellers/crypto-ledger');
  }
}
