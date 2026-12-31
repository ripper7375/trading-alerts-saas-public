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
 *  - operation-service declares ZERO Reseller models; money-service mirrors only the Milestone 3 + 4
 *    subset (design 4.1, H-01: six models, never the video or batch table) and prisma/roles/roles.sql
 *    grants only the least-privilege M3 + M4 set.
 */

import { existsSync, readFileSync, readdirSync } from 'fs';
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

const APPLICATION_MODELS = ['ResellerApplication', 'ResellerApplicationUpload'];
// Milestone 6d: the public directory opt-in (1:1 with ResellerProfile), monolith-only.
const PUBLIC_LISTING_MODEL = 'ResellerPublicListing';
// View Bonus v2 M2: upload intents and AI reviews of screen recordings, monolith-only.
const EVIDENCE_MODELS = [
  'ResellerBonusEvidenceUpload',
  'ResellerBonusAiReview',
];
// View Bonus v2 M3: the OAuth connection (holds an encrypted refresh token), monolith-only.
const PLATFORM_CONNECTION_MODEL = 'ResellerPlatformConnection';
// View Bonus v2 M4: the monthly Wise payout tables (mirrored into money-service, unlike the above).
const PAYOUT_MODELS = [
  'ResellerWiseRecipient',
  'ResellerPayoutBatch',
  'ResellerPayoutItem',
  'ResellerWiseTransfer',
] as const;

// Claim on redeem (Stage 1): buyers' reports of suspect codes, monolith-only.
const CODE_REPORT_MODEL = 'ResellerCodeReport';
// Ratings and reviews (Stage 2), monolith-only.
const REVIEW_MODELS = ['ResellerReview', 'ResellerCodeAttempt'];
// Problem cases (payment slip, appeal, DavinTrade replacement code), monolith-only.
const PROBLEM_CASE_MODEL = 'ResellerProblemCase';

describe('the 8 Reseller models in prisma/non-market-data/schema.prisma', () => {
  it.each(MODELS)('declares model %s', (name) => {
    expect(schema).toMatch(new RegExp(`\\nmodel ${name} \\{`));
  });

  it('declares no other model with a Reseller prefix and no enum at all for the program', () => {
    const declared = [...schema.matchAll(/\nmodel (Reseller\w*) \{/g)].map(
      (m) => m[1]
    );
    // Milestone 6c: the application tables are monolith-only (no grant, no mirror).
    // View Bonus v2 M2: so are the evidence upload and AI review tables.
    expect(declared.sort()).toEqual(
      [
        ...MODELS,
        ...APPLICATION_MODELS,
        PUBLIC_LISTING_MODEL,
        ...EVIDENCE_MODELS,
        PLATFORM_CONNECTION_MODEL,
        ...PAYOUT_MODELS,
        CODE_REPORT_MODEL,
        ...REVIEW_MODELS,
        PROBLEM_CASE_MODEL,
      ].sort()
    );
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
        // View Bonus v2 terms (M1)
        'allowedPlatforms',
        'bonusGeoMode',
        'bonusGeoPlatforms',
        'viewBonusGraceDays',
        'maxBonusVideosPerContract',
        'bonusPayoutTerms',
        'bonusEvidenceMode',
        'bonusMinPayoutUsd',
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
      ResellerViewBonusClaim: ['ratePer1kUsd', 'capUsd', 'bonusGeoMode'],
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

describe('the other services keep the Reseller models out (or hold only the Milestone 3 subset)', () => {
  it('operation-service declares NO Reseller model (it never gets one)', () => {
    expect(read('operation-service/prisma/schema.prisma')).not.toMatch(
      /Reseller/
    );
  });

  it('railway-gateway and the market-data schema know nothing of the program', () => {
    expect(read('prisma/market-data/schema.prisma')).not.toMatch(/Reseller/);
    expect(read('railway-gateway/prisma/schema.prisma')).not.toMatch(
      /Reseller/
    );
  });
});

// ─── Milestones 3 + 4: the money-service mirror subset (design 4.1, H-01) ───────────────────────

const moneySchema = read('money-service/prisma/schema.prisma');

/** Field name -> normalized line (comments stripped, spaces collapsed), relation lines included. */
function fieldMap(block: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of fieldLines(block)) {
    const normalized = line.replace(/\s+/g, ' ');
    map.set(normalized.split(' ')[0] ?? '', normalized);
  }
  return map;
}

/** Block-level attribute lines (@@unique / @@index), comments stripped. */
function blockAttributes(block: string): string[] {
  return block
    .split('\n')
    .map((line) =>
      line
        .replace(/\/\/.*$/, '')
        .trim()
        .replace(/\s+/g, ' ')
    )
    .filter((line) => line.startsWith('@@'))
    .sort();
}

/**
 * What the mirror drops, by model: the fields NOT in money-service. The relations point at models
 * that are not mirrored (zero dangling relations); ResellerProfile is a narrow scalar subset.
 */
const M3_MIRRORED = [
  'ResellerProfile',
  'ResellerContract',
  'ResellerCode',
  'ResellerSettlement',
  'ResellerViewBonusClaim',
  'ResellerAuditLog',
  ...PAYOUT_MODELS,
] as const;

/** Never mirrored: the video table holds the encrypted Spark / Partnership Ads codes. */
const M3_NOT_MIRRORED = [
  'ResellerCodeBatch',
  'ResellerVideoSubmission',
  'ResellerBonusEvidenceUpload',
  'ResellerBonusAiReview',
  'ResellerPlatformConnection',
] as const;

const M3_DROPPED_FIELDS: Record<(typeof M3_MIRRORED)[number], string[]> = {
  ResellerProfile: [
    'nextCodeSequence',
    'fullLegalName',
    'entityName',
    'country',
    'primaryChannelUrl',
    'primaryPlatform',
    'contactEmail',
    'messagingChannel',
    'messagingHandle',
    'utmUrl',
    'taxIdEncrypted',
    'taxDocKey',
    'complianceStrikes',
    'suspendedAt',
    'suspensionReason',
    'notes',
    'createdBy',
    'createdAt',
    'updatedAt',
    // relations to models that are not mirrored
    'batches',
    'videoSubmissions',
    // Milestone 6d: the back-relation to the monolith-only public-directory row (no column)
    'publicListing',
    // View Bonus v2 M3: back-relation to the monolith-only OAuth connections (no column)
    'platformConnections',
    // Claim on redeem: the admin's raised ceiling, read only by the monolith
    'raisedUnpaidCap',
    // Ratings and reviews: the rating totals, written and read only by the monolith
    'ratingCount',
    'ratingSum',
    'ratingRank',
  ],
  ResellerContract: ['batches', 'videoSubmissions'],
  // Claim on redeem: the buyer's registration, written and read only by the monolith
  ResellerCode: [
    'batch',
    'claimedByUserId',
    'claimedAt',
    'claimedCountry',
    'claimBlockedNotifiedAt',
    'claimClosedNotifiedAt',
  ],
  ResellerSettlement: [],
  // relations to unmirrored models (`videoSubmissionId` stays a plain scalar) and the M2
  // evidence columns money-service never reads
  ResellerViewBonusClaim: [
    'videoSubmission',
    'evidenceType',
    'evidenceMime',
    'evidenceBytes',
    'aiReview',
  ],
  ResellerAuditLog: [],
  ResellerWiseRecipient: [],
  ResellerPayoutBatch: [],
  ResellerPayoutItem: [],
  ResellerWiseTransfer: [],
};

describe('Milestones 3 + 4: the money-service mirror subset', () => {
  it('declares exactly the mirrored models and neither the video nor the batch table', () => {
    const declared = [...moneySchema.matchAll(/\nmodel (Reseller\w*) \{/g)].map(
      (m) => m[1]
    );
    expect(declared.sort()).toEqual([...M3_MIRRORED].sort());
    for (const name of M3_NOT_MIRRORED) {
      expect(moneySchema).not.toMatch(new RegExp(`\\bmodel ${name}\\b`));
      expect(moneySchema).not.toMatch(
        new RegExp(`\\b${name}\\b\\s*(\\[\\]|\\?|\\s@relation)`)
      );
    }
    expect(moneySchema).not.toMatch(/\nenum Reseller/);
  });

  it.each(M3_MIRRORED)(
    '%s: every field line is identical to the root line, and the dropped list is exact',
    (name) => {
      const root = fieldMap(modelBlock(schema, name));
      const mirror = fieldMap(modelBlock(moneySchema, name));

      // every mirrored field exists in the root model with the same text
      for (const [field, line] of mirror) {
        expect({ name, field, line: root.get(field) }).toEqual({
          name,
          field,
          line,
        });
      }
      // the fields the root has and the mirror lacks are exactly the dropped list
      const missing = [...root.keys()].filter((field) => !mirror.has(field));
      expect(missing.sort()).toEqual([...M3_DROPPED_FIELDS[name]].sort());
    }
  );

  it.each(M3_MIRRORED.filter((n) => n !== 'ResellerProfile'))(
    '%s: the block attributes (@@unique, @@index) are identical',
    (name) => {
      // an index over a column the mirror drops cannot exist there
      const dropped = M3_DROPPED_FIELDS[name];
      expect(blockAttributes(modelBlock(moneySchema, name))).toEqual(
        blockAttributes(modelBlock(schema, name)).filter(
          (attribute) =>
            !dropped.some((field) =>
              new RegExp(`[\\[ ,]${field}[\\],( ]`).test(attribute)
            )
        )
      );
    }
  );

  it('mirrors taxDocStatus on ResellerProfile with the same default as the root (the W-8BEN gate reads it)', () => {
    const root = fieldMap(modelBlock(schema, 'ResellerProfile')).get(
      'taxDocStatus'
    );
    const mirror = fieldMap(modelBlock(moneySchema, 'ResellerProfile')).get(
      'taxDocStatus'
    );
    expect(mirror).toBe('taxDocStatus String @default("PENDING")');
    expect(mirror).toBe(root);
  });

  it('mirrors bonusClaims on ResellerProfile and ResellerContract', () => {
    for (const name of ['ResellerProfile', 'ResellerContract']) {
      expect(fieldMap(modelBlock(moneySchema, name)).get('bonusClaims')).toBe(
        'bonusClaims ResellerViewBonusClaim[]'
      );
    }
  });

  it('keeps ResellerViewBonusClaim.videoSubmissionId a plain scalar with no relation to the video table', () => {
    const claim = modelBlock(moneySchema, 'ResellerViewBonusClaim');
    expect(fieldMap(claim).get('videoSubmissionId')).toBe(
      'videoSubmissionId String'
    );
    expect(claim).not.toMatch(/ResellerVideoSubmission/);
    expect(claim).not.toMatch(/videoSubmission\s+\w+\s+@relation/);
    const withoutComments = moneySchema
      .split('\n')
      .map((line) => line.replace(/\/\/.*$/, ''))
      .join('\n');
    expect(withoutComments).not.toMatch(/ResellerVideoSubmission/);
  });

  it('declares the same indexes on ResellerViewBonusClaim as the root (the partial uniques live in the migration)', () => {
    expect(
      blockAttributes(modelBlock(moneySchema, 'ResellerViewBonusClaim'))
    ).toEqual(
      [
        '@@index([payoutItemId])',
        '@@index([resellerId, status])',
        '@@index([status, payoutDueAt])',
      ].sort()
    );
    expect(
      blockAttributes(modelBlock(schema, 'ResellerViewBonusClaim'))
    ).toEqual(
      blockAttributes(modelBlock(moneySchema, 'ResellerViewBonusClaim'))
    );
    for (const index of [
      'ResellerViewBonusClaim_one_active_per_video_idx',
      'ResellerViewBonusClaim_screenshot_sha_unique_idx',
      'ResellerViewBonusClaim_payout_ref_unique_idx',
    ]) {
      expect(sql).toContain(`CREATE UNIQUE INDEX "${index}"`);
    }
    for (const check of [
      'ResellerViewBonusClaim_cap_chk',
      'ResellerViewBonusClaim_paid_chk',
      'ResellerVideoSubmission_published_approved_chk',
    ]) {
      expect(sql).toContain(`CONSTRAINT "${check}"`);
    }
  });

  it('has no relation field pointing at a model money-service does not declare', () => {
    const declaredModels = new Set(
      [...moneySchema.matchAll(/\nmodel (\w+) \{/g)].map((m) => m[1])
    );
    for (const name of M3_MIRRORED) {
      for (const line of fieldLines(modelBlock(moneySchema, name))) {
        const type = /^\w+\s+(\w+)/.exec(line)?.[1] ?? '';
        if (/^Reseller\w+$/.test(type)) {
          expect({ name, type, declared: declaredModels.has(type) }).toEqual({
            name,
            type,
            declared: true,
          });
        }
      }
    }
  });

  it('keeps every Prisma relation on a Reseller model inside the subset (no User / Subscription)', () => {
    for (const name of M3_MIRRORED) {
      const body = modelBlock(moneySchema, name);
      expect(body).not.toMatch(/\b(User|Subscription)\s+@relation/);
    }
  });
});

describe('Milestones 3 + 4 + 5: the money_svc grants (migrations and roles.sql agree, never GRANT ALL)', () => {
  const GRANT_MIGRATION = '20261216010000_grant_money_svc_reseller_m3';
  const GRANT_MIGRATION_M4 = '20261216030000_grant_money_svc_reseller_m4';
  const GRANT_MIGRATION_M5 = '20261216040000_grant_money_svc_reseller_m5';
  const grantSql = read(`prisma/migrations/${GRANT_MIGRATION}/migration.sql`);
  const grantSqlM4 = read(
    `prisma/migrations/${GRANT_MIGRATION_M4}/migration.sql`
  );
  const grantSqlM5 = read(
    `prisma/migrations/${GRANT_MIGRATION_M5}/migration.sql`
  );
  const roles = read('prisma/roles/roles.sql');
  const GRANT_MIGRATION_PAYOUT =
    '20261222040000_grant_money_svc_reseller_view_bonus_m4';
  const grantSqlPayout = read(
    `prisma/migrations/${GRANT_MIGRATION_PAYOUT}/migration.sql`
  );

  /** Normalized GRANT statements that mention a Reseller table. */
  function resellerGrants(source: string): string[] {
    const code = source
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    return [...code.matchAll(/GRANT[^;]*Reseller[^;]*;/g)]
      .map((m) => m[0].replace(/\s+/g, ' ').trim())
      .sort();
  }

  const EXPECTED_M3 = [
    'GRANT SELECT ON TABLE "ResellerProfile" TO money_svc;',
    'GRANT SELECT, UPDATE ON TABLE "ResellerContract", "ResellerCode" TO money_svc;',
    'GRANT SELECT, UPDATE ON TABLE "ResellerSettlement" TO money_svc;',
    'GRANT SELECT, INSERT ON TABLE "ResellerAuditLog" TO money_svc;',
  ].sort();
  const EXPECTED_M4 = [
    'GRANT SELECT, UPDATE ON TABLE "ResellerViewBonusClaim" TO money_svc;',
  ];
  const EXPECTED_M5 = [
    'GRANT INSERT ON TABLE "ResellerSettlement" TO money_svc;',
  ];
  // roles.sql states the effective privileges, so M3's SELECT, UPDATE and M5's INSERT on the
  // settlement table read as one statement there.
  // 2026-12-21 hardening: one COLUMN grant for the Step-Up payout-wallet endpoint
  // (migration 20261221010000_grant_money_svc_reseller_payout_wallet)
  const EXPECTED_PAYOUT_WALLET = [
    'GRANT UPDATE ("payoutWalletTrc20") ON TABLE "ResellerProfile" TO money_svc;',
  ];
  const EXPECTED = [
    'GRANT SELECT ON TABLE "ResellerProfile" TO money_svc;',
    ...EXPECTED_PAYOUT_WALLET,
    'GRANT SELECT, UPDATE ON TABLE "ResellerContract", "ResellerCode" TO money_svc;',
    'GRANT SELECT, INSERT, UPDATE ON TABLE "ResellerSettlement" TO money_svc;',
    'GRANT SELECT, INSERT ON TABLE "ResellerAuditLog" TO money_svc;',
    ...EXPECTED_M4,
    'GRANT SELECT, INSERT, UPDATE ON TABLE "ResellerWiseRecipient", "ResellerPayoutBatch", "ResellerPayoutItem", "ResellerWiseTransfer" TO money_svc;',
  ].sort();

  it('View Bonus v2 M4 grants exactly one statement on the four payout tables, guarded, with a rollback', () => {
    expect(resellerGrants(grantSqlPayout)).toEqual([
      'GRANT SELECT, INSERT, UPDATE ON TABLE "ResellerWiseRecipient", "ResellerPayoutBatch", "ResellerPayoutItem", "ResellerWiseTransfer" TO money_svc;',
    ]);
    expect(grantSqlPayout).toMatch(
      /IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'money_svc'\)/
    );
    expect(grantSqlPayout).toMatch(/NOT APPLIED by the Executor/);
    expect(grantSqlPayout).toMatch(/Rollback/);
    const code = grantSqlPayout
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    expect(code).not.toMatch(
      /\b(CREATE|ALTER|DROP|REVOKE|DELETE|TRUNCATE|ALL)\b/
    );
    expect(code).not.toMatch(
      /ResellerVideoSubmission|ResellerBonusAiReview|ResellerPlatformConnection/
    );
  });

  it('keeps every relation of the payout tables and the claim link ON DELETE RESTRICT', () => {
    for (const name of PAYOUT_MODELS) {
      for (const line of fieldLines(modelBlock(schema, name))) {
        if (line.includes('@relation')) {
          expect(line).toContain('onDelete: Restrict');
        }
      }
    }
    expect(
      fieldMap(modelBlock(schema, 'ResellerViewBonusClaim')).get('payoutItem')
    ).toContain('onDelete: Restrict');
  });

  it('sorts after the Milestone 1 migration, and M4 sorts after M3 and the audit-IP retention migration', () => {
    expect(GRANT_MIGRATION > MIGRATION_NAME).toBe(true);
    expect(GRANT_MIGRATION > '20261216000000').toBe(true);
    expect(GRANT_MIGRATION_M4 > GRANT_MIGRATION).toBe(true);
    expect(
      GRANT_MIGRATION_M4 > '20261216020000_reseller_audit_ip_retention'
    ).toBe(true);
    expect(GRANT_MIGRATION_M5 > GRANT_MIGRATION_M4).toBe(true);
  });

  it('M3 grants exactly its four statements; M4 grants exactly one statement on the claim table', () => {
    expect(resellerGrants(grantSql)).toEqual(EXPECTED_M3);
    expect(resellerGrants(grantSqlM4)).toEqual(EXPECTED_M4);
  });

  it('M5 grants exactly one statement: INSERT on the settlement table, and nothing else', () => {
    expect(resellerGrants(grantSqlM5)).toEqual(EXPECTED_M5);
    const code = grantSqlM5
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    expect(code.match(/\bGRANT\b/g)).toHaveLength(1);
    expect(code).not.toMatch(/ResellerCodeBatch|ResellerVideoSubmission/);
    expect(code).not.toMatch(
      /\b(CREATE|ALTER|DROP|REVOKE|DELETE|TRUNCATE|UPDATE|SELECT)\b(?! 1 FROM pg_roles)/
    );
    expect(grantSqlM5).toMatch(
      /REVOKE INSERT ON TABLE "ResellerSettlement" FROM money_svc/
    );
  });

  it('the M4 migration contains no statement but the one guarded GRANT', () => {
    const code = grantSqlM4
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    expect(code.match(/\bGRANT\b/g)).toHaveLength(1);
    expect(code).not.toMatch(/ResellerCodeBatch|ResellerVideoSubmission/);
    expect(code).not.toMatch(
      /\b(CREATE|ALTER|DROP|REVOKE|INSERT|DELETE|TRUNCATE)\b/
    );
  });

  it('repeats exactly the same grants in roles.sql, after the REVOKE', () => {
    expect(resellerGrants(roles)).toEqual(EXPECTED);
    expect(
      roles.indexOf('GRANT SELECT ON TABLE "ResellerProfile"')
    ).toBeGreaterThan(
      roles.indexOf(
        'REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM money_svc;'
      )
    );
  });

  it('never grants ALL, DELETE, TRUNCATE, or a table money-service does not use', () => {
    for (const source of [grantSql, grantSqlM4, grantSqlM5, roles]) {
      const grants = resellerGrants(source).join('\n');
      expect(grants).not.toMatch(/ALL|DELETE|TRUNCATE|REFERENCES|TRIGGER/);
      // the video table holds the encrypted Spark / Partnership codes: money_svc never sees it
      expect(grants).not.toMatch(/ResellerCodeBatch|ResellerVideoSubmission/);
    }
    // codes, contracts and claims are never INSERTed by money-service; the settlement INSERT is
    // the Milestone 5 grant (and the roles.sql line that mirrors it) and nowhere else
    for (const source of [grantSql, grantSqlM4, grantSqlM5, roles]) {
      expect(resellerGrants(source).join('\n')).not.toMatch(
        /INSERT ON TABLE "ResellerCode"|INSERT[^;]*"ResellerContract"|INSERT[^;]*"ResellerViewBonusClaim"/
      );
    }
    for (const source of [grantSql, grantSqlM4]) {
      expect(resellerGrants(source).join('\n')).not.toMatch(
        /INSERT[^;]*"ResellerSettlement"/
      );
    }
  });

  it('is guarded by a pg_roles check, states NOT APPLIED and a rollback, and changes no schema', () => {
    expect(grantSql).toMatch(
      /IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'money_svc'\)/
    );
    for (const source of [grantSql, grantSqlM4, grantSqlM5]) {
      expect(source).toMatch(
        /IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'money_svc'\)/
      );
      expect(source).toMatch(/NOT APPLIED by the Executor/);
      expect(source).toMatch(/Rollback/);
    }
    expect(grantSqlM4).toMatch(
      /REVOKE ALL PRIVILEGES ON TABLE "ResellerViewBonusClaim" FROM money_svc/
    );
    const code = grantSql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    expect(code).not.toMatch(
      /\b(CREATE|ALTER|DROP)\s|INSERT INTO|^\s*(UPDATE|DELETE)\s/m
    );
  });
});

// ─── Milestone 6a: USDT/TRC-20, the THB value and the activation batch ───────────────────────────

describe('Milestone 6a: the additive migration', () => {
  const M6A = '20261220000000_reseller_m6a_usdt_cutoff';
  const full = read(`prisma/migrations/${M6A}/migration.sql`);
  const code = full
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  const ADDED: Record<string, string[]> = {
    ResellerProfile: ['registeredTronWallet', 'payoutWalletTrc20'],
    ResellerSettlement: [
      'cryptoNetwork',
      'txSourceAddress',
      'valueThb',
      'cutoffBatchDate',
    ],
  };

  it('sorts after every other migration and states NOT APPLIED, the order and a rollback', () => {
    const names = readdirSync(resolve(ROOT, 'prisma/migrations'))
      .filter((n) => /^\d{14}_/.test(n))
      .sort();
    expect(names.indexOf(M6A)).toBeGreaterThan(
      names.indexOf('20261216040000_grant_money_svc_reseller_m5')
    );
    expect(full).toMatch(/NOT APPLIED by the Executor/);
    expect(full).toMatch(/apply this migration BEFORE deploying/);
    expect(full).toMatch(/Rollback/);
  });

  it('adds exactly the six nullable columns, with no default and no grant', () => {
    const added = [...code.matchAll(/ADD COLUMN "(\w+)" ([^,;]+(?:,\d\))?)/g)];
    expect(added.map((m) => m[1]).sort()).toEqual(
      Object.values(ADDED).flat().sort()
    );
    for (const match of added) {
      expect(match[2]).not.toMatch(/NOT NULL|DEFAULT/);
    }
    expect(code).not.toMatch(/\bGRANT\b|\bREVOKE\b|money_svc/);
    expect(code).not.toMatch(
      /DROP COLUMN|DROP TABLE|ALTER COLUMN|UPDATE |DELETE |INSERT /
    );
  });

  it('keeps every money column at Decimal(10,2); only the THB value is wider', () => {
    expect(
      [...code.matchAll(/DECIMAL\((\d+),(\d+)\)/g)].map((m) => m[0])
    ).toEqual(['DECIMAL(12,2)']);
    expect(modelBlock(schema, 'ResellerSettlement')).toMatch(
      /valueThb\s+Decimal\?\s+@db\.Decimal\(12, 2\)/
    );
  });

  it('replaces only the method CHECK, adding USDT_TRC20', () => {
    expect(
      [...code.matchAll(/DROP CONSTRAINT "(\w+)"/g)].map((m) => m[1])
    ).toEqual(['ResellerSettlement_method_chk']);
    expect(code).toMatch(
      /ADD CONSTRAINT "ResellerSettlement_method_chk"\s+CHECK \("paymentMethod" IN \('SKRILL', 'WISE', 'STRIPE_CHECKOUT', 'USDT_TRC20'\)\)/
    );
  });

  it('holds the stored wallets to the TRON form the application checks', () => {
    for (const column of ADDED['ResellerProfile']!) {
      expect(code).toContain(`"${column}" ~ '^T[1-9A-HJ-NP-Za-km-z]{33}$'`);
    }
  });

  it('mirrors the added columns in money-service', () => {
    for (const [model, columns] of Object.entries(ADDED)) {
      const root = fieldMap(modelBlock(schema, model));
      const mirror = fieldMap(modelBlock(moneySchema, model));
      for (const column of columns) {
        expect(root.get(column)).toBeDefined();
        expect(mirror.get(column)).toBe(root.get(column));
      }
    }
  });
});

describe('the Milestone 6c application tables stay inside the monolith', () => {
  it.each([
    'money-service/prisma/schema.prisma',
    'operation-service/prisma/schema.prisma',
    'prisma/roles/roles.sql',
  ])('%s does not mention them', (file) => {
    if (!existsSync(resolve(ROOT, file))) return;
    expect(read(file)).not.toContain('ResellerApplication');
  });

  it('the migration creates the two tables, grants nothing and alters no existing table', () => {
    const migration = read(
      'prisma/migrations/20261221000000_reseller_m6c_applications/migration.sql'
    ).replace(/--.*$/gm, '');
    expect(
      [...migration.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])
    ).toEqual(APPLICATION_MODELS);
    expect(
      [...migration.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1])
    ).toEqual(APPLICATION_MODELS);
    expect(migration).not.toMatch(/\b(GRANT|REVOKE|DROP|TRUNCATE|DELETE)\b/);
  });
});

describe('the Milestone 6d public listing table stays inside the monolith', () => {
  const MIGRATION =
    'prisma/migrations/20261221020000_reseller_m6d_public_listing/migration.sql';

  it.each([
    'money-service/prisma/schema.prisma',
    'operation-service/prisma/schema.prisma',
    'prisma/roles/roles.sql',
  ])('%s does not mention it', (file) => {
    if (!existsSync(resolve(ROOT, file))) return;
    expect(read(file)).not.toContain('ResellerPublicListing');
  });

  it('adds no column to ResellerProfile: only the back-relation field, which money-service drops', () => {
    const block = modelBlock(schema, 'ResellerProfile');
    const relation = fieldLines(block).filter((line) =>
      line.startsWith('publicListing ')
    );
    expect(relation).toEqual(['publicListing ResellerPublicListing?']);
    expect(modelBlock(moneySchema, 'ResellerProfile')).not.toContain(
      'publicListing'
    );
    expect(modelBlock(moneySchema, 'ResellerProfile')).not.toContain(
      'isPublished'
    );
  });

  it('the model is 1:1 with ResellerProfile and cascades, with no score, KYC or payout column', () => {
    const block = modelBlock(schema, 'ResellerPublicListing');
    expect(block).toMatch(/resellerId\s+String\s+@unique/);
    expect(block).toMatch(/onDelete: Cascade/);
    expect(block).toMatch(/isPublished\s+Boolean\s+@default\(false\)/);
    const fields = fieldLines(block).map((line) => line.split(/\s+/)[0]);
    expect(fields.sort()).toEqual(
      [
        'createdAt',
        'consentedAt',
        'displayName',
        'id',
        'isPublished',
        'publicContactChannel',
        'publicContactHandle',
        'reseller',
        'resellerId',
        'updatedAt',
        'updatedBy',
      ].sort()
    );
    expect(block).not.toMatch(
      /validation|fullLegalName|contactEmail|payout|taxId|personalInfo|suspension|notes|score/i
    );
  });

  it('the migration creates the one table, grants nothing and alters only it (FK, CHECKs)', () => {
    const migration = read(MIGRATION).replace(/--.*$/gm, '');
    expect(
      [...migration.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])
    ).toEqual([PUBLIC_LISTING_MODEL]);
    expect(
      [...migration.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1])
    ).toEqual([PUBLIC_LISTING_MODEL, PUBLIC_LISTING_MODEL]);
    expect(migration).not.toMatch(
      /\b(GRANT|REVOKE|DROP|TRUNCATE|DELETE\s+FROM|INSERT|UPDATE\s+")/
    );
    expect(migration).toContain('ON DELETE CASCADE');
    expect(migration).toContain('"ResellerPublicListing_consent_chk"');
    expect(migration).toContain(
      `"publicContactChannel" IN ('LINE', 'TELEGRAM', 'WHATSAPP', 'ZALO', 'MESSENGER')`
    );
  });

  it('the migration is NOT APPLIED by the Executor and says how to roll back', () => {
    const migration = read(MIGRATION);
    expect(migration).toContain('NOT APPLIED by the Executor');
    expect(migration).toContain('DROP TABLE "ResellerPublicListing"');
  });
});

// ─── View Bonus v2 M1: per-contract bonus terms, the geo stamp and the one-post lock ─────────────

describe('View Bonus v2 M1: the migration', () => {
  const M1V2 = '20261222000000_reseller_view_bonus_v2_m1';
  const full = read(`prisma/migrations/${M1V2}/migration.sql`);
  const code = full
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  const CONTRACT_TERMS = [
    'allowedPlatforms',
    'bonusGeoMode',
    'bonusGeoPlatforms',
    'viewBonusGraceDays',
    'maxBonusVideosPerContract',
    'bonusPayoutTerms',
    'bonusEvidenceMode',
    'bonusMinPayoutUsd',
  ];

  it('sorts after the reseller migrations before it and says NOT APPLIED, the order and a rollback', () => {
    expect(M1V2 > '20261221020000_reseller_m6d_public_listing').toBe(true);
    expect(full).toMatch(/NOT APPLIED by the Executor/);
    expect(full).toMatch(/Rollout order: apply this migration FIRST/);
    expect(full).toMatch(/Rollback/);
  });

  it('adds exactly the ten columns, grants nothing and creates no table or type', () => {
    expect(
      [...code.matchAll(/ADD COLUMN "(\w+)"/g)].map((m) => m[1]).sort()
    ).toEqual([...CONTRACT_TERMS, 'bonusGeoMode', 'canonicalPostId'].sort());
    expect(code).not.toMatch(/\bGRANT\b|\bREVOKE\b|money_svc/);
    expect(code).not.toMatch(/CREATE TABLE|CREATE TYPE|DROP COLUMN|DROP TABLE/);
    expect(code).not.toMatch(/^\s*(UPDATE|DELETE|INSERT)\b/m);
  });

  it('drops every fill-in DEFAULT it adds, so no term has a database default', () => {
    const withDefault = [
      ...code.matchAll(
        /ADD COLUMN "(\w+)" [^,;]*?(?:,\d\))?[^,;]*?\bDEFAULT\b/g
      ),
    ].map((m) => m[1]);
    const dropped = [
      ...code.matchAll(/ALTER COLUMN "(\w+)" DROP DEFAULT/g),
    ].map((m) => m[1]);
    expect(dropped.sort()).toEqual(withDefault.sort());
    // the two nullable terms never had one
    expect(dropped).not.toContain('viewBonusGraceDays');
    expect(dropped).toHaveLength(7);
  });

  it('seals every new term in the replaced reseller_contract_guard(), before the defaults go', () => {
    const guard =
      /CREATE OR REPLACE FUNCTION "reseller_contract_guard"\(\)[\s\S]*?\n\$\$;/.exec(
        code
      )?.[0] ?? '';
    // every column the Milestone 1 guard sealed is still sealed
    const sealedBefore = [
      ...(/CREATE FUNCTION "reseller_contract_guard"\(\)[\s\S]*?\n\$\$;/
        .exec(sql)?.[0]
        .matchAll(/NEW\."(\w+)" IS DISTINCT FROM/g) ?? []),
    ].map((m) => m[1]);
    expect(sealedBefore.length).toBeGreaterThan(15);
    for (const column of [...sealedBefore, ...CONTRACT_TERMS]) {
      expect(guard).toContain(
        `NEW."${column}" IS DISTINCT FROM OLD."${column}"`
      );
    }
    expect(code.indexOf('CREATE OR REPLACE FUNCTION')).toBeLessThan(
      code.indexOf('DROP DEFAULT')
    );
  });

  it('holds one live submission per post with a partial unique index', () => {
    expect(code).toMatch(
      /CREATE UNIQUE INDEX "ResellerVideoSubmission_canonical_post_unique_idx"\s+ON "ResellerVideoSubmission" \("platform", "canonicalPostId"\)\s+WHERE "canonicalPostId" IS NOT NULL AND "status" NOT IN \('REJECTED'\)/
    );
  });

  it('mirrors the contract terms and the claim stamp in money-service, identically', () => {
    for (const [model, columns] of [
      ['ResellerContract', CONTRACT_TERMS],
      ['ResellerViewBonusClaim', ['bonusGeoMode']],
    ] as const) {
      const root = fieldMap(modelBlock(schema, model));
      const mirror = fieldMap(modelBlock(moneySchema, model));
      for (const column of columns) {
        expect(root.get(column)).toBeDefined();
        expect(mirror.get(column)).toBe(root.get(column));
      }
    }
    // the post id lives on the video table, which money-service never sees
    expect(moneySchema).not.toContain('canonicalPostId');
  });
});

// ─── View Bonus v2 M2: screen-recording evidence and the AI pre-screen ────────────────────────────

describe('View Bonus v2 M2: the migration', () => {
  const M2V2 = '20261222010000_reseller_view_bonus_v2_m2';
  const full = read(`prisma/migrations/${M2V2}/migration.sql`);
  const code = full
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  it('sorts after Milestone 1 and says NOT APPLIED, the rollout order and a rollback', () => {
    expect(M2V2 > '20261222000000_reseller_view_bonus_v2_m1').toBe(true);
    expect(full).toMatch(/NOT APPLIED by the Executor/);
    expect(full).toMatch(/Rollout order: apply this migration FIRST/);
    expect(full).toMatch(/then deploy money-service/);
    expect(full).toMatch(/Rollback/);
  });

  it('adds exactly the three claim columns and the two monolith tables, and grants nothing', () => {
    expect(
      [...code.matchAll(/ADD COLUMN "(\w+)"/g)].map((m) => m[1]).sort()
    ).toEqual(['evidenceBytes', 'evidenceMime', 'evidenceType']);
    expect(
      [...code.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])
    ).toEqual(EVIDENCE_MODELS);
    expect(code).toMatch(/ALTER COLUMN "reportedOrganicViews" DROP NOT NULL/);
    expect(code).not.toMatch(/\bGRANT\b|\bREVOKE\b|money_svc/);
    expect(code).not.toMatch(/CREATE TYPE|AS ENUM|DROP TABLE|DROP COLUMN/);
    expect(code).not.toMatch(/^\s*(UPDATE|DELETE|INSERT)\b/m);
  });

  it('keeps the IMAGE default for the old build and still demands a figure for an image claim', () => {
    expect(code).toMatch(/"evidenceType" TEXT NOT NULL DEFAULT 'IMAGE'/);
    expect(code).not.toMatch(/ALTER COLUMN "evidenceType" DROP DEFAULT/);
    expect(code).toMatch(
      /CHECK \("evidenceType" = 'VIDEO' OR "reportedOrganicViews" IS NOT NULL\)/
    );
    expect(modelBlock(schema, 'ResellerViewBonusClaim')).toMatch(
      /evidenceType\s+String\s+@default\("IMAGE"\)/
    );
  });

  it('mirrors the nullable view count in money-service', () => {
    for (const source of [schema, moneySchema]) {
      expect(modelBlock(source, 'ResellerViewBonusClaim')).toMatch(
        /reportedOrganicViews Int\?\n/
      );
    }
  });

  it.each(['money-service/prisma/schema.prisma', 'prisma/roles/roles.sql'])(
    '%s knows nothing of the two monolith tables',
    (file) => {
      expect(read(file)).not.toMatch(
        /ResellerBonusEvidenceUpload|ResellerBonusAiReview/
      );
    }
  );

  it('gives the AI review no column money-service would need and no USD float', () => {
    const block = modelBlock(schema, 'ResellerBonusAiReview');
    expect(block).toMatch(/claimId\s+String\s+@unique/);
    expect(block).toMatch(/onDelete: Restrict/);
    expect(block).not.toMatch(/\bFloat\b/);
  });
});

describe('View Bonus v2 M3: the YouTube migration stays monolith-only', () => {
  const m3 = read(
    'prisma/migrations/20261222020000_reseller_view_bonus_v2_m3/migration.sql'
  );
  const code = m3
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  it('grants nothing and names money_svc in no statement', () => {
    expect(code).not.toMatch(/\bGRANT\b|\bREVOKE\b|money_svc/i);
    expect(read('prisma/roles/roles.sql')).not.toMatch(
      /ResellerPlatformConnection|ResellerBonusAiReview/
    );
  });

  it('touches only the connection and the AI review tables', () => {
    const tables = new Set(
      [...code.matchAll(/(?:TABLE|ON) "(Reseller\w+)"(?!\()/g)].map((m) => m[1])
    );
    expect([...tables].sort()).toEqual([
      'ResellerBonusAiReview',
      'ResellerPlatformConnection',
    ]);
  });

  it('stores no raw API payload: the added columns are the derived fields only', () => {
    expect(
      [...code.matchAll(/ADD COLUMN "(\w+)"/g)].map((m) => m[1]).sort()
    ).toEqual(
      [
        'apiErrorCode',
        'apiOrganicViews',
        'apiPaidViewsDetected',
        'apiPublishedAt',
        'apiStatus',
        'apiTargetGeoSharePct',
        'apiVerifiedAt',
        'apiVideoId',
        'verificationSource',
      ].sort()
    );
    expect(code).not.toMatch(/JSONB?/i);
  });
});
