/**
 * The status columns of `ResellerProfile`, read and written by hand. operation-service declares no
 * model for that table on purpose (the reseller program keeps its tables out of this service's
 * schema), and the ban cascade needs exactly three columns of it, so it names them here and nothing
 * else. Call `read` and `write` inside the ban transaction; `read` locks the row until it ends.
 * The free sample review only asks which users have a profile.
 */

import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export interface ResellerProfileState {
  status: string;
  suspendedAt: Date | null;
  suspensionReason: string | null;
}

type RawClient = Pick<Prisma.TransactionClient, '$queryRaw' | '$executeRaw'>;

@Injectable()
export class ResellerProfileStore {
  async read(
    tx: RawClient,
    userId: string
  ): Promise<ResellerProfileState | null> {
    const rows = await tx.$queryRaw<
      ResellerProfileState[]
    >`SELECT "status", "suspendedAt", "suspensionReason" FROM "ResellerProfile" WHERE "userId" = ${userId} FOR UPDATE`;
    return rows[0] ?? null;
  }

  /** Which of these users have a profile, whatever its status. Reads `userId` only. */
  async userIdsAmong(
    client: Pick<RawClient, '$queryRaw'>,
    userIds: string[]
  ): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();
    const rows = await client.$queryRaw<
      { userId: string }[]
    >`SELECT "userId" FROM "ResellerProfile" WHERE "userId" IN (${Prisma.join(userIds)})`;
    return new Set(rows.map((row) => row.userId));
  }

  async write(
    tx: RawClient,
    userId: string,
    next: ResellerProfileState
  ): Promise<void> {
    await tx.$executeRaw`UPDATE "ResellerProfile" SET "status" = ${next.status}, "suspendedAt" = ${next.suspendedAt}, "suspensionReason" = ${next.suspensionReason}, "updatedAt" = ${new Date()} WHERE "userId" = ${userId}`;
  }
}
