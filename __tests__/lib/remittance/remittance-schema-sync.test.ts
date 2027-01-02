/**
 * @jest-environment node
 */
/**
 * Remittance Agent, Milestones 1a and 3: the monolith schema, its migrations, the money-service mirror
 * and the role script say the same thing. No database: it compares files. The Milestone 1a migrations
 * are run on a real PostgreSQL by remittance-migration.pg.spec.ts (gated).
 *
 * What it holds:
 *  - 16 Remittance models, String statuses, no PG enum, no Prisma relation to User, Subscription or
 *    Payment, no @default on a money, fee, rate, cap or time-limit column;
 *  - every list of values written beside a column in the schema is the list its CHECK allows;
 *  - money-service mirrors all 16 models (and SystemConfigHistory) field for field, and no other
 *    service declares any;
 *  - the grants of the two grant migrations are the grants of prisma/roles/roles.sql, never DELETE;
 *    the history tables and the treasury ledger are only added to;
 *  - the seed adds the price and the duration and nothing else, never the fee.
 */

import { existsSync, readFileSync, readdirSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '..', '..', '..');
const read = (rel: string): string =>
  readFileSync(resolve(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
/** SQL without its comment lines. */
const code = (sql: string): string =>
  sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

const TABLES = '20270102000000_add_remittance_tables';
const GRANTS = '20270102010000_grant_money_svc_remittance';
const SEED = '20270102020000_seed_remittance_defaults';
const TREASURY_GRANT = '20270102030000_grant_money_svc_remittance_treasury';
const migration = (name: string): string =>
  read(`prisma/migrations/${name}/migration.sql`);

const schema = read('prisma/non-market-data/schema.prisma');
const moneySchema = read('money-service/prisma/schema.prisma');
const sql = migration(TABLES);
const sqlCode = code(sql);

/** Granted and mirrored by Milestone 3 (SELECT, INSERT only). */
const TREASURY = 'RemittanceTreasuryLedgerEntry';
const WORKING = [
  'RemittanceAgent',
  'RemittanceAgentCreditReview',
  'RemittanceAgentRailAccount',
  'RemittanceAgentTopup',
  'RemittanceAgentWallet',
  'RemittanceAgentWithdrawal',
  'RemittanceAuditLog',
  'RemittanceCountryConfig',
  'RemittanceCountryQueue',
  'RemittanceDisputeAppeal',
  'RemittanceLedgerEntry',
  'RemittanceOrder',
  'RemittancePaymentProof',
  'RemittanceProofUploadIntent',
  'RemittanceSlipFingerprint',
];
const MODELS = [...WORKING, TREASURY].sort();

const declaredIn = (source: string): string[] =>
  [...source.matchAll(/\nmodel (Remittance\w*) \{/g)].map((m) => m[1]!).sort();

/** The raw lines between `model X {` and its closing brace. */
function bodyLines(source: string, name: string): string[] {
  const match = new RegExp(`\\nmodel ${name} \\{\\n([\\s\\S]*?)\\n\\}`).exec(
    source
  );
  if (!match) throw new Error(`model ${name} not found`);
  return match[1]!.split('\n');
}

/** Field and @@attribute lines, without comments, spaces collapsed. */
const lines = (source: string, name: string): string[] =>
  bodyLines(source, name)
    .map((line) =>
      line
        .replace(/\/\/.*$/, '')
        .trim()
        .replace(/\s+/g, ' ')
    )
    .filter((line) => line !== '');

describe('the 16 Remittance models in prisma/non-market-data/schema.prisma', () => {
  it('declares exactly these models and no enum for the program', () => {
    expect(declaredIn(schema)).toEqual(MODELS);
    expect(schema).not.toMatch(/\nenum Remittance/);
  });

  it('has no relation to User, Subscription, Payment or a Reseller model, and adds no field to them', () => {
    for (const name of MODELS) {
      for (const line of lines(schema, name)) {
        expect(line).not.toMatch(
          /^\w+ (User|Subscription|Payment|Reseller\w*)(\?|\[\])?( |$)/
        );
      }
    }
    for (const name of ['User', 'Subscription', 'Payment']) {
      expect(bodyLines(schema, name).join('\n')).not.toMatch(/remittance/i);
    }
  });

  it('puts no @default on a money, fee, rate, cap or time-limit column, and uses no float', () => {
    // a weight and two counters: none is a figure the admin sets
    const allowed = new Set(['fairnessWeight', 'slaPausedSeconds']);
    const figure =
      /(Usd|Usdt|Usd30d|Pct|PctSnapshot|PctOverride|Local|LocalAmount\w*|Quoted|Rate|Minutes|Seconds|BusDays|HoldDays|DurationDays|AffinityDays)$/;
    const withDefault: string[] = [];
    for (const name of MODELS) {
      for (const line of lines(schema, name)) {
        const [field = '', type = ''] = line.split(' ');
        expect(type).not.toMatch(/^Float/);
        if (
          (type.startsWith('Decimal') || figure.test(field)) &&
          !allowed.has(field) &&
          line.includes('@default')
        ) {
          withDefault.push(`${name}.${field}`);
        }
      }
    }
    expect(withDefault).toEqual([]);
  });

  it('restricts the delete of every parent', () => {
    for (const name of MODELS) {
      for (const line of lines(schema, name)) {
        if (line.includes('fields: [')) {
          expect(line).toMatch(/onDelete: Restrict/);
        }
      }
    }
  });

  it('keeps one deficit cap and no provisional-hours column (D-6: the limits last until the appeal deadline)', () => {
    expect(schema.match(/maxDeficitCapUsd/g)).toHaveLength(1);
    expect(schema).not.toMatch(/provisionalHours/);
  });
});

describe(`prisma/migrations/${TABLES}`, () => {
  it('sorts after every migration before it, and the grant and the seed follow', () => {
    const names = readdirSync(resolve(ROOT, 'prisma/migrations'), {
      withFileTypes: true,
    })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    const at = names.indexOf(TABLES);
    expect(names.slice(at, at + 3)).toEqual([TABLES, GRANTS, SEED]);
    expect(names.indexOf('20261231000000_reseller_problem_cases')).toBe(at - 1);
  });

  it('creates exactly the 16 tables and touches no other', () => {
    const created = [...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]);
    expect(created.sort()).toEqual(MODELS);
    for (const m of sqlCode.matchAll(
      /(?:ALTER TABLE|\bON|REFERENCES) "(\w+)"/g
    )) {
      expect(m[1]).toMatch(/^Remittance/);
    }
  });

  it('creates no type, grants nothing and seeds nothing', () => {
    expect(sqlCode).not.toMatch(/CREATE TYPE|ALTER TYPE|AS ENUM/i);
    expect(sqlCode).not.toMatch(/\bGRANT\b|\bREVOKE\b|money_svc/i);
    expect(sqlCode).not.toMatch(/INSERT INTO|SystemConfig/i);
  });

  it('names nothing longer than the 63 characters PostgreSQL keeps', () => {
    const names = [...sqlCode.matchAll(/"(\w+)"/g)].map((m) => m[1]!);
    expect(names.filter((name) => name.length > 63)).toEqual([]);
  });

  it('allows in every CHECK exactly the values the schema lists beside the column', () => {
    const problems: string[] = [];
    let compared = 0;
    for (const name of MODELS) {
      const checks = [
        ...sqlCode.matchAll(
          new RegExp(`ALTER TABLE "${name}"\\n  ADD CONSTRAINT[^;]*;`, 'g')
        ),
      ]
        .map((m) => m[0])
        .join('\n');
      for (const line of bodyLines(schema, name)) {
        const field = /^\s*(\w+)\s+String(\?|\[\])?/.exec(line);
        const listed = /\/\/.*?('\w+'(?: \| '\w+')+)/.exec(line);
        if (!field || !listed) continue;
        const want = [...listed[1]!.matchAll(/'(\w+)'/g)].map((m) => m[1]!);
        const allowed = new RegExp(
          `"${field[1]}" (?:IN \\(|<@ ARRAY\\[)([^)\\]]*)[)\\]]`
        ).exec(checks);
        const got = [...(allowed?.[1] ?? '').matchAll(/'(\w+)'/g)].map(
          (m) => m[1]!
        );
        compared += 1;
        if (want.sort().join() !== got.sort().join()) {
          problems.push(`${name}.${field[1]}: schema ${want}, CHECK ${got}`);
        }
      }
    }
    expect(problems).toEqual([]);
    expect(compared).toBeGreaterThanOrEqual(30);
  });

  it('leaves no status or type column without a CHECK', () => {
    const open = new Set([
      // the rails of a country live in its railRulesJson
      'RemittanceAgentRailAccount.railCode',
      'RemittancePaymentProof.railCode',
      // free vocabulary, not a state
      'RemittancePaymentProof.mimeType',
      'RemittanceProofUploadIntent.contentType',
      'RemittanceAuditLog.entityType',
    ]);
    const missing: string[] = [];
    for (const name of MODELS) {
      for (const line of lines(schema, name)) {
        const field = /^(\w+) String\??( |$)/.exec(line)?.[1] ?? '';
        if (
          /(status|State|Type|kind|decision|Outcome|Role|rail|Tier|Label|bucket|Mode|direction|purpose)$/i.test(
            field
          ) &&
          !/(displayLabelMasked|kycTierLabel)/.test(field) &&
          !open.has(`${name}.${field}`) &&
          !new RegExp(`"${field}"( IS NULL\\s+OR "${field}")? (IN|=)`).test(
            sqlCode
          )
        ) {
          missing.push(`${name}.${field}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('has the 6 unique indexes Prisma cannot express, with their predicates', () => {
    const expected: Array<[string, RegExp]> = [
      [
        'remittance_agent_topup_rail_ref_uniq',
        /"RemittanceAgentTopup" \("rail", COALESCE\("network", ''\), lower\("txHashOrProviderRef"\)\)\s+WHERE "status" <> 'REJECTED';/,
      ],
      [
        'remittance_order_one_held_per_user_idx',
        /"RemittanceOrder" \("userId"\)\s+WHERE "reserveState" = 'HELD';/,
      ],
      [
        'remittance_order_id_unique_code_idx',
        /"RemittanceOrder" \("assignedRailAccountId", "localAmountQuoted"\)\s+WHERE "localCurrency" = 'IDR' AND "reserveState" = 'HELD';/,
      ],
      [
        'remittance_proof_unique_ref_idx',
        /"RemittancePaymentProof" \("countryCode", "railCode", "referenceIdNormalized"\)\s+WHERE "isDuplicateSuspect" = false;/,
      ],
      [
        'remittance_ledger_reversal_uniq_idx',
        /"RemittanceLedgerEntry" \("reversalOfEntryId"\)\s+WHERE "reversalOfEntryId" IS NOT NULL;/,
      ],
      [
        'remittance_treasury_dedup_idx',
        /"RemittanceTreasuryLedgerEntry" \("rail", COALESCE\("network", ''\), "direction", lower\("txHashOrRef"\)\);/,
      ],
    ];
    const found = [
      ...sqlCode.matchAll(
        /CREATE UNIQUE INDEX "(remittance_\w+)"\s+ON ([^;]*;)/g
      ),
    ];
    expect(found.map((m) => m[1]).sort()).toEqual(
      expected.map(([name]) => name).sort()
    );
    for (const [name, pattern] of expected) {
      expect(found.find((m) => m[1] === name)?.[2]).toMatch(pattern);
    }
  });

  it('has the 4 guard functions and their 6 triggers', () => {
    const functions = [...sqlCode.matchAll(/CREATE FUNCTION "(\w+)"/g)];
    expect(functions.map((m) => m[1]).sort()).toEqual([
      'remittance_audit_append_only',
      'remittance_ledger_append_only',
      'remittance_order_guard',
      'remittance_topup_guard',
    ]);
    const triggers = [
      ...sqlCode.matchAll(
        /CREATE TRIGGER "(\w+)"\s+BEFORE ([A-Z ]+) ON "(\w+)"/g
      ),
    ].map((m) => `${m[1]}: ${m[2]} ON ${m[3]}`);
    expect(triggers.sort()).toEqual([
      'remittance_audit_append_only_rows: UPDATE OR DELETE ON RemittanceAuditLog',
      'remittance_audit_no_truncate: TRUNCATE ON RemittanceAuditLog',
      'remittance_ledger_append_only_rows: UPDATE OR DELETE ON RemittanceLedgerEntry',
      'remittance_ledger_no_truncate: TRUNCATE ON RemittanceLedgerEntry',
      'remittance_order_guard_rows: INSERT OR UPDATE ON RemittanceOrder',
      'remittance_topup_guard_rows: UPDATE ON RemittanceAgentTopup',
    ]);
  });
});

describe('money-service mirrors every Remittance model', () => {
  it('declares exactly the 16 models', () => {
    expect(declaredIn(moneySchema)).toEqual(MODELS);
  });

  it.each([...MODELS, 'SystemConfigHistory'])(
    '%s is the same, field for field',
    (name) => {
      expect(lines(moneySchema, name)).toEqual(lines(schema, name));
    }
  );

  it('no other schema declares a Remittance model', () => {
    for (const rel of [
      'operation-service/prisma/schema.prisma',
      'railway-gateway/prisma/schema.prisma',
      'prisma/market-data/schema.prisma',
    ]) {
      expect([rel, existsSync(resolve(ROOT, rel))]).toEqual([rel, true]);
      expect([rel, declaredIn(read(rel))]).toEqual([rel, []]);
    }
  });
});

describe('the two grant migrations and prisma/roles/roles.sql', () => {
  const grantsOf = (source: string): string[] =>
    [...code(source).matchAll(/GRANT[^;]*Remittance[^;]*;/g)]
      .map((m) => m[0].replace(/\s+/g, ' ').trim())
      .sort();
  const fromMigrations = [GRANTS, TREASURY_GRANT]
    .flatMap((name) => grantsOf(migration(name)))
    .sort();

  it('grant the same, to money_svc only', () => {
    expect(fromMigrations).toHaveLength(3);
    expect(grantsOf(read('prisma/roles/roles.sql'))).toEqual(fromMigrations);
    for (const grant of fromMigrations) {
      expect(grant).toMatch(/TO money_svc;$/);
    }
  });

  it('cover the 16 tables, and history and the treasury are only added to', () => {
    const byTable = new Map<string, string>();
    for (const grant of fromMigrations) {
      const [, privileges, tables] =
        /^GRANT ([A-Z, ]+) ON TABLE (.+) TO /.exec(grant) ?? [];
      for (const m of (tables ?? '').matchAll(/"(\w+)"/g)) {
        expect(byTable.has(m[1]!)).toBe(false);
        byTable.set(m[1]!, privileges ?? '');
      }
    }
    expect([...byTable.keys()].sort()).toEqual(MODELS);
    const addOnly = [...byTable].filter(([, p]) => p === 'SELECT, INSERT');
    expect(addOnly.map(([table]) => table).sort()).toEqual([
      'RemittanceAgentCreditReview',
      'RemittanceAuditLog',
      'RemittanceLedgerEntry',
      TREASURY,
    ]);
    for (const privileges of byTable.values()) {
      expect(privileges).toMatch(/^SELECT, INSERT(, UPDATE)?$/);
    }
  });

  it('the treasury grant comes after the Milestone 1a migrations', () => {
    expect(TREASURY_GRANT > SEED).toBe(true);
  });

  it.each([GRANTS, TREASURY_GRANT])(
    '%s is guarded for a database without the role and changes no schema',
    (name) => {
      const grant = code(migration(name));
      expect(grant).toMatch(
        /IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'money_svc'\)/
      );
      expect(grant).not.toMatch(
        /\b(CREATE|ALTER|DROP)\s|INSERT INTO|^\s*(UPDATE|DELETE)\s/m
      );
    }
  );
});

describe(`prisma/migrations/${SEED}`, () => {
  const seed = code(migration(SEED));

  it('adds the price and the duration, and leaves a row the admin set alone', () => {
    const rows = [
      ...seed.matchAll(
        /\(\s*'(cfg_\w+)',\s*'(\w+)',\s*'([^']*)',\s*'(\w+)',\s*'[^']*',\s*'(\w+)',/g
      ),
    ].map((m) => m.slice(1, 6));
    expect(rows).toEqual([
      [
        'cfg_remittance_monthly_retail_price_usd',
        'remittance_monthly_retail_price_usd',
        '20.00',
        'number',
        'remittance',
      ],
      [
        'cfg_remittance_plan_duration_days',
        'remittance_plan_duration_days',
        '30',
        'number',
        'remittance',
      ],
    ]);
    expect(seed).toMatch(/ON CONFLICT \("key"\) DO NOTHING;\s*$/);
  });

  it('never seeds the fee or the program switch, and touches no other key', () => {
    expect(seed).not.toMatch(/remittance_fee_pct|remittance_program_enabled/);
    expect(seed).not.toMatch(/reseller_|affiliate_/);
    expect(seed.match(/INSERT INTO/g)).toHaveLength(1);
  });
});

describe('the four migrations', () => {
  it.each([TABLES, GRANTS, SEED, TREASURY_GRANT])(
    '%s says NOT APPLIED, how to apply it alone, the check before it and a rollback',
    (name) => {
      const text = migration(name);
      expect(text).toMatch(/NOT APPLIED by the Executor/);
      expect(text).toContain(
        `npx prisma db execute --file prisma/migrations/${name}/migration.sql --config prisma.production.config.ts`
      );
      expect(text).toContain(
        `npx prisma migrate resolve --applied ${name} --config prisma.production.config.ts`
      );
      expect(text).toMatch(/Before applying \(read-only\)/);
      expect(text).toMatch(/expect ZERO rows/);
      expect(text).toMatch(/Rollback/);
    }
  );
});
