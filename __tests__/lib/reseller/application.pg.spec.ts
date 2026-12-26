/**
 * @jest-environment node
 */

/**
 * Milestone 6c against a REAL PostgreSQL, through the real ops and Prisma client: the partial
 * unique index, the named CHECK constraints, submit -> verify -> checklist -> approve -> onboard,
 * the append-only audit table, the retention purge and the absent money_svc / core_app grants.
 * R2 is mocked.
 *
 * SKIPPED unless BOTH are set:
 *   CYCLE_PG_URL         a postgres URL on localhost or 127.0.0.1 (anything else is refused)
 *   CYCLE_PG_ALLOW_WIPE  "yes": it EMPTIES the two application tables and inserts tagged rows
 * The database needs the whole migration history (`prisma migrate deploy`); for the grant test, the
 * `money_svc` and `core_app` roles from prisma/roles/roles.sql (it expects a database named
 * `railway`).
 * Run: CYCLE_PG_URL=... CYCLE_PG_ALLOW_WIPE=yes npx jest --testMatch '**\/__tests__/lib/reseller/application.pg.spec.ts' --coverage=false
 */

import { randomBytes } from 'crypto';

import { Client } from 'pg';

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => {
  const url = process.env['CYCLE_PG_URL'] ?? '';
  if (!url) return { prisma: {} };
  const { PrismaClient } = require('.prisma/non-market-client');
  const { PrismaPg } = require('@prisma/adapter-pg');
  return {
    prisma: new PrismaClient({
      adapter: new PrismaPg({ connectionString: url }),
    }),
  };
});
jest.mock('@/lib/storage/r2', () => ({
  putPrivateObject: jest.fn(async () => undefined),
  deleteObject: jest.fn(async () => undefined),
  getSignedObjectUrl: jest.fn(async () => 'https://signed.example/o'),
}));
jest.mock('@/lib/auth/session', () => ({
  requireAuth: jest.fn(),
  requireAdmin: jest.fn(),
}));

import { prisma } from '@/lib/db/prisma';
import {
  decideApplication,
  getApplication,
  onboardFromApplication,
  updateApplicationChecklist,
  verifyApplicationPhone,
} from '@/lib/reseller/application-admin-ops';
import {
  submitApplication,
  uploadKycDocument,
} from '@/lib/reseller/application-ops';
import { submitApplicationSchema } from '@/lib/reseller/application-schemas';
import { runResellerRetention } from '@/lib/reseller/retention';

import { makeTronAddress } from '../../helpers/tron-address';

const URL = process.env['CYCLE_PG_URL'] ?? '';
const enabled = URL !== '' && process.env['CYCLE_PG_ALLOW_WIPE'] === 'yes';
if (
  enabled &&
  !/^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1):\d+\//.test(URL)
) {
  throw new Error('CYCLE_PG_URL must point at localhost or 127.0.0.1');
}
const suite = enabled ? describe : describe.skip;

const RUN = randomBytes(4).toString('hex');
/** A new valid address each call: the schema checks the Base58Check checksum. */
const wallet = (): string => makeTronAddress(randomBytes(8).toString('hex'));

suite('reseller applications on PostgreSQL', () => {
  let db: Client;
  const admin = `${RUN}-admin`;

  const user = async (name: string): Promise<string> => {
    const id = `${RUN}-${name}`;
    await db.query(
      `INSERT INTO "User" ("id", "email", "emailVerified", "updatedAt")
       VALUES ($1, $2, now(), now())`,
      [id, `${id}@example.test`]
    );
    return id;
  };

  const submit = async (userId: string, over: Record<string, unknown> = {}) => {
    const ids: string[] = [];
    for (const document of ['id', 'bank', 'poa'] as const) {
      const bytes = Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(32)]);
      ids.push((await uploadKycDocument({ userId, document, bytes })).uploadId);
    }
    const data = submitApplicationSchema.parse({
      fullLegalName: 'Test Applicant',
      residentialAddress: '1 Test Road',
      country: 'TH',
      phone: '+66812345678',
      messagingChannel: 'LINE',
      messagingHandle: 'test',
      idNumber: `P${randomBytes(5).toString('hex')}`,
      socialChannelUrls: ['https://example.test/c'],
      registeredTronWallet: wallet(),
      bankName: 'Test Bank',
      bankBranch: '1',
      bankAccountHolder: 'Test Applicant',
      bankAccountNumber: String(Date.now()) + String(Math.random()).slice(2, 6),
      wiseAccount: 'wise@example.test',
      idUploadId: ids[0],
      bankUploadId: ids[1],
      poaUploadId: ids[2],
      utilityBillIssuedOn: new Date().toISOString().slice(0, 10),
      pdpaConsentAccepted: true,
      ...over,
    });
    await submitApplication({
      applicant: { userId, email: `${userId}@example.test` },
      data,
      ipAddress: null,
    });
    const row = await db.query(
      `SELECT "id" FROM "ResellerApplication" WHERE "userId" = $1
       ORDER BY "createdAt" DESC LIMIT 1`,
      [userId]
    );
    return row.rows[0].id as string;
  };

  /** A raw copy of an application row with some columns replaced. */
  const copyRow = (id: string, over: string) =>
    db.query(
      `INSERT INTO "ResellerApplication"
       SELECT (jsonb_populate_record(a, ${over})).*
       FROM "ResellerApplication" a WHERE a."id" = $1`,
      [id]
    );

  beforeAll(async () => {
    process.env['RESELLER_KYC_HMAC_KEY'] =
      'pg-test-pepper-0123456789abcdef-long';
    db = new Client({ connectionString: URL });
    await db.connect();
    await db.query('DELETE FROM "ResellerApplicationUpload"');
    await db.query('DELETE FROM "ResellerApplication"');
  });

  afterAll(async () => {
    await db.end();
    await prisma.$disconnect();
  });

  it('allows one open application per user, and a new one after a decision', async () => {
    const userId = await user('one');
    const id = await submit(userId);
    await expect(submit(userId)).rejects.toMatchObject({
      code: 'APPLICATION_OPEN',
    });
    await expect(
      copyRow(id, `jsonb_build_object('id', '${RUN}-dup')`)
    ).rejects.toMatchObject({
      code: '23505',
      constraint: 'ResellerApplication_open_per_user_key',
    });
    await decideApplication({
      id,
      adminId: admin,
      ipAddress: null,
      body: { decision: 'REJECT', rejectionReason: 'test' },
    });
    await expect(submit(userId)).resolves.toEqual(expect.any(String));
  });

  it.each([
    ['status', `"status" = 'WITHDRAWN'`],
    ['messagingChannel', `"messagingChannel" = 'WECHAT'`],
    ['secondaryChannel', `"secondaryMessagingChannel" = 'SMS'`],
    ['publicChannel', `"publicContactChannel" = 'SMS'`],
    ['country', `"country" = 'tha'`],
    ['wallet', `"registeredTronWallet" = 'T123'`],
    ['phoneCode', `"phoneVerificationCode" = 'DT-KYC-0O1I'`],
    ['phoneMethod', `"phoneVerificationMethod" = 'EMAIL'`],
    ['phoneVerified', `"phoneVerifiedAt" = now()`],
    ['phoneVerified', `"phoneVerifiedAt" = now(), "phoneVerifiedBy" = 'a'`],
    ['score', `"validationScore" = 101`],
    ['score', `"validationScore" = -1`],
    ['tier', `"validationTier" = 'GOLD'`],
  ])('refuses a row breaking the %s check', async (name, set) => {
    const id = await submit(
      await user(`chk-${randomBytes(3).toString('hex')}`)
    );
    await expect(
      db.query(`UPDATE "ResellerApplication" SET ${set} WHERE "id" = $1`, [id])
    ).rejects.toMatchObject({
      code: '23514',
      constraint: `ResellerApplication_${name}_chk`,
    });
  });

  it('refuses an unknown upload kind', async () => {
    await expect(
      db.query(
        `INSERT INTO "ResellerApplicationUpload"
         ("id", "userId", "kind", "objectKey", "sha256", "contentType")
         VALUES ('${RUN}-u', 'x', 'OTHER', '${RUN}-k', 'h', 'image/png')`
      )
    ).rejects.toMatchObject({
      constraint: 'ResellerApplicationUpload_kind_chk',
    });
  });

  it('verifies, approves and onboards through the real tables', async () => {
    const userId = await user('flow');
    const id = await submit(userId);
    await verifyApplicationPhone({
      id,
      adminId: admin,
      ipAddress: null,
      body: { method: 'LINE_CODE' },
    });
    await updateApplicationChecklist({
      id,
      adminId: admin,
      ipAddress: null,
      body: {
        items: {
          matchIdentity: { result: 'PASS' },
          matchBankHolder: { result: 'PASS' },
          matchIdBank: { result: 'PASS' },
        },
      },
    });
    await decideApplication({
      id,
      adminId: admin,
      ipAddress: null,
      body: { decision: 'APPROVE' },
    });
    const { resellerId } = await onboardFromApplication({
      id,
      adminId: admin,
      ipAddress: null,
      body: {
        partnerHandle: `A${RUN}`.slice(0, 12),
        primaryPlatform: 'TIKTOK',
        payoutMethod: 'WISE',
      },
    });
    const profile = await db.query(
      `SELECT "status", "userId", "contactEmail", "messagingChannel", "country",
              "registeredTronWallet" FROM "ResellerProfile" WHERE "id" = $1`,
      [resellerId]
    );
    const detail = await getApplication(id);
    expect(profile.rows[0]).toEqual({
      status: 'PENDING_ONBOARDING',
      userId,
      contactEmail: `${userId}@example.test`,
      messagingChannel: 'LINE',
      country: 'TH',
      registeredTronWallet: detail.registeredTronWallet,
    });
    expect(detail.linkedResellerId).toBe(resellerId);
    const audit = await db.query(
      `SELECT "action" FROM "ResellerAuditLog" WHERE "entityId" = $1`,
      [id]
    );
    expect(audit.rows.map((r) => r.action)).toEqual(
      expect.arrayContaining([
        'APPLICATION_SUBMITTED',
        'APPLICATION_PHONE_VERIFIED',
        'APPLICATION_CHECKLIST_UPDATED',
        'APPLICATION_APPROVED',
        'APPLICATION_PII_REVEALED',
        'APPLICATION_ONBOARDED',
      ])
    );
  });

  it('purges a rejected application after 90 days', async () => {
    const id = await submit(await user('purge'));
    await decideApplication({
      id,
      adminId: admin,
      ipAddress: null,
      body: { decision: 'REJECT', rejectionReason: 'test' },
    });
    const result = await runResellerRetention(
      new Date(Date.now() + 91 * 86_400_000)
    );
    expect(result.applicationsFailed).toBe(0);
    const row = await db.query(
      `SELECT "personalInfoEncrypted", "idNumberHmac", "bankAccountHmac",
              "idDocKey", "bankBookKey", "proofOfAddressKey", "messagingHandle",
              "piiPurgedAt" IS NOT NULL AS "purged"
       FROM "ResellerApplication" WHERE "id" = $1`,
      [id]
    );
    expect(row.rows[0]).toEqual({
      personalInfoEncrypted: null,
      idNumberHmac: null,
      bankAccountHmac: null,
      idDocKey: null,
      bankBookKey: null,
      proofOfAddressKey: null,
      messagingHandle: '[purged]',
      purged: true,
    });
  });

  it('grants money_svc and core_app nothing on either table', async () => {
    const roles = await db.query(
      `SELECT rolname FROM pg_roles WHERE rolname IN ('money_svc', 'core_app')`
    );
    expect(roles.rows).toHaveLength(2);
    for (const { rolname } of roles.rows) {
      for (const table of [
        'ResellerApplication',
        'ResellerApplicationUpload',
      ]) {
        const res = await db.query(
          `SELECT has_table_privilege($1, $2, 'SELECT, INSERT, UPDATE, DELETE') AS "any"`,
          [rolname, `"${table}"`]
        );
        expect([rolname, table, res.rows[0].any]).toEqual([
          rolname,
          table,
          false,
        ]);
      }
    }
  });
});
