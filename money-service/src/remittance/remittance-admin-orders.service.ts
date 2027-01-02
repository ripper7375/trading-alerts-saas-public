/**
 * The administrator's order lists (Milestone 4c). `attention` is what waits for a person: disputed
 * orders (late proofs among them), orders past the confirmation or clearing time and high-risk
 * proofs an agent may not confirm. Read only; decisions are in remittance-review.service.
 *
 * @module remittance/remittance-admin-orders.service
 */

import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import { proofFacts } from './remittance-agent-desk.service';
import { notFound } from './remittance-common';

const PAGE = 200;

export const ADMIN_ORDER_VIEWS = ['attention', 'open', 'all'] as const;
export type AdminOrderView = (typeof ADMIN_ORDER_VIEWS)[number];

const OPEN_STATUSES = [
  'WAITING_PAYMENT',
  'UNDER_REVIEW',
  'PENDING_CLEARING',
  'DISPUTED',
  'URGENT_DISPUTE',
];

/**
 * Until the deadline job exists (Milestone 5), nothing moves an order the agent has let run out:
 * it is listed here so a person sees it.
 */
function whereFor(
  view: AdminOrderView,
  now: Date
): Prisma.RemittanceOrderWhereInput {
  if (view === 'open') return { status: { in: OPEN_STATUSES } };
  if (view === 'all') return {};
  return {
    OR: [
      { status: { in: ['DISPUTED', 'URGENT_DISPUTE'] } },
      {
        status: { in: ['UNDER_REVIEW', 'PENDING_CLEARING'] },
        proofs: { some: { riskTier: 'HIGH' } },
      },
      { status: 'UNDER_REVIEW', slaDeadlineAt: { lt: now } },
      { status: 'PENDING_CLEARING', pendingClearingUntil: { lt: now } },
    ],
  };
}

const INCLUDE = {
  assignedAgent: { select: { id: true, agentHandle: true } },
  assignedRailAccount: {
    select: {
      railCode: true,
      bankOrWalletName: true,
      displayLabelMasked: true,
    },
  },
  proofs: { orderBy: { createdAt: 'desc' }, take: 1 },
} satisfies Prisma.RemittanceOrderInclude;

type Row = Prisma.RemittanceOrderGetPayload<{ include: typeof INCLUDE }>;

function orderView(order: Row, customerEmail: string | null) {
  return {
    reference: order.reference,
    status: order.status,
    reserveState: order.reserveState,
    countryCode: order.countryCode,
    currency: order.localCurrency,
    localAmount: order.localAmountQuoted.toString(),
    uniqueCode: order.uniqueCodeOffset,
    actualReceivedLocal: order.actualReceivedLocal?.toString() ?? null,
    retailPriceUsd: order.retailPriceUsd.toString(),
    settlementDebitUsdt: order.agentSettlementDebitUsdt.toString(),
    durationDays: order.subscriptionDurationDays,
    createdAt: order.createdAt.toISOString(),
    slaDeadlineAt: order.slaDeadlineAt?.toISOString() ?? null,
    pendingClearingUntil: order.pendingClearingUntil?.toISOString() ?? null,
    confirmedAt: order.confirmedAt?.toISOString() ?? null,
    confirmedByType: order.confirmedByType,
    customerEmail,
    agent: order.assignedAgent,
    account: order.assignedRailAccount,
    proof: proofFacts(order.proofs[0]),
  };
}

@Injectable()
export class RemittanceAdminOrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(view: string = 'attention', now: Date = new Date()) {
    const chosen = (ADMIN_ORDER_VIEWS as readonly string[]).includes(view)
      ? (view as AdminOrderView)
      : 'attention';
    const orders = await this.prisma.remittanceOrder.findMany({
      where: whereFor(chosen, now),
      // What has waited longest first; the history newest first.
      orderBy: { createdAt: chosen === 'all' ? 'desc' : 'asc' },
      take: PAGE,
      include: INCLUDE,
    });
    const emails = await this.emailsOf(orders.map((order) => order.userId));
    return {
      view: chosen,
      orders: orders.map((order) =>
        orderView(order, emails.get(order.userId) ?? null)
      ),
    };
  }

  async detail(reference: string) {
    const order = await this.prisma.remittanceOrder.findUnique({
      where: { reference },
      include: {
        ...INCLUDE,
        appeals: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!order) throw notFound('Order');
    const [emails, audit] = await Promise.all([
      this.emailsOf([order.userId]),
      this.prisma.remittanceAuditLog.findMany({
        where: { entityType: 'RemittanceOrder', entityId: order.id },
        orderBy: { createdAt: 'asc' },
        select: {
          action: true,
          actorRole: true,
          reason: true,
          createdAt: true,
        },
      }),
    ]);
    return {
      ...orderView(order, emails.get(order.userId) ?? null),
      disputes: order.appeals.map((appeal) => ({
        kind: appeal.kind,
        reasonCode: appeal.reasonCode,
        notes: appeal.notes,
        status: appeal.status,
        resolutionSummary: appeal.resolutionSummary,
        createdAt: appeal.createdAt.toISOString(),
      })),
      history: audit,
    };
  }

  private async emailsOf(userIds: string[]): Promise<Map<string, string>> {
    if (userIds.length === 0) return new Map();
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(userIds)] } },
      select: { id: true, email: true },
    });
    return new Map(users.map((user) => [user.id, user.email]));
  }
}
