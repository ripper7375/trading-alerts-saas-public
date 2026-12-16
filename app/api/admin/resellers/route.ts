/**
 * GET  /api/admin/resellers  list / search resellers with KPI aggregates
 * POST /api/admin/resellers  onboard a reseller (Milestone 3, design 7.1)
 *
 * `requireAdmin()` first; `Cache-Control: no-store`; payout and tax details are encrypted on
 * write and only ever shown masked (lib/reseller/serializers.ts).
 */

import type { Prisma } from '.prisma/non-market-client';
import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import {
  adminJson,
  clientIp,
  handleAdminError,
  parseJsonBody,
  parsePaging,
} from '@/lib/reseller/admin-api';
import { onboardResellerSchema } from '@/lib/reseller/admin-schemas';
import { onboardReseller } from '@/lib/reseller/profile-ops';
import {
  RESELLER_PROFILE_SELECT,
  serializeResellerProfile,
} from '@/lib/reseller/serializers';

const PROFILE_STATUSES = [
  'PENDING_ONBOARDING',
  'ACTIVE',
  'SUSPENDED',
  'TERMINATED',
];
const DAY_MS = 86_400_000;

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();

    const url = new URL(request.url);
    const { page, pageSize } = parsePaging(url);
    const status = url.searchParams.get('status');
    const q = url.searchParams.get('q')?.trim().slice(0, 100) ?? '';

    const where: Prisma.ResellerProfileWhereInput = {
      ...(status && PROFILE_STATUSES.includes(status) ? { status } : {}),
      ...(q
        ? {
            OR: [
              { partnerHandle: { contains: q.toUpperCase() } },
              { fullLegalName: { contains: q, mode: 'insensitive' } },
              { contactEmail: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const now = new Date();
    const monthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
    );

    const [
      total,
      rows,
      activeResellers,
      codeTotals,
      cash,
      expiring,
      pendingSettlements,
    ] = await Promise.all([
      prisma.resellerProfile.count({ where }),
      prisma.resellerProfile.findMany({
        where,
        select: RESELLER_PROFILE_SELECT,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.resellerProfile.count({ where: { status: 'ACTIVE' } }),
      prisma.resellerCode.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.resellerSettlement.aggregate({
        where: { status: 'CONFIRMED', paidAt: { gte: monthStart } },
        _sum: { totalAmountUsd: true },
      }),
      prisma.resellerContract.count({
        where: {
          status: 'ACTIVE',
          endDate: { gt: now, lte: new Date(now.getTime() + 7 * DAY_MS) },
        },
      }),
      prisma.resellerSettlement.count({
        where: { status: 'PENDING_VERIFICATION' },
      }),
    ]);

    const ids = rows.map((r) => r.id);
    const [perReseller, contracts] =
      ids.length === 0
        ? [[], []]
        : await Promise.all([
            prisma.resellerCode.groupBy({
              by: ['resellerId', 'status'],
              where: { resellerId: { in: ids } },
              _count: { _all: true },
            }),
            prisma.resellerContract.findMany({
              where: {
                resellerId: { in: ids },
                status: { in: ['ACTIVE', 'SCHEDULED'] },
              },
              select: {
                id: true,
                resellerId: true,
                contractNumber: true,
                status: true,
                endDate: true,
              },
            }),
          ]);

    const counts = new Map<string, Record<string, number>>();
    for (const g of perReseller) {
      const entry = counts.get(g.resellerId) ?? {};
      entry[g.status] = g._count._all;
      counts.set(g.resellerId, entry);
    }
    const totalsByStatus = Object.fromEntries(
      codeTotals.map((g) => [g.status, g._count._all])
    );

    return adminJson({
      resellers: rows.map((row) => ({
        ...serializeResellerProfile(row),
        codeCounts: counts.get(row.id) ?? {},
        contracts: contracts
          .filter((c) => c.resellerId === row.id)
          .map((c) => ({
            id: c.id,
            contractNumber: c.contractNumber,
            status: c.status,
            endDate: c.endDate.toISOString(),
          })),
      })),
      pagination: {
        page,
        pageSize,
        total,
        pages: Math.max(1, Math.ceil(total / pageSize)),
      },
      kpis: {
        activeResellers,
        lockedCodes: totalsByStatus['PENDING_PAYMENT'] ?? 0,
        activeCodes: totalsByStatus['ACTIVE'] ?? 0,
        redeemedCodes: totalsByStatus['REDEEMED'] ?? 0,
        wholesaleCashMtdUsd: cash._sum.totalAmountUsd?.toString() ?? '0.00',
        contractsExpiring7d: expiring,
        pendingSettlements,
      },
    });
  } catch (error) {
    return handleAdminError(error, 'GET /api/admin/resellers');
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireAdmin();
    const input = await parseJsonBody(request, onboardResellerSchema);
    const profile = await onboardReseller(
      input,
      session.user.id,
      clientIp(request)
    );
    return adminJson({ reseller: profile }, 201);
  } catch (error) {
    return handleAdminError(error, 'POST /api/admin/resellers');
  }
}
