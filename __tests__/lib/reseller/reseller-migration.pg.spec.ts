/**
 * @jest-environment node
 */

/**
 * The eight Reseller tables against a REAL PostgreSQL (Reseller Milestone 1), as created by
 * prisma/migrations/20261216000000_add_reseller_program_tables/migration.sql and changed by
 * 20261222000000_reseller_view_bonus_v2_m1 (View Bonus v2 M1) and
 * 20261222010000_reseller_view_bonus_v2_m2 (screen-recording evidence and its AI pre-screen, which
 * adds two monolith-only tables) and 20261222020000_reseller_view_bonus_v2_m3 (the YouTube
 * connection and the derived API fields) and 20261222030000_reseller_view_bonus_v2_m4 (the monthly
 * Wise payout tables and the claim link).
 *
 * The unit test beside it (reseller-schema-sync.test.ts) compares files. This spec shows what
 * the database does: every CHECK Prisma cannot see refuses what it is there to refuse; the
 * partial unique indexes hold one ACTIVE contract per reseller but let a REJECTED settlement or
 * claim be re-submitted with the same slip / screenshot hash; the composite foreign keys tie a
 * code to its contract's reseller and to a settlement at the SAME unit price; and the guard
 * triggers refuse a tampered sealed column, an unconfirmed unlock, an invalid state edge and any
 * UPDATE / DELETE / TRUNCATE of the audit log (while ON DELETE SET NULL still clears resellerId).
 *
 * It uses plain SQL through `pg` (no Prisma client) and tags everything it writes with a random
 * run id, so it never deletes rows: the audit table is append-only by design.
 *
 * SKIPPED unless BOTH are set:
 *   CYCLE_PG_URL         a postgres URL on localhost or 127.0.0.1 (anything else is refused)
 *   CYCLE_PG_ALLOW_WIPE  "yes": it INSERTS rows (ids and handles carry a random run id)
 *
 * To run it on a throwaway database (see .claude/architecture/database-traps.md):
 *   1. start a scratch PostgreSQL 18 (initdb on a high port, `Start-Process postgres.exe`);
 *   2. create an empty database and apply the migration FILES themselves, in this order:
 *        psql -v ON_ERROR_STOP=1 -d <db> -f prisma/migrations/20261216000000_add_reseller_program_tables/migration.sql
 *        psql -v ON_ERROR_STOP=1 -d <db> -f prisma/migrations/20261222000000_reseller_view_bonus_v2_m1/migration.sql
 *        psql -v ON_ERROR_STOP=1 -d <db> -f prisma/migrations/20261222010000_reseller_view_bonus_v2_m2/migration.sql
 *        psql -v ON_ERROR_STOP=1 -d <db> -f prisma/migrations/20261222020000_reseller_view_bonus_v2_m3/migration.sql
 *        psql -v ON_ERROR_STOP=1 -d <db> -f prisma/migrations/20261222030000_reseller_view_bonus_v2_m4/migration.sql
 *      (no foreign key leaves the eight Reseller tables, so they are all they need; the whole
 *      history also works);
 *   3. CYCLE_PG_URL=postgres://postgres@127.0.0.1:55432/<db> CYCLE_PG_ALLOW_WIPE=yes \
 *        npx jest --testMatch '**\/__tests__/lib/reseller/reseller-migration.pg.spec.ts' --coverage=false
 *      (the root Jest only collects *.test.ts; the other *.pg.spec.ts files need the whole history);
 *   4. stop and remove the instance.
 */

import { randomBytes, randomInt } from 'crypto';
import { Client } from 'pg';

const URL = process.env['CYCLE_PG_URL'] ?? '';
const enabled = URL !== '' && process.env['CYCLE_PG_ALLOW_WIPE'] === 'yes';
if (
  enabled &&
  !/^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1):\d+\//.test(URL)
) {
  throw new Error('CYCLE_PG_URL must point at localhost or 127.0.0.1');
}
const suite = enabled ? describe : describe.skip;

const RUN = randomBytes(4).toString('hex'); // 8 lower-case hex chars
const DAY = 86_400_000;
const NOW = new Date('2026-12-16T00:00:00.000Z');
const LATER = new Date(NOW.getTime() + 5);
const START = new Date('2027-01-01T00:00:00.000Z');
const END = new Date('2027-12-31T00:00:00.000Z');

type Row = Record<string, unknown>;
interface Ground {
  resellerId: string;
  contractId: string;
  batchId: string;
  handle: string;
}

let db: Client;
let seq = 0;
const uid = (kind: string): string => `${RUN}-${kind}-${++seq}`;

/** JSON columns take text; everything else goes through as is. */
const param = (v: unknown): unknown =>
  v !== null && typeof v === 'object' && !(v instanceof Date)
    ? JSON.stringify(v)
    : v;

async function insert(table: string, row: Row): Promise<Row> {
  const keys = Object.keys(row);
  const sql = `INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys
    .map((_, i) => `$${i + 1}`)
    .join(', ')}) RETURNING *`;
  const result = await db.query(
    sql,
    keys.map((k) => param(row[k]))
  );
  return result.rows[0] as Row;
}

async function update(table: string, id: string, set: Row): Promise<void> {
  const keys = Object.keys(set);
  await db.query(
    `UPDATE "${table}" SET ${keys.map((k, i) => `"${k}" = $${i + 1}`).join(', ')} WHERE "id" = $${keys.length + 1}`,
    [...keys.map((k) => param(set[k])), id]
  );
}

/** Run a statement and return the SQLSTATE it fails with, or 'ok'. */
async function sqlstate(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return 'ok';
  } catch (error) {
    return (error as { code?: string }).code ?? 'unknown';
  }
}

/** Every case must end in the expected SQLSTATE; the label tells which one did not. */
async function expectAll(
  expected: string,
  cases: Array<[string, () => Promise<unknown>]>
): Promise<void> {
  const got: Array<[string, string]> = [];
  for (const [label, run] of cases) got.push([label, await sqlstate(run)]);
  expect(got).toEqual(cases.map(([label]) => [label, expected]));
}

const CHECK = '23514';
const UNIQUE = '23505';
const FK = '23503';
const RESTRICT = '23001'; // restrict_violation: the guard triggers and ON DELETE RESTRICT

const profile = (over: Row = {}): Row => ({
  id: uid('prof'),
  userId: uid('user'),
  partnerHandle: `T${RUN}${++seq}`.toUpperCase().slice(0, 12),
  fullLegalName: 'Test Creator',
  country: 'TH',
  primaryChannelUrl: 'https://example.test/c',
  primaryPlatform: 'TIKTOK',
  contactEmail: 'creator@example.test',
  messagingChannel: 'LINE',
  messagingHandle: '@creator',
  utmUrl: 'https://davintrade.com/?utm_source=t',
  payoutMethod: 'SKRILL',
  createdBy: 'admin-1',
  updatedAt: NOW,
  ...over,
});

const contract = (resellerId: string, over: Row = {}): Row => ({
  id: uid('ctr'),
  contractNumber: uid('DT-RSL'),
  resellerId,
  startDate: START,
  endDate: END,
  pricingMode: 'CONTRACT_LOCKED',
  wholesalePriceUsd: '8.00',
  retailPriceUsd: '20.00',
  codeDurationDays: 30,
  initialBatchSize: 10,
  maxUnpaidCodes: 10,
  pendingCodeTtlDays: 90,
  remittanceSlaHours: 48,
  viewBonusRatePer1kUsd: '1.50',
  viewBonusCapUsd: '30.00',
  viewBonusWindowDays: 30,
  minGeoSharePct: '50.01',
  eligibleCountries: ['TH', 'MY'],
  allowedPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
  bonusGeoMode: 'VIEWS_AND_GEO',
  bonusGeoPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
  bonusPayoutTerms: 'PER_CLAIM_7BD',
  bonusEvidenceMode: 'IMAGE_SCREENSHOT',
  bonusMinPayoutUsd: '0.00',
  governingJurisdiction: 'Test Jurisdiction',
  localCourtVenue: 'Test Venue',
  agreementTemplateVersion: 'v3.1',
  agreementLanguage: 'EN',
  scheduleASha256: 'a'.repeat(64),
  createdBy: 'admin-1',
  updatedAt: NOW,
  ...over,
});

/** A reseller with a DRAFT contract and a batch: the ground every code test stands on. */
async function seedReseller(): Promise<Ground> {
  const p = await insert('ResellerProfile', profile());
  const c = await insert('ResellerContract', contract(p['id'] as string));
  const b = await insert('ResellerCodeBatch', {
    id: uid('batch'),
    resellerId: p['id'],
    contractId: c['id'],
    batchLabel: 'BATCH-01',
    codeCount: 5,
    issuedBy: 'admin-1',
  });
  return {
    resellerId: p['id'] as string,
    contractId: c['id'] as string,
    batchId: b['id'] as string,
    handle: p['partnerHandle'] as string,
  };
}

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
function codeValue(handle: string): string {
  let tail = '';
  for (let i = 0; i < 10; i++) tail += ALPHABET[randomInt(ALPHABET.length)];
  return `DAVIN-${handle}-${tail}`;
}

const code = (g: Ground, over: Row = {}): Row => ({
  id: uid('code'),
  code: codeValue(g.handle),
  sequenceLabel: `${g.handle}-${++seq}`,
  resellerId: g.resellerId,
  contractId: g.contractId,
  batchId: g.batchId,
  durationDays: 30,
  pendingExpiresAt: END,
  updatedAt: NOW,
  ...over,
});

const settlement = (
  g: { resellerId: string; contractId: string },
  over: Row = {}
): Row => ({
  id: uid('stl'),
  reference: `RS${uid('r')}`,
  resellerId: g.resellerId,
  contractId: g.contractId,
  paymentMethod: 'SKRILL',
  codeCount: 5,
  unitWholesalePriceUsd: '8.00',
  totalAmountUsd: '40.00',
  currency: 'USD',
  priceSource: 'CONTRACT_LOCKED',
  priceResolvedAt: NOW,
  updatedAt: NOW,
  ...over,
});

/** The fields a CONFIRMED settlement needs; each call carries its own unique reference. */
const confirmed = (over: Row = {}): Row => ({
  status: 'CONFIRMED',
  amountReceivedUsd: '40.00',
  paidAt: NOW,
  verifiedBy: 'admin-1',
  verifiedAt: NOW,
  externalTransactionRef: uid('tx'),
  ...over,
});

/** A CONFIRMED settlement at 8.00 a code for this ground. */
async function confirmedSettlement(g: Ground): Promise<string> {
  const s = await insert('ResellerSettlement', settlement(g));
  await update('ResellerSettlement', s['id'] as string, confirmed());
  return s['id'] as string;
}

/** A signed contract the guard lets DRAFT -> ACTIVE. */
async function activate(contractId: string): Promise<void> {
  await update('ResellerContract', contractId, {
    signedAt: NOW,
    signedDocumentKey: 'reseller-contracts/x/y.pdf',
    status: 'ACTIVE',
  });
}

suite('Reseller tables on a real PostgreSQL', () => {
  beforeAll(async () => {
    db = new Client({ connectionString: URL });
    await db.connect();
  });
  afterAll(async () => {
    await db?.end();
  });

  describe('objects', () => {
    it('creates all 8 tables, the 2 of M2, the connection table of M3 and the 4 payout tables of M4', async () => {
      const { rows } = await db.query(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'Reseller%' ORDER BY 1`
      );
      // arrayContaining: on the whole history, later migrations add more Reseller% tables.
      expect(rows.map((r) => r.table_name)).toEqual(
        expect.arrayContaining([
          'ResellerAuditLog',
          'ResellerBonusAiReview',
          'ResellerBonusEvidenceUpload',
          'ResellerCode',
          'ResellerCodeBatch',
          'ResellerContract',
          'ResellerPayoutBatch',
          'ResellerPayoutItem',
          'ResellerPlatformConnection',
          'ResellerProfile',
          'ResellerSettlement',
          'ResellerVideoSubmission',
          'ResellerViewBonusClaim',
          'ResellerWiseRecipient',
          'ResellerWiseTransfer',
        ])
      );
    });

    it('has the 8 partial unique indexes, each partial', async () => {
      const { rows } = await db.query(
        `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname IN (
           'ResellerContract_one_active_per_reseller_idx','ResellerContract_one_scheduled_per_reseller_idx',
           'ResellerSettlement_method_ref_unique_idx','ResellerSettlement_slip_sha_unique_idx',
           'ResellerViewBonusClaim_one_active_per_video_idx','ResellerViewBonusClaim_screenshot_sha_unique_idx',
           'ResellerViewBonusClaim_payout_ref_unique_idx',
           'ResellerVideoSubmission_canonical_post_unique_idx')`
      );
      expect(rows).toHaveLength(8);
      for (const r of rows) {
        expect(r.indexdef).toMatch(/CREATE UNIQUE INDEX/);
        expect(r.indexdef).toMatch(/ WHERE /);
      }
    });

    it('has the 2 composite foreign keys', async () => {
      const { rows } = await db.query(
        `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname IN
           ('ResellerCode_contract_reseller_fk','ResellerCode_settlement_price_fk') ORDER BY 1`
      );
      expect(rows).toHaveLength(2);
      expect(rows[0].def).toMatch(/FOREIGN KEY \("contractId", "resellerId"\)/);
      expect(rows[1].def).toMatch(
        /FOREIGN KEY \("settlementId", "settledWholesalePriceUsd"\)/
      );
    });

    it('has the 4 guard functions, 5 triggers and no enum type', async () => {
      const fns = await db.query(
        `SELECT proname FROM pg_proc WHERE proname LIKE 'reseller\\_%' ORDER BY 1`
      );
      expect(fns.rows.map((r) => r.proname)).toEqual([
        'reseller_audit_append_only',
        'reseller_code_guard',
        'reseller_contract_guard',
        'reseller_settlement_guard',
      ]);
      const trg = await db.query(
        `SELECT tgname FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'reseller\\_%' ORDER BY 1`
      );
      expect(trg.rows.map((r) => r.tgname)).toEqual([
        'reseller_audit_append_only_rows',
        'reseller_audit_no_truncate',
        'reseller_code_guard_rows',
        'reseller_contract_guard_rows',
        'reseller_settlement_guard_rows',
      ]);
      const enums = await db.query(
        `SELECT 1 FROM pg_type WHERE typtype = 'e' AND typname ILIKE 'reseller%'`
      );
      expect(enums.rowCount).toBe(0);
    });
  });

  describe('ResellerProfile / ResellerContract CHECKs and partial uniques', () => {
    it('refuses a handle that is not 2..12 upper-case A-Z0-9, and a status outside the list', async () => {
      await expectAll(CHECK, [
        ...['t', 'lower', 'HAS-DASH', 'A'.repeat(13)].map(
          (partnerHandle): [string, () => Promise<unknown>] => [
            partnerHandle,
            () => insert('ResellerProfile', profile({ partnerHandle })),
          ]
        ),
        [
          'status GHOST',
          () => insert('ResellerProfile', profile({ status: 'GHOST' })),
        ],
      ]);
    });

    it('refuses contracts that break a price, term or bound rule', async () => {
      const id = (await insert('ResellerProfile', profile()))['id'] as string;
      const cases: Array<[string, Row]> = [
        ['wholesale above retail', { wholesalePriceUsd: '25.00' }],
        ['zero wholesale', { wholesalePriceUsd: '0.00' }],
        ['end not after start', { endDate: START }],
        [
          'follow-system-config pricing',
          { pricingMode: 'FOLLOW_SYSTEM_CONFIG' },
        ],
        ['unknown status', { status: 'PAUSED' }],
        ['batch size 11', { initialBatchSize: 11 }],
        ['max unpaid below batch', { maxUnpaidCodes: 5, initialBatchSize: 6 }],
        ['ttl 13', { pendingCodeTtlDays: 13 }],
        ['sla 169', { remittanceSlaHours: 169 }],
        ['geo share 49', { minGeoSharePct: '49.00' }],
        ['negative bonus rate', { viewBonusRatePer1kUsd: '-0.01' }],
        ['notice without effective date', { terminationNoticeAt: NOW }],
        ['ACTIVE without a signature', { status: 'ACTIVE' }],
        [
          'convenience termination with 6 days notice',
          {
            status: 'TERMINATED_CONVENIENCE',
            terminationNoticeAt: NOW,
            terminationEffectiveAt: new Date(NOW.getTime() + 6 * DAY),
          },
        ],
        [
          'breach termination without a reason',
          { status: 'TERMINATED_BREACH' },
        ],
      ];
      await expectAll(
        CHECK,
        cases.map(([label, over]): [string, () => Promise<unknown>] => [
          label,
          () => insert('ResellerContract', contract(id, over)),
        ])
      );
    });

    it('allows one ACTIVE and one SCHEDULED contract per reseller, refuses a second of each', async () => {
      const id = (await insert('ResellerProfile', profile()))['id'] as string;
      const make = async (): Promise<string> =>
        (await insert('ResellerContract', contract(id)))['id'] as string;
      const [a, b, c, d] = [
        await make(),
        await make(),
        await make(),
        await make(),
      ];
      const schedule = (target: string) =>
        update('ResellerContract', target, {
          signedAt: NOW,
          signedDocumentKey: 'k',
          status: 'SCHEDULED',
        });

      await activate(a as string);
      expect(await sqlstate(() => activate(b as string))).toBe(UNIQUE);
      await schedule(c as string);
      expect(await sqlstate(() => schedule(d as string))).toBe(UNIQUE);
    });
  });

  describe('reseller_contract_guard', () => {
    it('lets a DRAFT contract change its terms freely', async () => {
      const p = await insert('ResellerProfile', profile());
      const c = await insert('ResellerContract', contract(p['id'] as string));
      expect(
        await sqlstate(() =>
          update('ResellerContract', c['id'] as string, {
            wholesalePriceUsd: '9.00',
          })
        )
      ).toBe('ok');
    });

    it('seals every Schedule A term and the signature once the contract leaves DRAFT', async () => {
      const p = await insert('ResellerProfile', profile());
      const id = (
        await insert('ResellerContract', contract(p['id'] as string))
      )['id'] as string;
      await activate(id);

      const tamper: Row[] = [
        { wholesalePriceUsd: '1.00' },
        { retailPriceUsd: '99.00' },
        { codeDurationDays: 31 },
        { initialBatchSize: 6 },
        { maxUnpaidCodes: 11 },
        { pendingCodeTtlDays: 20 },
        { remittanceSlaHours: 24 },
        { viewBonusRatePer1kUsd: '9.00' },
        { viewBonusCapUsd: '99.00' },
        { viewBonusWindowDays: 31 },
        { minGeoSharePct: '60.00' },
        { eligibleCountries: ['US'] },
        { allowedPlatforms: ['X'] },
        { bonusGeoMode: 'VIEWS_ONLY' },
        { bonusGeoPlatforms: ['X'] },
        { viewBonusGraceDays: 7 },
        { maxBonusVideosPerContract: 3 },
        { bonusPayoutTerms: 'MONTHLY_5TH_BY_10TH' },
        { bonusEvidenceMode: 'VIDEO_RECORDING' },
        { bonusMinPayoutUsd: '15.00' },
        { startDate: new Date(START.getTime() + DAY) },
        { endDate: new Date(END.getTime() + DAY) },
        { scheduleASha256: 'b'.repeat(64) },
        { agreementTemplateVersion: 'v9' },
        { agreementLanguage: 'TH' },
        { signedAt: LATER },
        { signedDocumentKey: 'other.pdf' },
      ];
      await expectAll(
        RESTRICT,
        tamper.map((set): [string, () => Promise<unknown>] => [
          JSON.stringify(set),
          () => update('ResellerContract', id, set),
        ])
      );
      // a column outside the sealed list still moves
      expect(
        await sqlstate(() =>
          update('ResellerContract', id, { compProGrantedAt: NOW })
        )
      ).toBe('ok');
    });

    it('allows only the legal status edges', async () => {
      const p = await insert('ResellerProfile', profile());
      const id = (
        await insert('ResellerContract', contract(p['id'] as string))
      )['id'] as string;
      // DRAFT -> EXPIRED is not an edge
      expect(
        await sqlstate(() =>
          update('ResellerContract', id, { status: 'EXPIRED' })
        )
      ).toBe(RESTRICT);
      await activate(id);
      expect(
        await sqlstate(() =>
          update('ResellerContract', id, { status: 'DRAFT' })
        )
      ).toBe(RESTRICT);
      expect(
        await sqlstate(() =>
          update('ResellerContract', id, { status: 'SCHEDULED' })
        )
      ).toBe(RESTRICT);
      expect(
        await sqlstate(() =>
          update('ResellerContract', id, { status: 'EXPIRED' })
        )
      ).toBe('ok');
      // EXPIRED is terminal
      expect(
        await sqlstate(() =>
          update('ResellerContract', id, { status: 'ACTIVE' })
        )
      ).toBe(RESTRICT);
    });

    it('accepts a convenience termination with 7 days notice', async () => {
      const p = await insert('ResellerProfile', profile());
      const id = (
        await insert('ResellerContract', contract(p['id'] as string))
      )['id'] as string;
      await activate(id);
      expect(
        await sqlstate(() =>
          update('ResellerContract', id, {
            status: 'TERMINATED_CONVENIENCE',
            terminationNoticeAt: NOW,
            terminationEffectiveAt: new Date(NOW.getTime() + 7 * DAY),
          })
        )
      ).toBe('ok');
    });
  });

  describe('ResellerCode', () => {
    it('refuses a bad code format and a duration outside 1..365', async () => {
      const g = await seedReseller();
      const bad: Row[] = [
        { code: 'DAVIN-ABC-0123456789' }, // 0 and 1 are not in the alphabet
        { code: `DAVIN-${g.handle}-23456789ab` }, // lower case
        { code: `DAVIN-${g.handle}-23456789A` }, // 9 characters
        { code: `OTHER-${g.handle}-23456789AB` },
        { durationDays: 0 },
        { durationDays: 366 },
      ];
      await expectAll(
        CHECK,
        bad.map((over): [string, () => Promise<unknown>] => [
          JSON.stringify(over),
          () => insert('ResellerCode', code(g, over)),
        ])
      );
    });

    it('only inserts PENDING_PAYMENT: a row born in any other status is refused by the guard', async () => {
      const g = await seedReseller();
      await expectAll(
        RESTRICT,
        ['ACTIVE', 'REDEEMED', 'REVOKED', 'EXPIRED', 'GHOST'].map(
          (status): [string, () => Promise<unknown>] => [
            status,
            () => insert('ResellerCode', code(g, { status })),
          ]
        )
      );
      expect(await sqlstate(() => insert('ResellerCode', code(g)))).toBe('ok');
    });

    it('refuses a code whose contract belongs to another reseller (composite FK)', async () => {
      const a = await seedReseller();
      const b = await seedReseller();
      expect(
        await sqlstate(() =>
          insert('ResellerCode', code(a, { contractId: b.contractId }))
        )
      ).toBe(FK);
    });

    it('refuses an unlock without a CONFIRMED settlement, or a CONFIRMED one at another price', async () => {
      const g = await seedReseller();
      const pending = await insert('ResellerSettlement', settlement(g));
      const id = (await insert('ResellerCode', code(g)))['id'] as string;
      const unlock = (settlementId: unknown, price: unknown): Row => ({
        status: 'ACTIVE',
        settlementId,
        settledWholesalePriceUsd: price,
        unlockedAt: NOW,
        unlockedBy: 'admin-1',
      });

      // no settlement at all
      expect(
        await sqlstate(() => update('ResellerCode', id, { status: 'ACTIVE' }))
      ).toBe(RESTRICT);
      // a settlement that is still PENDING_VERIFICATION
      expect(
        await sqlstate(() =>
          update('ResellerCode', id, unlock(pending['id'], '8.00'))
        )
      ).toBe(RESTRICT);

      const confirmedId = await confirmedSettlement(g);
      // CONFIRMED, but the code claims another unit price
      expect(
        await sqlstate(() =>
          update('ResellerCode', id, unlock(confirmedId, '7.00'))
        )
      ).toBe(RESTRICT);
      // CONFIRMED and matching: unlocks
      expect(
        await sqlstate(() =>
          update('ResellerCode', id, unlock(confirmedId, '8.00'))
        )
      ).toBe('ok');
    });

    it('refuses to unlock with a CONFIRMED settlement of another reseller', async () => {
      const a = await seedReseller();
      const b = await seedReseller();
      const foreign = await confirmedSettlement(b);
      const id = (await insert('ResellerCode', code(a)))['id'] as string;
      expect(
        await sqlstate(() =>
          update('ResellerCode', id, {
            status: 'ACTIVE',
            settlementId: foreign,
            settledWholesalePriceUsd: '8.00',
            unlockedAt: NOW,
          })
        )
      ).toBe(RESTRICT);
    });

    it('ties a settlement binding to the settlement unit price (composite FK)', async () => {
      const g = await seedReseller();
      const stl = await insert('ResellerSettlement', settlement(g));
      const id = (await insert('ResellerCode', code(g)))['id'] as string;
      // still PENDING_PAYMENT (no unlock check), but the price disagrees with the settlement
      expect(
        await sqlstate(() =>
          update('ResellerCode', id, {
            settlementId: stl['id'],
            settledWholesalePriceUsd: '7.00',
          })
        )
      ).toBe(FK);
      expect(
        await sqlstate(() =>
          update('ResellerCode', id, {
            settlementId: stl['id'],
            settledWholesalePriceUsd: '8.00',
          })
        )
      ).toBe('ok');
    });

    it('seals identity columns, the unlock stamp and the redemption, and walks only legal edges', async () => {
      const g = await seedReseller();
      const stlId = await confirmedSettlement(g);
      const id = (await insert('ResellerCode', code(g)))['id'] as string;

      await expectAll(
        RESTRICT,
        (
          [
            { code: codeValue(g.handle) },
            { sequenceLabel: 'X-1' },
            { durationDays: 31 },
            { batchId: uid('nope') },
          ] as Row[]
        ).map((set): [string, () => Promise<unknown>] => [
          JSON.stringify(set),
          () => update('ResellerCode', id, set),
        ])
      );

      await update('ResellerCode', id, {
        status: 'ACTIVE',
        settlementId: stlId,
        settledWholesalePriceUsd: '8.00',
        unlockedAt: NOW,
        unlockedBy: 'admin-1',
      });
      // sealed once ACTIVE
      expect(
        await sqlstate(() => update('ResellerCode', id, { unlockedAt: LATER }))
      ).toBe(RESTRICT);
      expect(
        await sqlstate(() => update('ResellerCode', id, { settlementId: null }))
      ).toBe(RESTRICT);
      // ACTIVE -> PENDING_PAYMENT / EXPIRED are not edges
      expect(
        await sqlstate(() =>
          update('ResellerCode', id, { status: 'PENDING_PAYMENT' })
        )
      ).toBe(RESTRICT);
      expect(
        await sqlstate(() => update('ResellerCode', id, { status: 'EXPIRED' }))
      ).toBe(RESTRICT);
      // REDEEMED needs the redeemer (a CHECK, after the trigger let the edge pass)
      expect(
        await sqlstate(() => update('ResellerCode', id, { status: 'REDEEMED' }))
      ).toBe(CHECK);
      await update('ResellerCode', id, {
        status: 'REDEEMED',
        redeemedByUserId: uid('user'),
        redeemedAt: NOW,
      });
      expect(
        await sqlstate(() => update('ResellerCode', id, { redeemedAt: LATER }))
      ).toBe(RESTRICT);
      expect(
        await sqlstate(() => update('ResellerCode', id, { status: 'ACTIVE' }))
      ).toBe(RESTRICT);
      expect(
        await sqlstate(() => update('ResellerCode', id, { status: 'REVOKED' }))
      ).toBe(RESTRICT);
    });

    it('lets an unfunded code release its settlement binding, then be revoked or expired', async () => {
      const g = await seedReseller();
      const stl = await insert('ResellerSettlement', settlement(g));
      const a = (await insert('ResellerCode', code(g)))['id'] as string;
      const b = (await insert('ResellerCode', code(g)))['id'] as string;
      await update('ResellerCode', a, {
        settlementId: stl['id'],
        settledWholesalePriceUsd: '8.00',
      });
      expect(
        await sqlstate(() =>
          update('ResellerCode', a, {
            settlementId: null,
            settledWholesalePriceUsd: null,
          })
        )
      ).toBe('ok');
      expect(
        await sqlstate(() =>
          update('ResellerCode', a, { status: 'REVOKED', revokedAt: NOW })
        )
      ).toBe('ok');
      expect(
        await sqlstate(() =>
          update('ResellerCode', b, { status: 'EXPIRED', expiredAt: NOW })
        )
      ).toBe('ok');
    });
  });

  describe('ResellerSettlement', () => {
    it('refuses a total that is not codeCount x unit price, and non-positive counts or prices', async () => {
      const g = await seedReseller();
      const bad: Row[] = [
        { totalAmountUsd: '39.99' },
        { codeCount: 0, totalAmountUsd: '0.00' },
        { unitWholesalePriceUsd: '0.00', totalAmountUsd: '0.00' },
        { paymentMethod: 'PAYPAL' },
        { status: 'PAID' },
        { priceSource: 'ADDENDUM_OVERRIDE' }, // needs reason, approver and addendum ref
      ];
      await expectAll(
        CHECK,
        bad.map((over): [string, () => Promise<unknown>] => [
          JSON.stringify(over),
          () => insert('ResellerSettlement', settlement(g, over)),
        ])
      );
    });

    it('refuses CONFIRMED without reconciled cash that covers the total', async () => {
      const g = await seedReseller();
      const bad: Row[] = [
        { status: 'CONFIRMED' },
        confirmed({ amountReceivedUsd: '39.99' }), // underpaid
        confirmed({ paidAt: null }),
        confirmed({ verifiedBy: null }),
        confirmed({ externalTransactionRef: null }), // no proof reference at all
      ];
      await expectAll(
        CHECK,
        bad.map((over, i): [string, () => Promise<unknown>] => [
          `case ${i}`,
          () => insert('ResellerSettlement', settlement(g, over)),
        ])
      );
      expect(
        await sqlstate(() =>
          insert(
            'ResellerSettlement',
            settlement(g, confirmed({ amountReceivedUsd: '41.00' }))
          )
        )
      ).toBe('ok');
    });

    it('seals the price stamp and verification, and walks only legal edges', async () => {
      const g = await seedReseller();
      const id = (await insert('ResellerSettlement', settlement(g)))[
        'id'
      ] as string;
      await expectAll(
        RESTRICT,
        (
          [
            { unitWholesalePriceUsd: '1.00' },
            { totalAmountUsd: '1.00' },
            { codeCount: 1 },
            { reference: 'RSOTHER' },
            { priceResolvedAt: LATER },
            { priceSource: 'ADDENDUM_OVERRIDE' },
            { contractId: uid('ctr') },
          ] as Row[]
        ).map((set): [string, () => Promise<unknown>] => [
          JSON.stringify(set),
          () => update('ResellerSettlement', id, set),
        ])
      );
      // PENDING_VERIFICATION -> REFUNDED is not an edge
      expect(
        await sqlstate(() =>
          update('ResellerSettlement', id, { status: 'REFUNDED' })
        )
      ).toBe(RESTRICT);
      await update('ResellerSettlement', id, confirmed());
      // verifiedBy / verifiedAt are sealed once set
      expect(
        await sqlstate(() =>
          update('ResellerSettlement', id, { verifiedBy: 'someone-else' })
        )
      ).toBe(RESTRICT);
      expect(
        await sqlstate(() =>
          update('ResellerSettlement', id, { verifiedAt: LATER })
        )
      ).toBe(RESTRICT);
      // CONFIRMED -> REJECTED is not an edge; CONFIRMED -> REFUNDED is; REFUNDED is terminal
      expect(
        await sqlstate(() =>
          update('ResellerSettlement', id, { status: 'REJECTED' })
        )
      ).toBe(RESTRICT);
      expect(
        await sqlstate(() =>
          update('ResellerSettlement', id, {
            status: 'REFUNDED',
            refundedAt: NOW,
          })
        )
      ).toBe('ok');
      expect(
        await sqlstate(() =>
          update('ResellerSettlement', id, { status: 'CONFIRMED' })
        )
      ).toBe(RESTRICT);
    });

    it('a REJECTED settlement is terminal', async () => {
      const g = await seedReseller();
      const id = (await insert('ResellerSettlement', settlement(g)))[
        'id'
      ] as string;
      await update('ResellerSettlement', id, {
        status: 'REJECTED',
        rejectReason: 'bad slip',
      });
      expect(
        await sqlstate(() =>
          update('ResellerSettlement', id, { status: 'CONFIRMED' })
        )
      ).toBe(RESTRICT);
    });

    it('refuses a duplicate transaction reference or slip hash, until the first is REJECTED', async () => {
      const g = await seedReseller();
      const ref = uid('tx');
      const sha = randomBytes(32).toString('hex');
      const first = await insert(
        'ResellerSettlement',
        settlement(g, { externalTransactionRef: ref, proofSlipSha256: sha })
      );
      // same method + reference, or same slip hash: 23505
      expect(
        await sqlstate(() =>
          insert(
            'ResellerSettlement',
            settlement(g, { externalTransactionRef: ref })
          )
        )
      ).toBe(UNIQUE);
      expect(
        await sqlstate(() =>
          insert('ResellerSettlement', settlement(g, { proofSlipSha256: sha }))
        )
      ).toBe(UNIQUE);
      // the same reference under ANOTHER method is a different transaction
      expect(
        await sqlstate(() =>
          insert(
            'ResellerSettlement',
            settlement(g, {
              paymentMethod: 'WISE',
              externalTransactionRef: ref,
            })
          )
        )
      ).toBe('ok');

      await update('ResellerSettlement', first['id'] as string, {
        status: 'REJECTED',
        rejectReason: 'unreadable',
      });
      // the rejected one no longer blocks a corrected re-submission
      expect(
        await sqlstate(() =>
          insert(
            'ResellerSettlement',
            settlement(g, { externalTransactionRef: ref, proofSlipSha256: sha })
          )
        )
      ).toBe('ok');
    });
  });

  describe('ResellerViewBonusClaim and ResellerVideoSubmission', () => {
    async function video(g: {
      resellerId: string;
      contractId: string;
    }): Promise<string> {
      const v = await insert('ResellerVideoSubmission', {
        id: uid('vid'),
        resellerId: g.resellerId,
        contractId: g.contractId,
        platform: 'TIKTOK',
        title: 'Video',
        updatedAt: NOW,
      });
      return v['id'] as string;
    }
    const claim = (
      g: { resellerId: string; contractId: string },
      videoSubmissionId: string,
      over: Row = {}
    ): Row => ({
      id: uid('clm'),
      videoSubmissionId,
      resellerId: g.resellerId,
      contractId: g.contractId,
      analyticsCapturedAt: NOW,
      screenshotSha256: randomBytes(32).toString('hex'),
      reportedOrganicViews: 12_000,
      ratePer1kUsd: '1.50',
      capUsd: '30.00',
      bonusGeoMode: 'VIEWS_AND_GEO',
      updatedAt: NOW,
      ...over,
    });

    it('refuses a claim without a geo mode, or with one outside the two', async () => {
      const g = await seedReseller();
      const vid = await video(g);
      const without = claim(g, vid);
      delete without['bonusGeoMode'];
      // no database default: the application must stamp it
      expect(
        await sqlstate(() => insert('ResellerViewBonusClaim', without))
      ).toBe('23502');
      expect(
        await sqlstate(() =>
          insert(
            'ResellerViewBonusClaim',
            claim(g, vid, { bonusGeoMode: 'BOTH' })
          )
        )
      ).toBe(CHECK);
      expect(
        await sqlstate(() =>
          insert(
            'ResellerViewBonusClaim',
            claim(g, vid, { bonusGeoMode: 'VIEWS_ONLY' })
          )
        )
      ).toBe('ok');
    });

    it('lets one post live on one submission only, per platform, until that one is REJECTED', async () => {
      const g = await seedReseller();
      const post = uid('post');
      const [a, b] = [await video(g), await video(g)];
      await update('ResellerVideoSubmission', a, { canonicalPostId: post });
      expect(
        await sqlstate(() =>
          update('ResellerVideoSubmission', b, { canonicalPostId: post })
        )
      ).toBe(UNIQUE);
      // the same id on another platform is another post
      await update('ResellerVideoSubmission', b, { platform: 'X' });
      expect(
        await sqlstate(() =>
          update('ResellerVideoSubmission', b, { canonicalPostId: post })
        )
      ).toBe('ok');
      // a REJECTED submission frees its post
      await update('ResellerVideoSubmission', a, { status: 'REJECTED' });
      const c = await video(g);
      expect(
        await sqlstate(() =>
          update('ResellerVideoSubmission', c, { canonicalPostId: post })
        )
      ).toBe('ok');
    });

    it('bounds the View Bonus v2 contract terms', async () => {
      const id = (await insert('ResellerProfile', profile()))['id'] as string;
      await expectAll(
        CHECK,
        (
          [
            { bonusGeoMode: 'BOTH' },
            { viewBonusGraceDays: 0 },
            { viewBonusGraceDays: 61 },
            { maxBonusVideosPerContract: 0 },
            { maxBonusVideosPerContract: 1001 },
            { bonusPayoutTerms: 'WEEKLY' },
            { bonusEvidenceMode: 'TEXT' },
            { bonusMinPayoutUsd: '-0.01' },
          ] as Row[]
        ).map((over): [string, () => Promise<unknown>] => [
          JSON.stringify(over),
          () => insert('ResellerContract', contract(id, over)),
        ])
      );
    });

    it('allows one non-REJECTED claim per video and a re-submission after a REJECTED one', async () => {
      const g = await seedReseller();
      const vid = await video(g);
      const first = await insert('ResellerViewBonusClaim', claim(g, vid));
      expect(
        await sqlstate(() => insert('ResellerViewBonusClaim', claim(g, vid)))
      ).toBe(UNIQUE);
      await update('ResellerViewBonusClaim', first['id'] as string, {
        status: 'REJECTED',
        rejectReason: 'blurry',
      });
      expect(
        await sqlstate(() => insert('ResellerViewBonusClaim', claim(g, vid)))
      ).toBe('ok');
    });

    it('refuses a reused screenshot hash unless the earlier claim was REJECTED', async () => {
      const g = await seedReseller();
      const sha = randomBytes(32).toString('hex');
      const first = await insert(
        'ResellerViewBonusClaim',
        claim(g, await video(g), { screenshotSha256: sha })
      );
      expect(
        await sqlstate(async () =>
          insert(
            'ResellerViewBonusClaim',
            claim(g, await video(g), { screenshotSha256: sha })
          )
        )
      ).toBe(UNIQUE);
      await update('ResellerViewBonusClaim', first['id'] as string, {
        status: 'REJECTED',
      });
      expect(
        await sqlstate(async () =>
          insert(
            'ResellerViewBonusClaim',
            claim(g, await video(g), { screenshotSha256: sha })
          )
        )
      ).toBe('ok');
    });

    it('enforces the cap, the PAID shape and a unique payout reference', async () => {
      const g = await seedReseller();
      const attempt = (over: Row) => async () =>
        insert('ResellerViewBonusClaim', claim(g, await video(g), over));
      expect(await sqlstate(attempt({ calculatedBonusUsd: '30.01' }))).toBe(
        CHECK
      );
      expect(await sqlstate(attempt({ calculatedBonusUsd: '-1.00' }))).toBe(
        CHECK
      );
      expect(await sqlstate(attempt({ status: 'PAID' }))).toBe(CHECK);
      const paid = {
        status: 'PAID',
        paidAt: NOW,
        payoutReference: uid('payout'),
        calculatedBonusUsd: '18.00',
      };
      expect(await sqlstate(attempt(paid))).toBe('ok');
      // the payout reference is unique whatever the status
      expect(await sqlstate(attempt({ ...paid, status: 'REJECTED' }))).toBe(
        UNIQUE
      );
    });

    it('refuses a video publication that was never pre-publish approved', async () => {
      const g = await seedReseller();
      const vid = await video(g);
      expect(
        await sqlstate(() =>
          update('ResellerVideoSubmission', vid, { publishedAt: NOW })
        )
      ).toBe(CHECK);
      expect(
        await sqlstate(() =>
          update('ResellerVideoSubmission', vid, {
            prePublishApproved: true,
            reviewedAt: NOW,
            publishedAt: new Date(NOW.getTime() + 60_000),
          })
        )
      ).toBe('ok');
      expect(
        await sqlstate(() =>
          update('ResellerVideoSubmission', vid, {
            publishedAt: new Date(NOW.getTime() - 60_000),
          })
        )
      ).toBe(CHECK);
    });
  });

  describe('View Bonus v2 M2: recording evidence and AI review', () => {
    async function videoClaim(
      over: Row = {},
      omit: string[] = []
    ): Promise<Row> {
      const g = await seedReseller();
      const v = await insert('ResellerVideoSubmission', {
        id: uid('vid'),
        resellerId: g.resellerId,
        contractId: g.contractId,
        platform: 'TIKTOK',
        title: 'Video',
        updatedAt: NOW,
      });
      const row: Row = {
        id: uid('clm'),
        videoSubmissionId: v['id'],
        resellerId: g.resellerId,
        contractId: g.contractId,
        analyticsCapturedAt: NOW,
        screenshotSha256: randomBytes(32).toString('hex'),
        reportedOrganicViews: null,
        evidenceType: 'VIDEO',
        ratePer1kUsd: '1.50',
        capUsd: '30.00',
        bonusGeoMode: 'VIEWS_AND_GEO',
        updatedAt: NOW,
        ...over,
      };
      for (const key of omit) delete row[key];
      return insert('ResellerViewBonusClaim', row);
    }

    it('lets only a VIDEO claim go without reported views, and defaults evidence to IMAGE', async () => {
      await expect(videoClaim()).resolves.toMatchObject({
        reportedOrganicViews: null,
        evidenceType: 'VIDEO',
      });
      // the old build does not name the column: it files image claims
      await expect(
        videoClaim({ reportedOrganicViews: 5 }, ['evidenceType'])
      ).resolves.toMatchObject({ evidenceType: 'IMAGE' });
      expect(await sqlstate(() => videoClaim({ evidenceType: 'IMAGE' }))).toBe(
        CHECK
      );
      expect(await sqlstate(() => videoClaim({ evidenceType: 'GIF' }))).toBe(
        CHECK
      );
      expect(await sqlstate(() => videoClaim({ evidenceBytes: 0 }))).toBe(
        CHECK
      );
    });

    it('holds one upload per object key, with a positive size and a video type', async () => {
      const upload = (over: Row = {}): Row => ({
        id: uid('up'),
        resellerId: 'r',
        videoSubmissionId: 'v',
        objectKey: uid('reseller-evidence/v/key'),
        contentType: 'video/mp4',
        declaredBytes: 10,
        expiresAt: END,
        ...over,
      });
      const first = upload();
      await insert('ResellerBonusEvidenceUpload', first);
      expect(
        await sqlstate(() =>
          insert(
            'ResellerBonusEvidenceUpload',
            upload({ objectKey: first['objectKey'] })
          )
        )
      ).toBe(UNIQUE);
      await expectAll(CHECK, [
        [
          'zero bytes',
          () =>
            insert('ResellerBonusEvidenceUpload', upload({ declaredBytes: 0 })),
        ],
        [
          'an image type',
          () =>
            insert(
              'ResellerBonusEvidenceUpload',
              upload({ contentType: 'image/png' })
            ),
        ],
      ]);
    });

    it('holds one AI review per claim, with known status and lane, tied to a real claim', async () => {
      const claimRow = await videoClaim();
      const review = (over: Row = {}): Row => ({
        id: uid('air'),
        claimId: claimRow['id'],
        updatedAt: NOW,
        ...over,
      });
      await expect(
        insert('ResellerBonusAiReview', review())
      ).resolves.toMatchObject({ status: 'QUEUED', attempts: 0 });
      expect(
        await sqlstate(() => insert('ResellerBonusAiReview', review()))
      ).toBe(UNIQUE);
      const other = async (over: Row) =>
        insert('ResellerBonusAiReview', {
          ...review(over),
          claimId: (await videoClaim())['id'],
        });
      await expectAll(CHECK, [
        ['status', () => other({ status: 'LOST' })],
        ['lane', () => other({ triageLane: 'BLUE' })],
        ['confidence', () => other({ confidence: '1.500' })],
        ['attempts', () => other({ attempts: -1 })],
      ]);
      expect(
        await sqlstate(() =>
          insert('ResellerBonusAiReview', review({ claimId: 'nope' }))
        )
      ).toBe(FK);
    });
  });

  describe('View Bonus v2 M3: YouTube connection and API fields', () => {
    const connection = (resellerId: string, over: Row = {}): Row => ({
      id: uid('conn'),
      resellerId,
      platform: 'YOUTUBE_SHORTS',
      externalChannelId: uid('UC'),
      refreshTokenEncrypted: 'v1:aa:bb:cc',
      scopes: 'read-only',
      updatedAt: NOW,
      ...over,
    });
    const newProfile = async (): Promise<string> =>
      (await insert('ResellerProfile', profile()))['id'] as string;

    it('holds one YouTube connection per reseller, of that platform only', async () => {
      const resellerId = await newProfile();
      await insert('ResellerPlatformConnection', connection(resellerId));
      expect(
        await sqlstate(() =>
          insert('ResellerPlatformConnection', connection(resellerId))
        )
      ).toBe(UNIQUE);
      expect(
        await sqlstate(async () =>
          insert(
            'ResellerPlatformConnection',
            connection(await newProfile(), { platform: 'TIKTOK' })
          )
        )
      ).toBe(CHECK);
      expect(
        await sqlstate(() =>
          insert('ResellerPlatformConnection', connection('nobody'))
        )
      ).toBe(FK);
    });

    it('cannot keep a token on a revoked connection, and restricts the profile delete', async () => {
      const resellerId = await newProfile();
      const row = await insert(
        'ResellerPlatformConnection',
        connection(resellerId)
      );
      const id = row['id'] as string;
      expect(
        await sqlstate(() =>
          update('ResellerPlatformConnection', id, { revokedAt: NOW })
        )
      ).toBe(CHECK);
      expect(
        await sqlstate(() =>
          update('ResellerPlatformConnection', id, {
            revokedAt: NOW,
            refreshTokenEncrypted: null,
          })
        )
      ).toBe('ok');
      expect(
        await sqlstate(() =>
          db.query(`DELETE FROM "ResellerProfile" WHERE "id" = $1`, [
            resellerId,
          ])
        )
      ).toBe(RESTRICT);
    });

    it('defaults a review to the recording only, and checks the new fields', async () => {
      const g = await seedReseller();
      const newReview = async (over: Row = {}): Promise<Row> => {
        const v = await insert('ResellerVideoSubmission', {
          id: uid('vid'),
          resellerId: g.resellerId,
          contractId: g.contractId,
          platform: 'YOUTUBE_SHORTS',
          title: 'Short',
          updatedAt: NOW,
        });
        const c = await insert('ResellerViewBonusClaim', {
          id: uid('clm'),
          videoSubmissionId: v['id'],
          resellerId: g.resellerId,
          contractId: g.contractId,
          analyticsCapturedAt: NOW,
          screenshotSha256: randomBytes(32).toString('hex'),
          evidenceType: 'VIDEO',
          ratePer1kUsd: '1.50',
          capUsd: '30.00',
          bonusGeoMode: 'VIEWS_AND_GEO',
          updatedAt: NOW,
        });
        return insert('ResellerBonusAiReview', {
          id: uid('air'),
          claimId: c['id'],
          updatedAt: NOW,
          ...over,
        });
      };
      await expect(newReview()).resolves.toMatchObject({
        verificationSource: 'VIDEO_AI',
        apiStatus: 'NOT_APPLICABLE',
        apiOrganicViews: null,
      });
      await expectAll(CHECK, [
        ['source', () => newReview({ verificationSource: 'GUESS' })],
        ['status', () => newReview({ apiStatus: 'DONE' })],
        ['views', () => newReview({ apiOrganicViews: -1 })],
        ['geo', () => newReview({ apiTargetGeoSharePct: '100.01' })],
      ]);
    });
  });

  describe('View Bonus v2 M4: monthly Wise payout tables', () => {
    const batch = (over: Row = {}): Row => ({
      id: uid('pbt'),
      batchNumber: uid('RSL-WISE'),
      periodKey: '2027-01',
      method: 'WISE',
      status: 'DRAFT',
      totalUsd: '20.00',
      itemCount: 1,
      createdBy: 'SYSTEM_CRON',
      updatedAt: NOW,
      ...over,
    });
    const item = (
      batchId: string,
      resellerId: string,
      over: Row = {}
    ): Row => ({
      id: uid('pit'),
      batchId,
      resellerId,
      payoutMethod: 'WISE',
      amountUsd: '20.00',
      claimIds: [],
      status: 'PENDING',
      updatedAt: NOW,
      ...over,
    });
    const paidClaim = async (
      g: { resellerId: string; contractId: string },
      reference: string,
      payoutItemId: string | null
    ): Promise<Row> => {
      const v = await insert('ResellerVideoSubmission', {
        id: uid('vid'),
        resellerId: g.resellerId,
        contractId: g.contractId,
        platform: 'TIKTOK',
        title: 'Video',
        updatedAt: NOW,
      });
      return insert('ResellerViewBonusClaim', {
        id: uid('clm'),
        videoSubmissionId: v['id'],
        resellerId: g.resellerId,
        contractId: g.contractId,
        analyticsCapturedAt: NOW,
        screenshotSha256: randomBytes(32).toString('hex'),
        reportedOrganicViews: 12_000,
        ratePer1kUsd: '1.50',
        capUsd: '30.00',
        bonusGeoMode: 'VIEWS_ONLY',
        status: 'PAID',
        calculatedBonusUsd: '10.00',
        payoutReference: reference,
        payoutItemId,
        paidAt: NOW,
        updatedAt: NOW,
      });
    };

    it('lets claims of one batch share a transfer reference, but never two manual payments (R5)', async () => {
      const g = await seedReseller();
      // a month nothing else uses: (method, periodKey) is unique across runs
      const b = await insert(
        'ResellerPayoutBatch',
        batch({ periodKey: `${randomInt(3000, 9999)}-01` })
      );
      const i = await insert(
        'ResellerPayoutItem',
        item(b['id'] as string, g.resellerId)
      );
      const transfer = uid('transfer');
      await paidClaim(g, transfer, i['id'] as string);
      await paidClaim(g, transfer, i['id'] as string);
      const manual = uid('manual');
      await paidClaim(g, manual, null);
      expect(await sqlstate(() => paidClaim(g, manual, null))).toBe(UNIQUE);
    });

    it('allows one batch per method and month (R16), with the CHECKs of each table', async () => {
      const g = await seedReseller();
      const periodKey = `${randomInt(3000, 9999)}-02`;
      const b = await insert('ResellerPayoutBatch', batch({ periodKey }));
      await expectAll(UNIQUE, [
        [
          'same month',
          () => insert('ResellerPayoutBatch', batch({ periodKey })),
        ],
      ]);
      await expectAll(CHECK, [
        [
          'period',
          () => insert('ResellerPayoutBatch', batch({ periodKey: '2027-13' })),
        ],
        [
          'method',
          () => insert('ResellerPayoutBatch', batch({ method: 'SKRILL' })),
        ],
        [
          'status',
          () => insert('ResellerPayoutBatch', batch({ status: 'PAID' })),
        ],
        [
          'item status',
          () =>
            insert(
              'ResellerPayoutItem',
              item(b['id'] as string, g.resellerId, { status: 'X' })
            ),
        ],
        [
          'item amount',
          () =>
            insert(
              'ResellerPayoutItem',
              item(b['id'] as string, g.resellerId, { amountUsd: '0' })
            ),
        ],
        [
          'paid without reference',
          () =>
            insert(
              'ResellerPayoutItem',
              item(b['id'] as string, g.resellerId, { status: 'PAID' })
            ),
        ],
      ]);
    });

    it('keeps a payout item while a claim points at it (ON DELETE RESTRICT)', async () => {
      const g = await seedReseller();
      const b = await insert(
        'ResellerPayoutBatch',
        batch({ periodKey: `${randomInt(3000, 9999)}-03` })
      );
      const i = await insert(
        'ResellerPayoutItem',
        item(b['id'] as string, g.resellerId)
      );
      await paidClaim(g, uid('ref'), i['id'] as string);
      expect(
        await sqlstate(() =>
          db.query(`DELETE FROM "ResellerPayoutItem" WHERE "id" = $1`, [
            i['id'],
          ])
        )
      ).toBe(RESTRICT);
    });
  });

  describe('reseller_audit_append_only', () => {
    const auditRow = (resellerId: string | null): Row => ({
      id: uid('aud'),
      resellerId,
      actorId: 'admin-1',
      actorRole: 'ADMIN',
      action: 'TEST',
      entityType: 'ResellerProfile',
      entityId: resellerId ?? 'none',
      metadata: { run: RUN },
    });

    it('refuses UPDATE, DELETE and TRUNCATE of an audit row', async () => {
      const p = await insert('ResellerProfile', profile());
      const row = await insert('ResellerAuditLog', auditRow(p['id'] as string));
      expect(
        await sqlstate(() =>
          update('ResellerAuditLog', row['id'] as string, { action: 'EDITED' })
        )
      ).toBe(RESTRICT);
      expect(
        await sqlstate(() =>
          db.query(`DELETE FROM "ResellerAuditLog" WHERE "id" = $1`, [
            row['id'],
          ])
        )
      ).toBe(RESTRICT);
      expect(
        await sqlstate(() => db.query(`TRUNCATE "ResellerAuditLog"`))
      ).toBe(RESTRICT);
      const { rows } = await db.query(
        `SELECT "action" FROM "ResellerAuditLog" WHERE "id" = $1`,
        [row['id']]
      );
      expect(rows).toEqual([{ action: 'TEST' }]);
    });

    it('refuses to re-point an audit row, or to null resellerId together with another change', async () => {
      const p = await insert('ResellerProfile', profile());
      const q = await insert('ResellerProfile', profile());
      const id = (
        await insert('ResellerAuditLog', auditRow(p['id'] as string))
      )['id'] as string;
      expect(
        await sqlstate(() =>
          update('ResellerAuditLog', id, { resellerId: q['id'] })
        )
      ).toBe(RESTRICT);
      expect(
        await sqlstate(() =>
          update('ResellerAuditLog', id, { resellerId: null, action: 'EDITED' })
        )
      ).toBe(RESTRICT);
    });

    it('lets ON DELETE SET NULL clear resellerId, keeping every other column', async () => {
      const p = await insert('ResellerProfile', profile());
      const row = await insert('ResellerAuditLog', auditRow(p['id'] as string));
      await db.query(`DELETE FROM "ResellerProfile" WHERE "id" = $1`, [
        p['id'],
      ]);
      const { rows } = await db.query(
        `SELECT * FROM "ResellerAuditLog" WHERE "id" = $1`,
        [row['id']]
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].resellerId).toBeNull();
      expect(rows[0].action).toBe('TEST');
      expect(rows[0].actorId).toBe('admin-1');
      expect(rows[0].metadata).toEqual({ run: RUN });
    });

    it('still refuses to delete a profile that has a contract (ON DELETE RESTRICT)', async () => {
      const g = await seedReseller();
      expect(
        await sqlstate(() =>
          db.query(`DELETE FROM "ResellerProfile" WHERE "id" = $1`, [
            g.resellerId,
          ])
        )
      ).toBe(RESTRICT);
    });
  });
});
