/**
 * Who is a remittance agent right now (web side; money-service's `RemittanceAgentGuard` is the
 * authority for every money call, this is the check in front of minting a step-up token).
 *
 * The same rule as the guard: the account has `accountStatus = 'ACTIVE'`, `isActive = true` and no
 * `deletedAt`, and the user has a `RemittanceAgent` row with `status = 'ACTIVE'`.
 *
 * @module lib/remittance/agent-access
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

export interface ActiveRemittanceAgent {
  agentId: string;
  twoFactorEnabled: boolean;
  /** Encrypted, as stored (`lib/auth/two-factor.ts` opens it). */
  twoFactorSecret: string | null;
}

/** `null` when the user is not an active agent on an active account. A failed read throws. */
export async function findActiveRemittanceAgent(
  userId: string
): Promise<ActiveRemittanceAgent | null> {
  const [user, agent] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        accountStatus: true,
        isActive: true,
        deletedAt: true,
        twoFactorEnabled: true,
        twoFactorSecret: true,
      },
    }),
    prisma.remittanceAgent.findUnique({
      where: { userId },
      select: { id: true, status: true },
    }),
  ]);

  if (
    !user ||
    user.accountStatus !== 'ACTIVE' ||
    user.isActive !== true ||
    user.deletedAt !== null ||
    !agent ||
    agent.status !== 'ACTIVE'
  ) {
    return null;
  }

  return {
    agentId: agent.id,
    twoFactorEnabled: user.twoFactorEnabled === true,
    twoFactorSecret: user.twoFactorSecret,
  };
}
