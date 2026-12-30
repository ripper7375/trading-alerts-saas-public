/**
 * The raw statements of an automatic action (order T2c): the Admin's earlier sample actions, which
 * sit in a reseller table this service declares no model for, and whether the database role may
 * write everything an action writes. Checked first, so a missing grant leaves no action half done.
 */

import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

type RawClient = Pick<Prisma.TransactionClient, '$queryRaw'>;

/**
 * Everything a run that acts reads and writes, the ban included. `anyColumn`: a row lock needs the
 * privilege on one column only.
 */
export const REQUIRED_GRANTS: readonly {
  table: string;
  privileges: readonly ('SELECT' | 'INSERT' | 'UPDATE' | 'DELETE')[];
  anyColumn?: boolean;
}[] = [
  { table: 'SystemConfig', privileges: ['SELECT'] },
  { table: 'SampleCode', privileges: ['SELECT'] },
  { table: 'TrialGrant', privileges: ['SELECT', 'UPDATE'] },
  { table: 'TransferOrder', privileges: ['SELECT'] },
  { table: 'Payment', privileges: ['SELECT'] },
  { table: 'Subscription', privileges: ['SELECT'] },
  { table: 'AffiliateProfile', privileges: ['SELECT'] },
  { table: 'ResellerProfile', privileges: ['SELECT'] },
  { table: 'ResellerProfile', privileges: ['UPDATE'], anyColumn: true },
  { table: 'ResellerAuditLog', privileges: ['SELECT'] },
  { table: 'FraudAlert', privileges: ['SELECT', 'INSERT', 'UPDATE'] },
  { table: 'User', privileges: ['SELECT', 'UPDATE'] },
  { table: 'UserPreferences', privileges: ['SELECT'] },
  { table: 'Notification', privileges: ['SELECT', 'INSERT'] },
  { table: 'Session', privileges: ['SELECT', 'DELETE'] },
  { table: 'RefreshToken', privileges: ['SELECT', 'DELETE'] },
  { table: 'user_sessions', privileges: ['SELECT', 'UPDATE'] },
  { table: 'user_ban_cases', privileges: ['SELECT', 'INSERT'] },
  { table: 'user_ban_audit_log', privileges: ['SELECT', 'INSERT'] },
  { table: 'OutboxEvent', privileges: ['SELECT', 'INSERT'] },
];

@Injectable()
export class SampleActionStore {
  /** Which of these accounts an Admin has ended or restored a sample of. */
  async adminSampleIds(
    client: RawClient,
    userIds: string[]
  ): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();
    const rows = await client.$queryRaw<
      { entityId: string }[]
    >`SELECT DISTINCT "entityId" FROM "ResellerAuditLog" WHERE "entityType" = 'User' AND "entityId" IN (${Prisma.join(userIds)}) AND "action" IN ('SAMPLE_TRIAL_ENDED', 'SAMPLE_TRIAL_RESTORED')`;
    return new Set(rows.map((row) => row.entityId));
  }

  /** The privileges the role lacks, in words: `UPDATE on TrialGrant`. */
  async missingGrants(client: RawClient): Promise<string[]> {
    const wanted = REQUIRED_GRANTS.flatMap(({ table, privileges, anyColumn }) =>
      privileges.map(
        (privilege) =>
          Prisma.sql`(${table}, ${privilege}, ${anyColumn === true}::boolean)`
      )
    );
    const rows = await client.$queryRaw<
      { table: string; privilege: string }[]
    >`SELECT w.t AS "table", w.p AS "privilege" FROM (VALUES ${Prisma.join(wanted)}) AS w(t, p, any_column) WHERE NOT CASE WHEN w.any_column THEN has_any_column_privilege(current_user, quote_ident(w.t), w.p) ELSE has_table_privilege(current_user, quote_ident(w.t), w.p) END`;
    return rows.map((row) => `${row.privilege} on ${row.table}`);
  }
}
