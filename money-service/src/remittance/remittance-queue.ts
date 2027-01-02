/**
 * Which agent takes a new order (design rev 5.3, sections 4.2 and 4.3): the hard eligibility
 * filter, the volume-weighted DRR plan and the receiving account, under the canonical locks.
 *
 * The caller already holds the customer and country-queue locks. This takes every active agent's
 * wallet (agent id order), then every active agent row, so the choice is made on numbers that
 * cannot move underneath it.
 *
 * An agent passed over because they are offline, paused or short of float has their saved-up turn
 * dropped (deficit <= 0), so a return never lets one agent take the next orders in a row. Being
 * busy (ticket cap, account limits, out of hours) is not being away and changes nothing.
 *
 * @module remittance/remittance-queue
 */

import { Prisma } from '@prisma/client';

import { planAssignment, rebaseOnReturn, type DrrPlan } from './remittance-drr';
import {
  isWithinOperatingHours,
  localDayAndMonthStart,
} from './remittance-hours';
import { lockWallet, type WalletBalances } from './remittance-ledger';
import { lockAgents } from './remittance-tx';

type Tx = Prisma.TransactionClient;

export type Ineligibility =
  | 'ACCOUNT_INACTIVE'
  | 'OWN_ACCOUNT'
  | 'OFFLINE'
  | 'PAUSED'
  | 'OUTSIDE_HOURS'
  | 'LOW_FLOAT'
  | 'PENDING_CAP'
  | 'OPEN_TICKETS'
  | 'NO_RAIL_ACCOUNT'
  | 'NO_WEIGHT';

/** The reasons that count as being away (they drop the saved-up turn). */
export const AWAY_REASONS: readonly Ineligibility[] = [
  'OFFLINE',
  'PAUSED',
  'LOW_FLOAT',
];

export interface AgentState {
  userActive: boolean;
  isCustomer: boolean;
  isOnline: boolean;
  slaPaused: boolean;
  adminPaused: boolean;
  acceptsOffHours: boolean;
  withinHours: boolean;
  availableFloatUsdt: Prisma.Decimal;
  pendingReservedUsdt: Prisma.Decimal;
  hardCapPendingUsdt: Prisma.Decimal;
  openHeldTickets: number;
  maxConcurrentTickets: number;
  hasRailAccount: boolean;
  fairnessWeight: Prisma.Decimal;
}

/** Every reason an agent cannot take an order of `debit` right now (none: eligible). */
export function ineligibilityOf(
  agent: AgentState,
  debit: Prisma.Decimal
): Ineligibility[] {
  const reasons: Ineligibility[] = [];
  if (!agent.userActive) reasons.push('ACCOUNT_INACTIVE');
  if (agent.isCustomer) reasons.push('OWN_ACCOUNT');
  if (!agent.isOnline) reasons.push('OFFLINE');
  if (agent.slaPaused || agent.adminPaused) reasons.push('PAUSED');
  if (!agent.withinHours && !agent.acceptsOffHours) {
    reasons.push('OUTSIDE_HOURS');
  }
  if (agent.availableFloatUsdt.lessThan(debit)) reasons.push('LOW_FLOAT');
  if (
    agent.pendingReservedUsdt.plus(debit).greaterThan(agent.hardCapPendingUsdt)
  ) {
    reasons.push('PENDING_CAP');
  }
  if (agent.openHeldTickets >= agent.maxConcurrentTickets) {
    reasons.push('OPEN_TICKETS');
  }
  if (!agent.hasRailAccount) reasons.push('NO_RAIL_ACCOUNT');
  if (!agent.fairnessWeight.greaterThan(0)) reasons.push('NO_WEIGHT');
  return reasons;
}

export interface RailAccountLimits {
  id: string;
  dailyReceiveLimitLocal: Prisma.Decimal | null;
  monthlyReceiveLimitLocal: Prisma.Decimal | null;
  lastUsedAt: Date | null;
  usedTodayLocal: Prisma.Decimal;
  usedMonthLocal: Prisma.Decimal;
}

/** The account with room for `amount` that has waited longest (never used first). */
export function pickRailAccount<T extends RailAccountLimits>(
  accounts: readonly T[],
  amount: Prisma.Decimal
): T | null {
  const fits = (limit: Prisma.Decimal | null, used: Prisma.Decimal) =>
    limit === null || used.plus(amount).lessThanOrEqualTo(limit);
  const open = accounts.filter(
    (account) =>
      fits(account.dailyReceiveLimitLocal, account.usedTodayLocal) &&
      fits(account.monthlyReceiveLimitLocal, account.usedMonthLocal)
  );
  open.sort((a, b) => {
    const usedA = a.lastUsedAt?.getTime() ?? -Infinity;
    const usedB = b.lastUsedAt?.getTime() ?? -Infinity;
    if (usedA !== usedB) return usedA < usedB ? -1 : 1;
    return a.id < b.id ? -1 : 1;
  });
  return open[0] ?? null;
}

export interface AssignmentRequest {
  countryCode: string;
  customerId: string;
  /** The order's settlement debit (`D`). */
  debit: Prisma.Decimal;
  cap: Prisma.Decimal;
  /** The most the customer may be asked to send, a unique code included. */
  maxLocalAmount: Prisma.Decimal;
  newPayeeAffinityDays: number;
  now: Date;
}

export interface Assignment {
  agentId: string;
  railAccountId: string;
  plan: DrrPlan;
}

const DAY_MS = 86_400_000;

/** `null` when no agent can take the order. Writes nothing but the dropped saved-up turns. */
export async function assignAgent(
  tx: Tx,
  request: AssignmentRequest
): Promise<Assignment | null> {
  const { countryCode, customerId, debit, cap, now } = request;
  const ids = (
    await tx.remittanceAgent.findMany({
      where: { countryCode, status: 'ACTIVE' },
      select: { id: true },
      orderBy: { id: 'asc' },
    })
  ).map((agent) => agent.id);
  if (ids.length === 0) return null;

  // Canonical order: wallets (agent id ascending), then agent rows.
  const withWallet = await tx.remittanceAgentWallet.findMany({
    where: { agentId: { in: ids } },
    select: { agentId: true },
    orderBy: { agentId: 'asc' },
  });
  const balances = new Map<string, WalletBalances>();
  for (const { agentId } of withWallet) {
    balances.set(agentId, await lockWallet(tx, agentId));
  }
  await lockAgents(tx, ids);

  // Read after the locks: another transaction may have changed these while we waited.
  const agents = await tx.remittanceAgent.findMany({
    where: { id: { in: ids }, status: 'ACTIVE' },
    orderBy: { id: 'asc' },
  });
  const users = await tx.user.findMany({
    where: { id: { in: agents.map((agent) => agent.userId) } },
    select: { id: true, accountStatus: true, isActive: true, deletedAt: true },
  });
  const activeUsers = new Set(
    users
      .filter(
        (user) =>
          user.accountStatus === 'ACTIVE' &&
          user.isActive === true &&
          user.deletedAt === null
      )
      .map((user) => user.id)
  );
  const openTickets = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const row of await tx.remittanceOrder.groupBy({
    by: ['assignedAgentId'],
    where: { assignedAgentId: { in: ids }, reserveState: 'HELD' },
    _count: { _all: true },
  })) {
    openTickets.set(row.assignedAgentId, row._count._all);
  }
  const railAccounts = await railAccountsWithUsage(
    tx,
    agents,
    countryCode,
    now
  );
  const roomFor = new Map(
    agents.map((agent) => [
      agent.id,
      pickRailAccount(railAccounts.get(agent.id) ?? [], request.maxLocalAmount),
    ])
  );

  const eligible: Array<(typeof agents)[number]> = [];
  for (const agent of agents) {
    const wallet = balances.get(agent.id);
    const reasons = wallet
      ? ineligibilityOf(
          {
            userActive: activeUsers.has(agent.userId),
            isCustomer: agent.userId === customerId,
            isOnline: agent.isOnline,
            slaPaused: agent.slaPaused,
            adminPaused: agent.adminPaused,
            acceptsOffHours: agent.acceptsOffHours,
            withinHours: isWithinOperatingHours(
              agent.operatingHoursJson,
              agent.holidaysJson,
              agent.timezone,
              now
            ),
            availableFloatUsdt: wallet.availableFloatUsdt,
            pendingReservedUsdt: wallet.pendingReservedUsdt,
            hardCapPendingUsdt: new Prisma.Decimal(agent.hardCapPendingUsdt),
            openHeldTickets: openTickets.get(agent.id)!,
            maxConcurrentTickets: agent.maxConcurrentTickets,
            hasRailAccount: roomFor.get(agent.id) !== null,
            fairnessWeight: new Prisma.Decimal(agent.fairnessWeight),
          },
          debit
        )
      : (['LOW_FLOAT'] as Ineligibility[]);

    if (reasons.length === 0) {
      eligible.push(agent);
      continue;
    }
    if (reasons.some((reason) => AWAY_REASONS.includes(reason))) {
      const deficit = new Prisma.Decimal(agent.fairnessDeficitUsd);
      const rebased = rebaseOnReturn(deficit);
      if (!rebased.equals(deficit)) {
        await tx.remittanceAgent.update({
          where: { id: agent.id },
          data: { fairnessDeficitUsd: rebased },
        });
      }
    }
  }
  if (eligible.length === 0) return null;

  const plan = planAssignment(
    eligible.map((agent) => ({
      agentId: agent.id,
      weight: new Prisma.Decimal(agent.fairnessWeight),
      deficit: new Prisma.Decimal(agent.fairnessDeficitUsd),
      lastAssignedAt: agent.lastAssignedAt,
    })),
    debit,
    cap,
    await existingPayee(tx, request)
  );
  const account = roomFor.get(plan.winnerId)!;
  return { agentId: plan.winnerId, railAccountId: account.id, plan };
}

/**
 * The agent this customer paid within `newPayeeAffinityDays` (some banks cap the first day's
 * transfers to a new payee, so the same account is preferred).
 */
async function existingPayee(
  tx: Tx,
  { countryCode, customerId, newPayeeAffinityDays, now }: AssignmentRequest
): Promise<string | null> {
  if (newPayeeAffinityDays <= 0) return null;
  const order = await tx.remittanceOrder.findFirst({
    where: {
      userId: customerId,
      countryCode,
      status: 'CONFIRMED',
      confirmedAt: {
        gte: new Date(now.getTime() - newPayeeAffinityDays * DAY_MS),
      },
    },
    orderBy: { confirmedAt: 'desc' },
    select: { assignedAgentId: true },
  });
  return order?.assignedAgentId ?? null;
}

/**
 * Each agent's ACTIVE accounts in the country, with what they have already been asked to receive
 * today and this month in the agent's own time zone. Derived from the orders that still count (held
 * or settled), so an expired order gives its room back by itself.
 */
async function railAccountsWithUsage(
  tx: Tx,
  agents: ReadonlyArray<{ id: string; timezone: string }>,
  countryCode: string,
  now: Date
): Promise<Map<string, RailAccountLimits[]>> {
  const accounts = await tx.remittanceAgentRailAccount.findMany({
    where: {
      agentId: { in: agents.map((agent) => agent.id) },
      countryCode,
      status: 'ACTIVE',
    },
    select: {
      id: true,
      agentId: true,
      dailyReceiveLimitLocal: true,
      monthlyReceiveLimitLocal: true,
      lastUsedAt: true,
    },
  });
  const limited = accounts.filter(
    (account) =>
      account.dailyReceiveLimitLocal !== null ||
      account.monthlyReceiveLimitLocal !== null
  );
  const starts = new Map(
    agents.map((agent) => [
      agent.id,
      localDayAndMonthStart(now, agent.timezone),
    ])
  );
  const usage =
    limited.length === 0
      ? []
      : await tx.remittanceOrder.findMany({
          where: {
            assignedRailAccountId: { in: limited.map((account) => account.id) },
            reserveState: { in: ['HELD', 'SETTLED'] },
            createdAt: {
              gte: new Date(
                Math.min(
                  ...[...starts.values()].map((s) => s.monthStart.getTime())
                )
              ),
            },
          },
          select: {
            assignedRailAccountId: true,
            localAmountQuoted: true,
            createdAt: true,
          },
        });

  const byAgent = new Map<string, RailAccountLimits[]>();
  for (const account of accounts) {
    const start = starts.get(account.agentId)!;
    let today = new Prisma.Decimal(0);
    let month = new Prisma.Decimal(0);
    for (const order of usage) {
      if (order.assignedRailAccountId !== account.id) continue;
      if (order.createdAt < start.monthStart) continue;
      month = month.plus(order.localAmountQuoted);
      if (order.createdAt >= start.dayStart) {
        today = today.plus(order.localAmountQuoted);
      }
    }
    const list = byAgent.get(account.agentId) ?? [];
    list.push({
      id: account.id,
      dailyReceiveLimitLocal: account.dailyReceiveLimitLocal,
      monthlyReceiveLimitLocal: account.monthlyReceiveLimitLocal,
      lastUsedAt: account.lastUsedAt,
      usedTodayLocal: today,
      usedMonthLocal: month,
    });
    byAgent.set(account.agentId, list);
  }
  return byAgent;
}
