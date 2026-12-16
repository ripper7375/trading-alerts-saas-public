/**
 * @jest-environment node
 */

/**
 * `prisma/roles/roles.sql` revokes every table privilege of `money_svc` and `core_app` before it
 * grants, so a table missing from it is lost on the next run. This list is the table grants
 * production held on 2026-12-16; change it only together with the script.
 */

import { readdirSync, readFileSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '..', '..');
const read = (path: string): string =>
  readFileSync(resolve(ROOT, path), 'utf8').replace(/\r\n/g, '\n');

const EXPECTED: Record<string, Record<string, string>> = {
  money_svc: {
    AffiliateCode: 'ALL',
    AffiliateProfile: 'ALL',
    AffiliateRiseAccount: 'ALL',
    AffiliateWiseRecipient: 'ALL',
    Commission: 'ALL',
    DisbursementAuditLog: 'ALL',
    DisbursementTransaction: 'ALL',
    FraudAlert: 'ALL',
    Invoice: 'SELECT',
    Notification: 'INSERT',
    OutboxEvent: 'ALL',
    Payment: 'ALL',
    PaymentBatch: 'ALL',
    PrivateOffer: 'ALL',
    ProcessedWebhookEvent: 'ALL',
    ReminderSend: 'ALL',
    RiseWorksWebhookEvent: 'ALL',
    Subscription: 'ALL',
    SystemConfig: 'ALL',
    SystemConfigHistory: 'ALL',
    TransferOrder: 'ALL',
    TrialGrant: 'SELECT',
    User: 'SELECT, UPDATE',
    WiseBatchGroup: 'ALL',
    WiseTransfer: 'ALL',
    WiseWebhookEvent: 'ALL',
    WiseWebhookSubscription: 'ALL',
    user_sessions: 'SELECT',
  },
  core_app: {
    Account: 'ALL',
    AccountDeletionRequest: 'ALL',
    Alert: 'ALL',
    Notification: 'ALL',
    Session: 'ALL',
    Subscription: 'SELECT',
    User: 'ALL',
    UserPreferences: 'ALL',
    VerificationToken: 'ALL',
    login_history: 'ALL',
    security_alerts: 'ALL',
    user_sessions: 'ALL',
  },
};

/** The script without its comments. */
const sql = read('prisma/roles/roles.sql').replace(/--.*$/gm, '');

const revoke = (role: string): string =>
  `REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${role};`;

const TABLE_GRANT =
  /GRANT\s+([A-Z ,]+?)\s+ON\s+TABLE\s+([^;]+?)\s+TO\s+(\w+);/g;

interface TableGrant {
  index: number;
  privileges: string;
  table: string;
  role: string;
}

function tableGrants(): TableGrant[] {
  return [...sql.matchAll(TABLE_GRANT)].flatMap((match) => {
    const privileges = match[1]!.replace(' PRIVILEGES', '');
    return match[2]!.split(',').map((table) => ({
      index: match.index!,
      privileges,
      table: table.trim().replace(/^"|"$/g, ''),
      role: match[3]!,
    }));
  });
}

describe('prisma/roles/roles.sql', () => {
  it('grants exactly the listed table privileges, each table once per role', () => {
    const actual: Record<string, Record<string, string>> = {};
    for (const { role, table, privileges } of tableGrants()) {
      actual[role] ??= {};
      expect([role, table, actual[role][table]]).toEqual([
        role,
        table,
        undefined,
      ]);
      actual[role][table] = privileges;
    }

    expect(actual).toEqual(EXPECTED);
  });

  it('grants every table privilege after the statement that revokes them all', () => {
    for (const { index, role, table } of tableGrants()) {
      const revoked = sql.indexOf(revoke(role));
      expect([role, table, revoked > -1 && index > revoked]).toEqual([
        role,
        table,
        true,
      ]);
    }
  });

  it('has no grant that the check above cannot read', () => {
    // Database, schema and table grants are the only kinds in the script.
    const all = sql.match(/\bGRANT\b/g) ?? [];
    const tables = sql.match(TABLE_GRANT) ?? [];
    const other = sql.match(/GRANT\s+\w+\s+ON\s+(DATABASE|SCHEMA)\b/g) ?? [];

    expect(all).toHaveLength(tables.length + other.length);
  });

  it('stops on the first error and creates a role only when it is missing', () => {
    expect(sql).toContain('\\set ON_ERROR_STOP on');
    for (const role of Object.keys(EXPECTED)) {
      expect(sql).toContain(
        `WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${role}')`
      );
    }
  });

  it('names only tables that the migrations create', () => {
    const migrations = readdirSync(resolve(ROOT, 'prisma/migrations'), {
      withFileTypes: true,
    })
      .filter((entry) => entry.isDirectory())
      .map((entry) => read(`prisma/migrations/${entry.name}/migration.sql`))
      .join('\n');
    const created = new Set(
      [
        ...migrations.matchAll(
          /^CREATE TABLE (?:IF NOT EXISTS )?(?:"public"\.)?"(\w+)"/gm
        ),
      ].map((match) => match[1])
    );

    const missing = tableGrants()
      .map(({ table }) => table)
      .filter((table) => !created.has(table));
    expect(missing).toEqual([]);
  });
});
