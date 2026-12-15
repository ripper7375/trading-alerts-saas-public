/**
 * @jest-environment node
 */
/**
 * Reseller Milestone 1: the monolith schema, the migration file and the services that must NOT
 * hold the Reseller models yet. No database: it compares files. The same migration is run on a
 * real PostgreSQL by reseller-migration.pg.spec.ts (gated).
 *
 * What it holds:
 *  - 8 Reseller models, String statuses, no PG enum, no Prisma relation to User or Subscription;
 *  - no @default on any commercial column (contract/settlement snapshots, code duration, ...);
 *  - the composite unique targets the hand-written foreign keys need;
 *  - the migration header (NOT APPLIED, rollout order, pre-check, rollback), its objects, and
 *    that it touches no existing table, grants nothing and creates no type;
 *  - money-service and operation-service declare ZERO Reseller models in M1 (design 4.1, H-01),
 *    and prisma/roles/roles.sql grants nothing on them.
 */

import { readFileSync, readdirSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '..', '..', '..');
const read = (rel: string): string =>
  readFileSync(resolve(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

const MIGRATION_NAME = '20261216000000_add_reseller_program_tables';
const schema = read('prisma/non-market-data/schema.prisma');
const sql = read(`prisma/migrations/${MIGRATION_NAME}/migration.sql`);

const MODELS = [
  'ResellerProfile',
  'ResellerContract',
  'ResellerCodeBatch',
  'ResellerCode',
  'ResellerSettlement',
  'ResellerVideoSubmission',
  'ResellerViewBonusClaim',
  'ResellerAuditLog',
] as const;

/** The text of one `model X { ... }` block. */
function modelBlock(source: string, name: string): string {
  const match = new RegExp(`\\nmodel ${name} \\{[\\s\\S]*?\\n\\}`).exec(source);
  if (!match) throw new Error(`model ${name} not found`);
  return match[0];
}

/** Field lines of a model block, without comments (// and ///). */
function fieldLines(block: string): string[] {
  return block
    .split('\n')
    .slice(2, -1)
    .map((line) => line.replace(/\/\/.*$/, '').trim())
    .filter((line) => line !== '' && !line.startsWith('@@'));
}

describe('the 8 Reseller models in prisma/non-market-data/schema.prisma', () => {
  it.each(MODELS)('declares model %s', (name) => {
    expect(schema).toMatch(new RegExp(`\\nmodel ${name} \\{`));
  });

  it('declares no other model with a Reseller prefix and no enum at all for the program', () => {
    const declared = [...schema.matchAll(/\nmodel (Reseller\w*) \{/g)].map(
      (m) => m[1]
    );
    expect(declared.sort()).toEqual([...MODELS].sort());
    expect(schema).not.toMatch(/\nenum Reseller/);
  });

  it('has no Prisma relation to User or Subscription (scalar ids only)', () => {
    for (const name of MODELS) {
      const body = modelBlock(schema, name);
      expect(body).not.toMatch(/\b(User|Subscription)\s+@relation/);
      expect(body).not.toMatch(/\bUser\??\s/);
      expect(body).not.toMatch(/\bSubscription\??\s/);
    }
    expect(modelBlock(schema, 'ResellerProfile')).toMatch(
      /userId\s+String\s+@unique/
    );
    expect(modelBlock(schema, 'ResellerCode')).toMatch(
      /redeemedByUserId\s+String\?/
    );
    expect(modelBlock(schema, 'ResellerCode')).toMatch(
      /subscriptionId\s+String\?/
    );
  });

  it('adds no column to User or Subscription', () => {
    for (const name of ['User', 'Subscription']) {
      expect(modelBlock(schema, name)).not.toMatch(/reseller/i);
    }
  });

  it('keeps every status a String (no enum-typed column)', () => {
    for (const name of MODELS) {
      for (const line of fieldLines(modelBlock(schema, name))) {
        if (/^status\b/.test(line)) expect(line).toMatch(/^status\s+String\b/);
      }
    }
  });

  it('stores every USD amount as Decimal(10,2) and no float', () => {
    for (const name of MODELS) {
      for (const line of fieldLines(modelBlock(schema, name))) {
        expect(line).not.toMatch(/\bFloat\b/);
        // fxRateToUsd is an exchange rate (Decimal(18,8)), not an amount
        const column = line.split(/\s+/)[0] ?? '';
        if (/Usd\b/.test(column) && column !== 'fxRateToUsd') {
          expect(line).toMatch(/Decimal\??\s+@db\.Decimal\(10, 2\)/);
        }
      }
    }
  });

  it('puts NO @default on a commercial column (every figure is copied in explicitly)', () => {
    const commercial: Record<string, string[]> = {
      ResellerContract: [
        'pricingMode',
        'wholesalePriceUsd',
        'retailPriceUsd',
        'codeDurationDays',
        'initialBatchSize',
        'maxUnpaidCodes',
        'pendingCodeTtlDays',
        'remittanceSlaHours',
        'viewBonusRatePer1kUsd',
        'viewBonusCapUsd',
        'viewBonusWindowDays',
        'minGeoSharePct',
        'eligibleCountries',
        'scheduleASha256',
      ],
      ResellerCode: ['durationDays', 'pendingExpiresAt'],
      ResellerSettlement: [
        'codeCount',
        'unitWholesalePriceUsd',
        'totalAmountUsd',
        'currency',
        'priceSource',
        'priceResolvedAt',
      ],
      ResellerViewBonusClaim: ['ratePer1kUsd', 'capUsd'],
    };
    for (const [model, columns] of Object.entries(commercial)) {
      const lines = fieldLines(modelBlock(schema, model));
      for (const column of columns) {
        const line = lines.find((l) => l.split(/\s+/)[0] === column);
        expect({ model, column, declared: line !== undefined }).toEqual({
          model,
          column,
          declared: true,
        });
        expect({
          model,
          column,
          hasDefault: /@default/.test(line ?? ''),
        }).toEqual({
          model,
          column,
          hasDefault: false,
        });
      }
    }
  });

  it('declares the composite unique targets the hand-written foreign keys point at', () => {
    expect(modelBlock(schema, 'ResellerContract')).toMatch(
      /@@unique\(\[id, resellerId\]\)/
    );
    expect(modelBlock(schema, 'ResellerSettlement')).toMatch(
      /@@unique\(\[id, unitWholesalePriceUsd\]\)/
    );
    expect(modelBlock(schema, 'ResellerCode')).toMatch(
      /@@unique\(\[resellerId, sequenceLabel\]\)/
    );
  });

  it('restricts deletes of parents and only SET NULLs the audit log', () => {
    for (const name of MODELS.filter((n) => n !== 'ResellerAuditLog')) {
      for (const line of fieldLines(modelBlock(schema, name))) {
        if (line.includes('@relation'))
          expect(line).toMatch(/onDelete: Restrict/);
      }
    }
    expect(modelBlock(schema, 'ResellerAuditLog')).toMatch(/onDelete: SetNull/);
  });
});

describe(`prisma/migrations/${MIGRATION_NAME}/migration.sql`, () => {
  it('sorts after the migration before it, so Prisma applies it after that one', () => {
    const names = readdirSync(resolve(ROOT, 'prisma/migrations')).filter((n) =>
      /^\d{14}_/.test(n)
    );
    expect(names).toContain(MIGRATION_NAME);
    const previous = names
      .filter((n) => n < MIGRATION_NAME)
      .sort()
      .pop();
    expect(previous).toBeDefined();
    expect(previous! >= '20261215000000').toBe(true);
    // nothing sorts before it that it has not been written after
    expect(MIGRATION_NAME > '20261215000000').toBe(true);
  });

  it('states NOT APPLIED, the rollout order, the pre-check and a rollback in its header', () => {
    const header = sql.split('\n-- CreateTable')[0] ?? '';
    expect(header).toMatch(/NOT APPLIED by the Executor/);
    expect(header).toMatch(/Rollout order: apply this migration FIRST/);
    expect(header).toMatch(/Before applying \(read-only\)/);
    expect(header).toMatch(/ZERO rows/i);
    expect(header).toMatch(/Rollback/);
    expect(header).toMatch(/RESELLER_PROGRAM_ENABLED|reseller_program_enabled/);
  });

  it('creates exactly the 8 tables and no other', () => {
    const created = [...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]);
    expect(created.sort()).toEqual([...MODELS].sort());
  });

  it('touches no existing table: every ALTER / INDEX / TRIGGER targets a Reseller table', () => {
    for (const m of sql.matchAll(/ALTER TABLE "(\w+)"/g)) {
      expect(m[1]).toMatch(/^Reseller/);
    }
    for (const m of sql.matchAll(
      /CREATE (?:UNIQUE )?INDEX "[^"]+"\s+ON "(\w+)"/g
    )) {
      expect(m[1]).toMatch(/^Reseller/);
    }
    for (const m of sql.matchAll(/CREATE TRIGGER "[^"]+"[\s\S]*?ON "(\w+)"/g)) {
      expect(m[1]).toMatch(/^Reseller/);
    }
    expect(sql).not.toMatch(
      /ALTER TABLE "(User|Subscription|UserSession|LoginHistory|SecurityAlert)"/
    );
  });

  it('creates no type, grants nothing, and seeds no SystemConfig row', () => {
    const code = sql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    expect(code).not.toMatch(/CREATE TYPE|ALTER TYPE|AS ENUM/i);
    expect(code).not.toMatch(/\bGRANT\b|\bREVOKE\b|money_svc/i);
    expect(code).not.toMatch(/INSERT INTO|SystemConfig/i);
  });

  it('has the 7 partial unique indexes with their predicates', () => {
    const expected: Array<[string, RegExp]> = [
      [
        'ResellerContract_one_active_per_reseller_idx',
        /"ResellerContract" \("resellerId"\)\s+WHERE "status" = 'ACTIVE'/,
      ],
      [
        'ResellerContract_one_scheduled_per_reseller_idx',
        /"ResellerContract" \("resellerId"\)\s+WHERE "status" = 'SCHEDULED'/,
      ],
      [
        'ResellerSettlement_method_ref_unique_idx',
        /"ResellerSettlement" \("paymentMethod", "externalTransactionRef"\)\s+WHERE "externalTransactionRef" IS NOT NULL AND "status" <> 'REJECTED'/,
      ],
      [
        'ResellerSettlement_slip_sha_unique_idx',
        /"ResellerSettlement" \("proofSlipSha256"\)\s+WHERE "proofSlipSha256" IS NOT NULL AND "status" <> 'REJECTED'/,
      ],
      [
        'ResellerViewBonusClaim_one_active_per_video_idx',
        /"ResellerViewBonusClaim" \("videoSubmissionId"\)\s+WHERE "status" <> 'REJECTED'/,
      ],
      [
        'ResellerViewBonusClaim_screenshot_sha_unique_idx',
        /"ResellerViewBonusClaim" \("screenshotSha256"\)\s+WHERE "status" <> 'REJECTED'/,
      ],
      [
        'ResellerViewBonusClaim_payout_ref_unique_idx',
        /"ResellerViewBonusClaim" \("payoutReference"\)\s+WHERE "payoutReference" IS NOT NULL/,
      ],
    ];
    for (const [name, rest] of expected) {
      expect(sql).toMatch(
        new RegExp(`CREATE UNIQUE INDEX "${name}"\\s+ON ${rest.source}`)
      );
    }
  });

  it('has the two composite foreign keys', () => {
    expect(sql).toMatch(
      /"ResellerCode_contract_reseller_fk"\s+FOREIGN KEY \("contractId", "resellerId"\)\s+REFERENCES "ResellerContract" \("id", "resellerId"\)\s+ON DELETE RESTRICT/
    );
    expect(sql).toMatch(
      /"ResellerCode_settlement_price_fk"\s+FOREIGN KEY \("settlementId", "settledWholesalePriceUsd"\)\s+REFERENCES "ResellerSettlement" \("id", "unitWholesalePriceUsd"\)\s+ON DELETE RESTRICT/
    );
  });

  it('has the named CHECK constraints of design 4.4', () => {
    const checks = [
      'ResellerProfile_status_chk',
      'ResellerProfile_handle_chk',
      'ResellerContract_status_chk',
      'ResellerContract_pricing_mode_chk',
      'ResellerContract_end_after_start_chk',
      'ResellerContract_prices_chk',
      'ResellerContract_bounds_chk',
      'ResellerContract_active_signed_chk',
      'ResellerContract_termination_notice_chk',
      'ResellerContract_convenience_notice_chk',
      'ResellerContract_breach_reason_chk',
      'ResellerCode_status_chk',
      'ResellerCode_duration_chk',
      'ResellerCode_format_chk',
      'ResellerCode_active_requires_settlement_chk',
      'ResellerCode_redeemed_fields_chk',
      'ResellerSettlement_status_chk',
      'ResellerSettlement_method_chk',
      'ResellerSettlement_positive_totals_chk',
      'ResellerSettlement_confirmed_reconciled_chk',
      'ResellerSettlement_override_chk',
      'ResellerVideoSubmission_status_chk',
      'ResellerVideoSubmission_published_approved_chk',
      'ResellerViewBonusClaim_status_chk',
      'ResellerViewBonusClaim_cap_chk',
      'ResellerViewBonusClaim_paid_chk',
    ];
    for (const name of checks) expect(sql).toContain(`CONSTRAINT "${name}"`);
    expect(sql).toMatch(/"pricingMode" = 'CONTRACT_LOCKED'/);
    expect(sql).toMatch(/\^DAVIN-\[A-Z0-9\]\{2,12\}-\[2-9A-HJKMNP-Z\]\{10\}\$/);
    expect(sql).toMatch(/"terminationNoticeAt" \+ INTERVAL '7 days'/);
    expect(sql).toMatch(/"amountReceivedUsd" >= "totalAmountUsd"/);
  });

  it('has the four guard functions and their five triggers', () => {
    for (const fn of [
      'reseller_audit_append_only',
      'reseller_contract_guard',
      'reseller_settlement_guard',
      'reseller_code_guard',
    ]) {
      expect(sql).toMatch(
        new RegExp(`CREATE FUNCTION "${fn}"\\(\\) RETURNS trigger`)
      );
    }
    expect(sql).toMatch(
      /CREATE TRIGGER "reseller_audit_append_only_rows"\s+BEFORE UPDATE OR DELETE ON "ResellerAuditLog"/
    );
    expect(sql).toMatch(
      /CREATE TRIGGER "reseller_audit_no_truncate"\s+BEFORE TRUNCATE ON "ResellerAuditLog"\s+FOR EACH STATEMENT/
    );
    expect(sql).toMatch(
      /CREATE TRIGGER "reseller_contract_guard_rows"\s+BEFORE UPDATE ON "ResellerContract"/
    );
    expect(sql).toMatch(
      /CREATE TRIGGER "reseller_settlement_guard_rows"\s+BEFORE UPDATE ON "ResellerSettlement"/
    );
    expect(sql).toMatch(
      /CREATE TRIGGER "reseller_code_guard_rows"\s+BEFORE INSERT OR UPDATE ON "ResellerCode"/
    );
    expect(sql).toMatch(
      /cannot unlock to ACTIVE without a CONFIRMED matching ResellerSettlement/
    );
    expect(sql).toMatch(/ERRCODE = 'restrict_violation'/);
  });

  it('lets the audit trigger through only the ON DELETE SET NULL of resellerId', () => {
    expect(sql).toMatch(
      /\(to_jsonb\(NEW\) - 'resellerId'\) = \(to_jsonb\(OLD\) - 'resellerId'\)/
    );
  });
});

describe('Milestone 1 keeps the Reseller models out of the other services', () => {
  it('money-service mirrors NO Reseller model yet (first mirror is Milestone 3)', () => {
    expect(read('money-service/prisma/schema.prisma')).not.toMatch(/Reseller/);
  });

  it('operation-service declares NO Reseller model (it never gets one)', () => {
    expect(read('operation-service/prisma/schema.prisma')).not.toMatch(
      /Reseller/
    );
  });

  it('prisma/roles/roles.sql grants nothing on a Reseller table yet (grants ship with the milestone that needs them)', () => {
    expect(read('prisma/roles/roles.sql')).not.toMatch(/Reseller/);
  });

  it('railway-gateway and the market-data schema know nothing of the program', () => {
    expect(read('prisma/market-data/schema.prisma')).not.toMatch(/Reseller/);
    expect(read('railway-gateway/prisma/schema.prisma')).not.toMatch(
      /Reseller/
    );
  });
});
