/**
 * @jest-environment node
 */

/**
 * Milestone 6d against a REAL PostgreSQL, through the real Prisma client and the real directory and
 * admin operations: the CHECK constraints of "ResellerPublicListing", the ON DELETE CASCADE, and the
 * browse / verify filters (status, live contract, published, country, pagination, handle lookup)
 * that the unit tests can only record. Also shows that money_svc holds no grant on the table.
 *
 * SKIPPED unless BOTH are set:
 *   CYCLE_PG_URL         a postgres URL on localhost or 127.0.0.1 (anything else is refused)
 *   CYCLE_PG_ALLOW_WIPE  "yes": it INSERTS rows (ids and handles carry a random run id) and deletes
 *                        only the rows it created
 * The database needs the Reseller migrations of Milestones 1, 6a, 6c and 6d (the profile and
 * contract tables, the application table the admin view reads, and the listing table). Apply the
 * migration FILES with psql on a scratch PostgreSQL 18 (see reseller-migration.pg.spec.ts).
 * Run: CYCLE_PG_URL=... CYCLE_PG_ALLOW_WIPE=yes npx jest --testMatch '**\/__tests__/lib/reseller/directory.pg.spec.ts' --coverage=false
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
jest.mock('@/lib/auth/session', () => ({
  requireAuth: jest.fn(),
  requireAdmin: jest.fn(),
}));
jest.mock('@/lib/money-service/write-routes', () => ({
  MoneyServiceError: class extends Error {},
  forwardWriteRequestToMoneyService: jest.fn(),
}));
jest.mock('@/lib/reseller/config', () => ({
  isResellerProgramEnabled: jest.fn(async () => true),
  ResellerPricingUnsetError: class extends Error {},
  resellerPricingUnsetBody: () => ({}),
}));

import { prisma } from '@/lib/db/prisma';
import {
  directoryQuerySchema,
  listDirectoryCountries,
  searchDirectory,
} from '@/lib/reseller/directory';
import {
  getPublicListingAdminView,
  updatePublicListing,
} from '@/lib/reseller/public-listing-ops';

const URL = process.env['CYCLE_PG_URL'] ?? '';
const enabled = URL !== '' && process.env['CYCLE_PG_ALLOW_WIPE'] === 'yes';
if (
  enabled &&
  !/^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1):\d+\//.test(URL)
) {
  throw new Error('CYCLE_PG_URL must point at localhost or 127.0.0.1');
}
const suite = enabled ? describe : describe.skip;

const RUN = randomBytes(3).toString('hex').toUpperCase();
const DAY = 86_400_000;

suite('the public reseller directory on PostgreSQL', () => {
  let db: Client;
  const created: string[] = [];
  const admin = `${RUN}-admin`;
  let seq = 0;

  /** A reseller with an optional contract; the handle is `T<RUN><n>` (<= 12 chars, upper case). */
  async function seed(opts: {
    status?: string;
    country?: string;
    contract?: 'live' | 'expired-active' | 'terminated' | 'scheduled' | 'none';
    handle?: string;
  }): Promise<{ id: string; handle: string }> {
    seq += 1;
    const id = `${RUN}-res-${seq}`;
    const handle = opts.handle ?? `T${RUN}${seq}`;
    await db.query(
      `INSERT INTO "ResellerProfile"
        ("id","userId","partnerHandle","fullLegalName","country","primaryChannelUrl","primaryPlatform",
         "contactEmail","messagingChannel","messagingHandle","utmUrl","payoutMethod","status","createdBy","updatedAt")
       VALUES ($1,$2,$3,'SENTINEL LEGAL NAME',$4,'https://tiktok.com/@x','TIKTOK',
               'sentinel@example.com','LINE','@private','https://davintrade.com/x','WISE',$5,'seed',now())`,
      [
        id,
        `${RUN}-user-${seq}`,
        handle,
        opts.country ?? 'TH',
        opts.status ?? 'ACTIVE',
      ]
    );
    created.push(id);
    const contract = opts.contract ?? 'live';
    if (contract !== 'none') {
      const now = Date.now();
      const spec = {
        live: ['ACTIVE', now - 90 * DAY, now + 270 * DAY],
        'expired-active': ['ACTIVE', now - 400 * DAY, now - 35 * DAY],
        terminated: ['TERMINATED_BREACH', now - 200 * DAY, now + 100 * DAY],
        scheduled: ['SCHEDULED', now + 10 * DAY, now + 375 * DAY],
      }[contract] as [string, number, number];
      await insertContract(id, spec[0], new Date(spec[1]), new Date(spec[2]));
    }
    return { id, handle };
  }

  async function insertContract(
    resellerId: string,
    status: string,
    start: Date,
    end: Date
  ): Promise<void> {
    // Insert as DRAFT then move to the target state: the guard trigger seals a row after DRAFT.
    const cols = await db.query(
      `SELECT column_name, is_nullable, column_default, data_type FROM information_schema.columns
       WHERE table_name='ResellerContract' AND table_schema='public'`
    );
    const required = cols.rows
      .filter((c) => c.is_nullable === 'NO' && c.column_default === null)
      .map((c) => c.column_name as string);
    const values: Record<string, unknown> = {
      id: `${resellerId}-c`,
      contractNumber: `DT-RSL-${RUN}-${resellerId.slice(-1)}-${Math.floor(Math.random() * 1e6)}`,
      resellerId,
      startDate: start,
      endDate: end,
      status: 'DRAFT',
      pricingMode: 'CONTRACT_LOCKED',
      wholesalePriceUsd: '10.00',
      retailPriceUsd: '20.00',
      codeDurationDays: 30,
      initialBatchSize: 10,
      maxUnpaidCodes: 10,
      pendingCodeTtlDays: 14,
      remittanceSlaHours: 48,
      viewBonusRatePer1kUsd: '1.00',
      viewBonusCapUsd: '100.00',
      viewBonusWindowDays: 30,
      minGeoSharePct: '50.00',
      allowedPlatforms: JSON.stringify([
        'INSTAGRAM_REELS',
        'TIKTOK',
        'YOUTUBE_SHORTS',
      ]),
      bonusGeoMode: 'VIEWS_AND_GEO',
      bonusGeoPlatforms: JSON.stringify([
        'INSTAGRAM_REELS',
        'TIKTOK',
        'YOUTUBE_SHORTS',
      ]),
      bonusPayoutTerms: 'PER_CLAIM_7BD',
      bonusEvidenceMode: 'IMAGE_SCREENSHOT',
      bonusMinPayoutUsd: '0.00',
      eligibleCountries: JSON.stringify(['TH']),
      governingJurisdiction: 'Test Jurisdiction',
      localCourtVenue: 'Test Venue',
      agreementTemplateVersion: 'v3.1',
      agreementLanguage: 'EN',
      scheduleASha256: 'a'.repeat(64),
      signedAt: new Date(),
      signedDocumentKey: 'seed/none.pdf',
      createdBy: 'seed',
      updatedAt: new Date(),
    };
    const missing = required.filter((c) => !(c in values));
    if (missing.length) {
      // A required column this spec does not know yet: a short, explicit failure, not a guess.
      throw new Error(`seed: ResellerContract needs ${missing.join(', ')}`);
    }
    const names = Object.keys(values);
    await db.query(
      `INSERT INTO "ResellerContract" (${names.map((n) => `"${n}"`).join(',')})
       VALUES (${names.map((_, i) => `$${i + 1}`).join(',')})`,
      names.map((n) => values[n])
    );
    // The guard trigger allows DRAFT -> ACTIVE | SCHEDULED, then ACTIVE -> EXPIRED | TERMINATED_*.
    const path: Record<string, string[]> = {
      ACTIVE: ['ACTIVE'],
      SCHEDULED: ['SCHEDULED'],
      TERMINATED_BREACH: ['ACTIVE', 'TERMINATED_BREACH'],
    };
    for (const step of path[status] ?? []) {
      await db.query(
        step === 'TERMINATED_BREACH'
          ? `UPDATE "ResellerContract" SET "status"=$1, "terminatedAt"=now(), "terminatedBy"='seed',
               "terminatingParty"='COMPANY', "terminationReason"='seed' WHERE "id"=$2`
          : `UPDATE "ResellerContract" SET "status"=$1 WHERE "id"=$2`,
        [step, `${resellerId}-c`]
      );
    }
  }

  async function listing(
    resellerId: string,
    over: Partial<{
      isPublished: boolean;
      displayName: string | null;
      channel: string | null;
      handle: string | null;
      consent: boolean;
    }> = {}
  ): Promise<void> {
    const o = {
      isPublished: true,
      displayName: 'Brand ' + resellerId.slice(-2),
      channel: 'LINE',
      handle: '@brand' + resellerId.slice(-2),
      consent: true,
      ...over,
    };
    await db.query(
      `INSERT INTO "ResellerPublicListing"
        ("id","resellerId","isPublished","displayName","publicContactChannel","publicContactHandle",
         "consentedAt","updatedBy","updatedAt")
       VALUES ($1,$2,$3,$4,$5,$6,$7,'seed',now())`,
      [
        `${resellerId}-l`,
        resellerId,
        o.isPublished,
        o.displayName,
        o.channel,
        o.handle,
        o.consent ? new Date() : null,
      ]
    );
  }

  const query = (q: Record<string, string>) => directoryQuerySchema.parse(q);

  beforeAll(async () => {
    db = new Client({ connectionString: URL });
    await db.connect();
  });

  afterAll(async () => {
    if (created.length) {
      // Cascade clears the listings; the contracts are removed first (ON DELETE RESTRICT).
      await db.query(
        `DELETE FROM "ResellerPublicListing" WHERE "resellerId" = ANY($1)`,
        [created]
      );
      await db.query(`ALTER TABLE "ResellerContract" DISABLE TRIGGER USER`);
      await db.query(
        `DELETE FROM "ResellerContract" WHERE "resellerId" = ANY($1)`,
        [created]
      );
      await db.query(`ALTER TABLE "ResellerContract" ENABLE TRIGGER USER`);
      await db.query(`DELETE FROM "ResellerProfile" WHERE "id" = ANY($1)`, [
        created,
      ]);
    }
    await db.end();
    await (prisma as any).$disconnect?.();
  });

  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  describe('the table', () => {
    it('refuses a publish without recorded consent', async () => {
      const { id } = await seed({});
      await expect(
        listing(id, { isPublished: true, consent: false })
      ).rejects.toThrow(/ResellerPublicListing_consent_chk/);
    });

    it('refuses a chat app that is not one of the five, a lone channel or handle, a link, a space, an over-long handle or name', async () => {
      const bad = [
        { channel: 'SMS', handle: '@x' },
        { channel: 'LINE', handle: null },
        { channel: null, handle: '@x' },
        { channel: 'LINE', handle: 'https://line.me/x' },
        { channel: 'LINE', handle: '@two words' },
        { channel: 'LINE', handle: '@' + 'a'.repeat(100) },
        { displayName: 'n'.repeat(101) },
        { displayName: '' },
      ];
      for (const over of bad) {
        const { id } = await seed({});
        await expect(listing(id, over as never)).rejects.toThrow(
          /ResellerPublicListing_/
        );
      }
    });

    it('is 1:1 with the reseller (a second row is refused) and holds no private column', async () => {
      const { id } = await seed({});
      await listing(id);
      await expect(listing(id)).rejects.toThrow(/duplicate key/);
      const cols = await db.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name='ResellerPublicListing'`
      );
      expect(cols.rows.map((r) => r.column_name).sort()).toEqual(
        [
          'consentedAt',
          'createdAt',
          'displayName',
          'id',
          'isPublished',
          'publicContactChannel',
          'publicContactHandle',
          'resellerId',
          'updatedAt',
          'updatedBy',
        ].sort()
      );
    });

    it('cascades when the reseller row is deleted (and refuses a row for a reseller that does not exist)', async () => {
      await expect(
        db.query(
          `INSERT INTO "ResellerPublicListing" ("id","resellerId","updatedBy","updatedAt") VALUES ('x','nope','s',now())`
        )
      ).rejects.toThrow(/foreign key/);
      const { id } = await seed({ contract: 'none' });
      await listing(id);
      await db.query(`DELETE FROM "ResellerProfile" WHERE "id"=$1`, [id]);
      const left = await db.query(
        `SELECT 1 FROM "ResellerPublicListing" WHERE "resellerId"=$1`,
        [id]
      );
      expect(left.rowCount).toBe(0);
      created.splice(created.indexOf(id), 1);
    });

    it('money_svc holds no privilege on it (when the role exists)', async () => {
      const role = await db.query(
        `SELECT 1 FROM pg_roles WHERE rolname='money_svc'`
      );
      if (role.rowCount === 0) return; // scratch cluster without the role: nothing to prove
      const grant = await db.query(
        `SELECT has_table_privilege('money_svc','"ResellerPublicListing"','SELECT') AS s,
                has_table_privilege('money_svc','"ResellerPublicListing"','INSERT') AS i`
      );
      expect(grant.rows[0]).toEqual({ s: false, i: false });
    });
  });

  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  describe('browse', () => {
    it('lists only ACTIVE + live contract + published, in one country, never the others', async () => {
      // A private country keeps this test independent of any other rows in the scratch database.
      const country = 'ZW';
      const ok1 = await seed({ country });
      const ok2 = await seed({ country });
      const unpublished = await seed({ country });
      const suspended = await seed({ country, status: 'SUSPENDED' });
      const terminated = await seed({
        country,
        status: 'TERMINATED',
        contract: 'terminated',
      });
      const pending = await seed({
        country,
        status: 'PENDING_ONBOARDING',
        contract: 'none',
      });
      const expired = await seed({ country, contract: 'expired-active' });
      const scheduled = await seed({ country, contract: 'scheduled' });
      const otherCountry = await seed({ country: 'ZM' });
      for (const r of [
        ok1,
        ok2,
        suspended,
        terminated,
        pending,
        expired,
        scheduled,
        otherCountry,
      ]) {
        await listing(r.id);
      }
      await listing(unpublished.id, { isPublished: false });

      const page = await searchDirectory(query({ country: 'zw' }));

      expect(page.mode).toBe('browse');
      expect(page.items.map((i) => i.partnerHandle).sort()).toEqual(
        [ok1.handle, ok2.handle].sort()
      );
      expect(page.total).toBe(2);
      for (const item of page.items) {
        expect(item.status).toBe('VERIFIED_ACTIVE');
        expect(item.displayName).toMatch(/^Brand /);
        expect(item.verifiedSinceYearMonth).toMatch(/^\d{4}-\d{2}$/);
      }
      expect(await listDirectoryCountries()).toEqual(
        expect.arrayContaining(['ZW', 'ZM'])
      );
    });

    it('pages with a stable order and never more than 24 per page', async () => {
      const country = 'KP';
      for (let i = 0; i < 30; i++) {
        const r = await seed({ country });
        await listing(r.id);
      }
      const first = await searchDirectory(query({ country }));
      const second = await searchDirectory(query({ country, page: '2' }));
      expect(first.items).toHaveLength(24);
      expect(second.items).toHaveLength(6);
      expect(first.total).toBe(30);
      expect(first.totalPages).toBe(2);
      const handles = [...first.items, ...second.items].map(
        (i) => i.partnerHandle
      );
      expect(new Set(handles).size).toBe(30);
      expect(handles).toEqual([...handles].sort());
    });
  });

  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  describe('verify by handle', () => {
    it('answers SUSPENDED and NO_LONGER_AUTHORIZED with only handle, country and status', async () => {
      const suspended = await seed({ country: 'LK', status: 'SUSPENDED' });
      const terminated = await seed({
        country: 'LK',
        status: 'TERMINATED',
        contract: 'terminated',
      });
      const expired = await seed({ country: 'LK', contract: 'expired-active' });
      for (const r of [suspended, terminated, expired]) await listing(r.id);

      const results = await Promise.all(
        [suspended, terminated, expired].map((r) =>
          searchDirectory(query({ q: `@${r.handle.toLowerCase()}` }))
        )
      );

      expect(results.map((p) => p.items[0])).toEqual([
        { partnerHandle: suspended.handle, country: 'LK', status: 'SUSPENDED' },
        {
          partnerHandle: terminated.handle,
          country: 'LK',
          status: 'NO_LONGER_AUTHORIZED',
        },
        {
          partnerHandle: expired.handle,
          country: 'LK',
          status: 'NO_LONGER_AUTHORIZED',
        },
      ]);
      for (const p of results) {
        expect(JSON.stringify(p)).not.toMatch(
          /Brand|@brand|SENTINEL|sentinel|tiktok/i
        );
      }
    });

    it('says nothing for a partner still in onboarding, and for an unknown handle', async () => {
      const pending = await seed({
        status: 'PENDING_ONBOARDING',
        contract: 'none',
      });
      await listing(pending.id);
      expect(
        (await searchDirectory(query({ q: pending.handle }))).items
      ).toEqual([]);
      expect(
        (await searchDirectory(query({ q: '@nosuchhandle' }))).items
      ).toEqual([]);
    });

    it('shows a verified but unpublished handle as handle, country and status only', async () => {
      const r = await seed({ country: 'LK' });
      await listing(r.id, { isPublished: false });
      expect((await searchDirectory(query({ q: r.handle }))).items).toEqual([
        { partnerHandle: r.handle, country: 'LK', status: 'VERIFIED_ACTIVE' },
      ]);
    });

    it('finds the exact handle regardless of the country filter, then published substring matches after it', async () => {
      const exact = await seed({ country: 'MM', handle: `ZQ${RUN}` });
      const longer = await seed({ country: 'MM', handle: `ZQ${RUN}X` });
      const hidden = await seed({ country: 'MM', handle: `ZQ${RUN}Y` });
      await listing(exact.id);
      await listing(longer.id);
      await listing(hidden.id, { isPublished: false });

      const page = await searchDirectory(
        query({ q: `@zq${RUN.toLowerCase()}`, country: 'TH' })
      );
      // the country filter does not hide the exact one; it does narrow the substring list
      expect(page.items.map((i) => i.partnerHandle)).toEqual([exact.handle]);

      const all = await searchDirectory(
        query({ q: `@zq${RUN.toLowerCase()}`, country: 'MM' })
      );
      expect(all.items.map((i) => i.partnerHandle)).toEqual([
        exact.handle,
        longer.handle,
      ]);
      expect(all.total).toBe(2);
    });

    it('matches a published display name, case-insensitively', async () => {
      const r = await seed({ country: 'MM' });
      await listing(r.id, { displayName: `Zebra Gold ${RUN}` });
      const page = await searchDirectory(
        query({ q: `zebra gold ${RUN.toLowerCase()}` })
      );
      expect(page.items.map((i) => i.partnerHandle)).toEqual([r.handle]);
    });
  });

  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  describe('admin control', () => {
    it('publishes only with consent, writes an audit row, and the directory then shows the card', async () => {
      const r = await seed({ country: 'BT' });

      await expect(
        updatePublicListing(
          r.id,
          {
            isPublished: true,
            displayName: 'Brand X',
            publicContactChannel: 'LINE',
            publicContactHandle: '@brandx',
          },
          admin,
          '203.0.113.1'
        )
      ).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
      expect((await searchDirectory(query({ country: 'BT' }))).items).toEqual(
        []
      );

      const view = await updatePublicListing(
        r.id,
        {
          isPublished: true,
          displayName: 'Brand X',
          publicContactChannel: 'LINE',
          publicContactHandle: '@brandx',
          consentConfirmed: true,
        },
        admin,
        '203.0.113.1'
      );
      expect(view.listedInBrowse).toBe(true);
      expect(
        (await searchDirectory(query({ country: 'BT' }))).items
      ).toHaveLength(1);

      const audit = await db.query(
        `SELECT "action","actorRole","metadata" FROM "ResellerAuditLog" WHERE "resellerId"=$1`,
        [r.id]
      );
      expect(audit.rows).toHaveLength(1);
      expect(audit.rows[0].action).toBe('PUBLIC_LISTING_UPDATED');
      expect(JSON.stringify(audit.rows[0].metadata)).not.toMatch(
        /Brand X|brandx/
      );

      // Unpublish: gone from the browse list at once, still answered by handle (minimal).
      await updatePublicListing(
        r.id,
        {
          isPublished: false,
          displayName: 'Brand X',
          publicContactChannel: 'LINE',
          publicContactHandle: '@brandx',
        },
        admin,
        null
      );
      expect((await searchDirectory(query({ country: 'BT' }))).items).toEqual(
        []
      );
      expect((await getPublicListingAdminView(r.id)).preview).toEqual({
        partnerHandle: r.handle,
        country: 'BT',
        status: 'VERIFIED_ACTIVE',
      });
    });
  });
});
