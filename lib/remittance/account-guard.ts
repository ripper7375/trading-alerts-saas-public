/**
 * Account-deletion guard of the Remittance Agent program (Milestone 3, decision D-3).
 *
 * Checked in the monolith on BOTH `deletion-request` and `deletion-confirm`, before either is
 * forwarded to operation-service (no edit to its account-deletion module). The second check is not
 * redundant: a confirmation link lives 7 days, and an account can become an agent, or a customer
 * can submit a payment proof, after asking.
 *
 * Blocked:
 *  - an AGENT while ACTIVE or TERMINATING, or while anything of theirs is still open: a wallet
 *    bucket or unpaid commission above zero, an unverified top-up, an unpaid withdrawal, a held
 *    order or an open dispute (409 `REMITTANCE_AGENT_ACTIVE`);
 *  - a CUSTOMER once a payment proof is in: an order UNDER_REVIEW, PENDING_CLEARING, DISPUTED or
 *    URGENT_DISPUTE (409 `REMITTANCE_ORDER_IN_PROGRESS`).
 *
 * A customer whose order is only `WAITING_PAYMENT` is NOT blocked. No order can be created yet.
 * Milestone 4a, which creates them, must also CANCEL that order when the deletion is confirmed:
 * `WAITING_PAYMENT -> EXPIRED`, `HELD -> RELEASED`, with the ledger release (`ORDER_RELEASE_TTL`)
 * and the queue deltas reversed, in money-service.
 *
 * A failed read throws, so the deletion does not go ahead.
 *
 * @module lib/remittance/account-guard
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

export const REMITTANCE_AGENT_ACTIVE_CODE = 'REMITTANCE_AGENT_ACTIVE';
export const REMITTANCE_ORDER_IN_PROGRESS_CODE = 'REMITTANCE_ORDER_IN_PROGRESS';

export const REMITTANCE_AGENT_ACTIVE_BODY = {
  error:
    'This account is a remittance agent account with open items. It must be closed and settled before it can be deleted.',
  code: REMITTANCE_AGENT_ACTIVE_CODE,
} as const;

export const REMITTANCE_ORDER_IN_PROGRESS_BODY = {
  error:
    'A local payment is still being checked. You can delete the account once it is finished.',
  code: REMITTANCE_ORDER_IN_PROGRESS_CODE,
} as const;

export type RemittanceDeletionBlock =
  | typeof REMITTANCE_AGENT_ACTIVE_BODY
  | typeof REMITTANCE_ORDER_IN_PROGRESS_BODY;

const WORKING_AGENT_STATUSES = ['ACTIVE', 'TERMINATING'];
const PROOF_SUBMITTED_STATUSES = [
  'UNDER_REVIEW',
  'PENDING_CLEARING',
  'DISPUTED',
  'URGENT_DISPUTE',
];
const OPEN_TOPUP_STATUSES = ['SUBMITTED', 'VERIFYING', 'KYT_HOLD'];
const OPEN_WITHDRAWAL_STATUSES = ['REQUESTED', 'APPROVED'];
const OPEN_DISPUTE_STATUSES = [
  'OPEN',
  'UNDER_INVESTIGATION',
  'FROZEN_INCONCLUSIVE',
];

/** True while the agent account must stay. */
async function agentIsHeld(userId: string): Promise<boolean> {
  const agent = await prisma.remittanceAgent.findUnique({
    where: { userId },
    select: { id: true, status: true },
  });
  if (!agent) return false;
  if (WORKING_AGENT_STATUSES.includes(agent.status)) return true;

  const agentId = agent.id;
  const [wallet, topups, withdrawals, heldOrders, disputes] = await Promise.all(
    [
      prisma.remittanceAgentWallet.findUnique({
        where: { agentId },
        select: {
          lockedDepositUsdt: true,
          availableFloatUsdt: true,
          pendingReservedUsdt: true,
          unpaidCommissionMemoUsd: true,
        },
      }),
      prisma.remittanceAgentTopup.count({
        where: { agentId, status: { in: OPEN_TOPUP_STATUSES } },
      }),
      prisma.remittanceAgentWithdrawal.count({
        where: { agentId, status: { in: OPEN_WITHDRAWAL_STATUSES } },
      }),
      prisma.remittanceOrder.count({
        where: { assignedAgentId: agentId, reserveState: 'HELD' },
      }),
      prisma.remittanceDisputeAppeal.count({
        where: { agentId, status: { in: OPEN_DISPUTE_STATUSES } },
      }),
    ]
  );

  const hasBalance = wallet
    ? Object.values(wallet).some((amount) => Number(amount) > 0)
    : false;
  return hasBalance || topups + withdrawals + heldOrders + disputes > 0;
}

/** The 409 body that stops the deletion, or `null` when the program does not hold the account. */
export async function remittanceDeletionBlock(
  userId: string
): Promise<RemittanceDeletionBlock | null> {
  if (await agentIsHeld(userId)) return REMITTANCE_AGENT_ACTIVE_BODY;

  const inProgress = await prisma.remittanceOrder.count({
    where: { userId, status: { in: PROOF_SUBMITTED_STATUSES } },
  });
  return inProgress > 0 ? REMITTANCE_ORDER_IN_PROGRESS_BODY : null;
}
