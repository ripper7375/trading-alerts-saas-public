/**
 * @jest-environment node
 */

/**
 * `prisma/roles/roles.sql` revokes every table privilege of `money_svc` and `core_app` before it
 * grants, so a table missing from it is lost on the next run. This list is the table grants
 * production held on 2026-12-16 plus migration `20261216000000_grant_money_svc_stripe_write_tables`
 * and the reseller-program grants of migrations `20261216010000`, `20261216030000` and
 * `20261216040000` (Milestones 3, 4 and 5), the user-ban grants of migration `20261221050000`,
 * the View Bonus v2 M4 payout tables of migration `20261222040000`, and the remittance tables of
 * migrations `20270102010000` and `20270102030000` (the treasury ledger: read and add only);
 * change it only together with the script.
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
    Invoice: 'SELECT, INSERT, UPDATE',
    Notification: 'SELECT, INSERT',
    OutboxEvent: 'ALL',
    Payment: 'ALL',
    PaymentBatch: 'ALL',
    PrivateOffer: 'ALL',
    ProcessedWebhookEvent: 'ALL',
    ReminderSend: 'ALL',
    RemittanceAgent: 'SELECT, INSERT, UPDATE',
    RemittanceAgentCreditReview: 'SELECT, INSERT',
    RemittanceAgentRailAccount: 'SELECT, INSERT, UPDATE',
    RemittanceAgentTopup: 'SELECT, INSERT, UPDATE',
    RemittanceAgentWallet: 'SELECT, INSERT, UPDATE',
    RemittanceAgentWithdrawal: 'SELECT, INSERT, UPDATE',
    RemittanceAuditLog: 'SELECT, INSERT',
    RemittanceCountryConfig: 'SELECT, INSERT, UPDATE',
    RemittanceCountryQueue: 'SELECT, INSERT, UPDATE',
    RemittanceDisputeAppeal: 'SELECT, INSERT, UPDATE',
    RemittanceLedgerEntry: 'SELECT, INSERT',
    RemittanceOrder: 'SELECT, INSERT, UPDATE',
    RemittancePaymentProof: 'SELECT, INSERT, UPDATE',
    RemittanceProofUploadIntent: 'SELECT, INSERT, UPDATE',
    RemittanceSlipFingerprint: 'SELECT, INSERT, UPDATE',
    RemittanceTreasuryLedgerEntry: 'SELECT, INSERT',
    ResellerAuditLog: 'SELECT, INSERT',
    ResellerCode: 'SELECT, UPDATE',
    ResellerContract: 'SELECT, UPDATE',
    ResellerProfile: 'SELECT',
    ResellerSettlement: 'SELECT, INSERT, UPDATE',
    ResellerPayoutBatch: 'SELECT, INSERT, UPDATE',
    ResellerPayoutItem: 'SELECT, INSERT, UPDATE',
    ResellerViewBonusClaim: 'SELECT, UPDATE',
    ResellerWiseRecipient: 'SELECT, INSERT, UPDATE',
    ResellerWiseTransfer: 'SELECT, INSERT, UPDATE',
    RiseWorksWebhookEvent: 'ALL',
    Subscription: 'ALL',
    SystemConfig: 'ALL',
    SystemConfigHistory: 'ALL',
    TransferOrder: 'ALL',
    TrialGrant: 'SELECT, INSERT, UPDATE',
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
    SystemConfig: 'SELECT',
    User: 'ALL',
    UserPreferences: 'ALL',
    VerificationToken: 'ALL',
    login_history: 'ALL',
    security_alerts: 'ALL',
    user_sessions: 'ALL',
    // user-ban tables (UB-1a): no DELETE or TRUNCATE yet, the audit log is append-only
    user_ban_cases: 'SELECT, INSERT, UPDATE',
    security_signals: 'SELECT, INSERT, UPDATE',
    user_ban_appeals: 'SELECT, INSERT, UPDATE',
    user_ban_audit_log: 'SELECT, INSERT',
    device_records: 'SELECT, INSERT, UPDATE',
    device_user_links: 'SELECT, INSERT, UPDATE',
    blocked_identities: 'SELECT, INSERT, UPDATE',
    signup_block_events: 'SELECT, INSERT, UPDATE',
    signup_allowances: 'SELECT, INSERT, UPDATE',
  },
};

/** The script without its comments. */
const sql = read('prisma/roles/roles.sql').replace(/--.*$/gm, '');

const revoke = (role: string): string =>
  `REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${role};`;

const TABLE_GRANT =
  /GRANT\s+([A-Z ,]+?)\s+ON\s+TABLE\s+([^;]+?)\s+TO\s+(\w+);/g;

/** `GRANT UPDATE ("column", ...) ON TABLE "Table" TO role;` */
const COLUMN_GRANT =
  /GRANT\s+([A-Z, ]+?)\s*\(([^)]+)\)\s+ON\s+TABLE\s+("\w+")\s+TO\s+(\w+);/g;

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

  it.each([
    ['Notification', ['UPDATE', 'DELETE']],
    ['Invoice', ['DELETE']],
    ['TrialGrant', ['DELETE']],
    ['User', ['INSERT', 'DELETE']],
    ['user_sessions', ['INSERT', 'UPDATE', 'DELETE']],
  ])('keeps money_svc refused on %s: %j', (table, refused) => {
    const granted = tableGrants()
      .filter((grant) => grant.role === 'money_svc' && grant.table === table)
      .flatMap((grant) => grant.privileges.split(/\s*,\s*/));

    expect(granted).toContain('SELECT');
    for (const privilege of ['ALL', 'TRUNCATE', ...refused]) {
      expect(granted).not.toContain(privilege);
    }
  });

  it('has a migration that adds only the approved privileges, guarded by the role', () => {
    const migration = read(
      'prisma/migrations/20261216000000_grant_money_svc_stripe_write_tables/migration.sql'
    ).replace(/--.*$/gm, '');

    expect(migration).toMatch(
      /IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'money_svc'\)/
    );
    expect(migration.match(/\bGRANT\b[^;]*;/g)).toEqual([
      'GRANT SELECT ON TABLE "Notification" TO money_svc;',
      'GRANT INSERT, UPDATE ON TABLE "Invoice", "TrialGrant" TO money_svc;',
    ]);
    expect(migration).not.toMatch(
      /\b(DELETE|TRUNCATE|ALL|ALTER|DROP|CREATE|REVOKE)\b/
    );
  });

  it('revokes and grants in one transaction', () => {
    const begin = sql.indexOf('BEGIN;');
    const commit = sql.indexOf('COMMIT;');

    expect(begin).toBeGreaterThan(-1);
    for (const role of Object.keys(EXPECTED)) {
      expect(sql.indexOf(revoke(role))).toBeGreaterThan(begin);
    }
    for (const { index } of tableGrants()) {
      expect(index).toBeLessThan(commit);
    }
  });

  it('has no grant that the check above cannot read', () => {
    // Database, schema, table and (since 2026-12-21) column grants are the only kinds in the script.
    const all = sql.match(/\bGRANT\b/g) ?? [];
    const tables = sql.match(TABLE_GRANT) ?? [];
    const other = sql.match(/GRANT\s+\w+\s+ON\s+(DATABASE|SCHEMA)\b/g) ?? [];
    const columns = sql.match(COLUMN_GRANT) ?? [];

    expect(all).toHaveLength(tables.length + other.length + columns.length);
  });

  it('grants money_svc exactly one column privilege: UPDATE on ResellerProfile.payoutWalletTrc20', () => {
    // the Step-Up payout-wallet endpoint writes that one column; the profile's encrypted payout and
    // tax details, status, notes and registered wallet stay unwritable for money_svc
    const columns = [...sql.matchAll(COLUMN_GRANT)].map((match) => ({
      privilege: match[1],
      columns: match[2],
      table: match[3],
      role: match[4],
    }));

    expect(columns).toEqual([
      {
        privilege: 'UPDATE',
        columns: '"payoutWalletTrc20"',
        table: '"ResellerProfile"',
        role: 'money_svc',
      },
    ]);
    // and it comes after the REVOKE, like every other grant
    expect(sql.indexOf('GRANT UPDATE ("payoutWalletTrc20")')).toBeGreaterThan(
      sql.indexOf(revoke('money_svc'))
    );
  });

  it('has a payout-wallet migration with that one guarded column grant and a rollback', () => {
    const raw = read(
      'prisma/migrations/20261221010000_grant_money_svc_reseller_payout_wallet/migration.sql'
    );
    const migration = raw.replace(/--.*$/gm, '');

    expect(migration).toMatch(
      /IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'money_svc'\)/
    );
    expect(migration.match(/\bGRANT\b[^;]*;/g)).toEqual([
      'GRANT UPDATE ("payoutWalletTrc20") ON TABLE "ResellerProfile" TO money_svc;',
    ]);
    expect(migration).not.toMatch(
      /\b(DELETE|TRUNCATE|ALL|ALTER|DROP|CREATE|REVOKE|INSERT)\b/
    );
    expect(raw).toMatch(/NOT APPLIED by the Executor/);
    expect(raw).toMatch(
      /REVOKE UPDATE \("payoutWalletTrc20"\) ON TABLE "ResellerProfile" FROM money_svc/
    );
  });

  it('has a user-ban migration with guarded grants, no delete or truncate, and a rollback', () => {
    const raw = read(
      'prisma/migrations/20261221050000_grant_user_ban_tables/migration.sql'
    );
    const migration = raw.replace(/--.*$/gm, '');

    expect(migration).toMatch(
      /IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'core_app'\)/
    );
    // the audit log is append-only; the other eight tables are read, added to and changed
    expect(migration.match(/\bGRANT\b[^;]*;/g)).toHaveLength(2);
    expect(migration).toMatch(
      /GRANT SELECT, INSERT ON TABLE "user_ban_audit_log" TO core_app;/
    );
    expect(migration).not.toMatch(
      /\b(DELETE|TRUNCATE|ALL|ALTER|DROP|CREATE|REVOKE)\b/
    );
    expect(migration).not.toMatch(/money_svc/);
    expect(raw).toMatch(/NOT APPLIED by the Executor/);
    expect(raw).toMatch(/REVOKE ALL ON TABLE user_ban_cases/);
  });

  it('grants money_svc nothing on the user-ban tables', () => {
    const money = tableGrants()
      .filter((grant) => grant.role === 'money_svc')
      .map((grant) => grant.table);

    for (const table of Object.keys(EXPECTED.core_app!).filter((name) =>
      /^(user_ban_|security_signals|device_|blocked_identities|signup_)/.test(
        name
      )
    )) {
      expect(money).not.toContain(table);
    }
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
