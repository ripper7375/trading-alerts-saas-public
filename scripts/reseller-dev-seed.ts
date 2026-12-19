#!/usr/bin/env tsx
/**
 * DEV / STAGING ONLY. Seeds a funded reseller and a few ACTIVE pass codes so that `/redeem` and
 * `POST /api/reseller/redeem` can be exercised end to end before the admin console exists (M3).
 *
 * Nothing is written unless you pass `--apply`. Everything is read from the shell environment,
 * never from a .env file:
 *
 *   export DATABASE_URL='postgresql://...'      # a LOCAL scratch database, or a staging clone
 *
 *   npx tsx scripts/reseller-dev-seed.ts                          # dry run: says what it would do
 *   npx tsx scripts/reseller-dev-seed.ts --apply                  # a localhost / 127.0.0.1 database
 *   npx tsx scripts/reseller-dev-seed.ts --apply --confirm-host=<host:port> --allow-staging
 *                                                                 # a staging database
 *   --codes=N      number of ACTIVE codes (1..20, default 3)
 *   --days=N       duration of each code in days (1..365, default 30)
 *
 * Guards (it refuses, and writes nothing, when any fails):
 *   - NODE_ENV, VERCEL_ENV or RAILWAY_ENVIRONMENT_NAME says production;
 *   - the database is not on localhost / 127.0.0.1 / ::1 and `--allow-staging` and a matching
 *     `--confirm-host=<host:port>` are not both given (the script prints the host first, so a
 *     wrong DATABASE_URL in the shell stops at the confirmation, not after the writes);
 *   - the schema lacks the Reseller tables (migration 20261216000000 is not applied).
 *
 * What it writes (every row is tagged `dev-seed` and carries a random run id; it never updates or
 * deletes an existing row except the SystemConfig switch it turns on):
 *   - a creator User, a ResellerProfile, a signed ACTIVE ResellerContract, a ResellerCodeBatch,
 *     a CONFIRMED ResellerSettlement for the codes, and N ACTIVE ResellerCodes;
 *   - SystemConfig `reseller_program_enabled = true` (the redemption master switch).
 *
 * It prints the codes. They are test codes in a test database: redeem them with any OTHER signed-in
 * account (the creator account is refused by design: SELF_REDEMPTION_FORBIDDEN).
 *
 * Imports no `server-only` module (the code generator is pure), so it needs no
 * `scripts/server-only-stub.js`.
 */

import { randomBytes } from 'crypto';

import { PrismaClient } from '.prisma/non-market-client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

import { generateResellerCode } from '../lib/reseller/code-generator';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function flag(name: string): string | true | undefined {
  const hit = process.argv
    .slice(2)
    .find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return undefined;
  return hit.includes('=') ? hit.slice(hit.indexOf('=') + 1) : true;
}

function intFlag(
  name: string,
  fallback: number,
  min: number,
  max: number
): number {
  const raw = flag(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`--${name} must be an integer between ${min} and ${max}`);
  }
  return n;
}

function fail(message: string): never {
  console.error(`reseller-dev-seed: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  const url = process.env['DATABASE_URL'];
  if (!url) fail('DATABASE_URL is not set in the shell.');

  const production = [
    process.env['NODE_ENV'],
    process.env['VERCEL_ENV'],
    process.env['RAILWAY_ENVIRONMENT_NAME'],
  ].some((v) => v?.toLowerCase() === 'production');
  if (production) fail('this shell says production. Refusing.');

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return fail('DATABASE_URL is not a valid URL.');
  }
  const host = parsed.hostname;
  const hostPort = `${host}:${parsed.port || '5432'}`;
  const local = LOCAL_HOSTS.has(host);
  const apply = flag('apply') === true;
  const codes = intFlag('codes', 3, 1, 20);
  const days = intFlag('days', 30, 1, 365);

  console.log(`Database host: ${hostPort} (${local ? 'local' : 'REMOTE'})`);
  console.log(
    `Plan: 1 creator, 1 funded contract, ${codes} ACTIVE code(s) of ${days} day(s), switch on.`
  );

  if (!local) {
    if (flag('allow-staging') !== true || flag('confirm-host') !== hostPort) {
      fail(
        `the database is not local. Pass --allow-staging and --confirm-host=${hostPort} to confirm it is a staging database.`
      );
    }
  }
  if (!apply) {
    console.log('Dry run: nothing written. Add --apply to write.');
    return;
  }

  const pool = new Pool({
    connectionString: url,
    max: 2,
    ...(local ? {} : { ssl: { rejectUnauthorized: false } }),
  });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  try {
    const present = await pool.query(
      `SELECT to_regclass('"ResellerCode"') AS t`
    );
    if (!present.rows[0]?.t) {
      fail(
        'the Reseller tables do not exist here: apply migration 20261216000000 first.'
      );
    }

    const { creatorId, made } = await prisma.$transaction(
      async (tx) => {
        const run = randomBytes(4).toString('hex');
        const now = new Date();
        const handle = `D${run}`.toUpperCase().slice(0, 12);
        const wholesale = '8.00';

        const creator = await tx.user.create({
          data: {
            email: `dev-seed-creator-${run}@example.test`,
            name: 'Dev Seed Creator',
          },
          select: { id: true },
        });
        const profile = await tx.resellerProfile.create({
          data: {
            userId: creator.id,
            partnerHandle: handle,
            fullLegalName: 'Dev Seed Creator',
            country: 'TH',
            primaryChannelUrl: 'https://example.test/dev-seed',
            primaryPlatform: 'TIKTOK',
            contactEmail: `dev-seed-creator-${run}@example.test`,
            messagingChannel: 'LINE',
            messagingHandle: '@dev-seed',
            utmUrl: 'https://example.test/?utm_source=dev-seed',
            payoutMethod: 'SKRILL',
            createdBy: 'dev-seed',
          },
          select: { id: true },
        });
        const contract = await tx.resellerContract.create({
          data: {
            contractNumber: `DT-RSL-DEV-${run}`,
            resellerId: profile.id,
            startDate: now,
            endDate: new Date(now.getTime() + 365 * 86_400_000),
            pricingMode: 'CONTRACT_LOCKED',
            wholesalePriceUsd: wholesale,
            retailPriceUsd: '20.00',
            codeDurationDays: days,
            initialBatchSize: 5,
            maxUnpaidCodes: 10,
            pendingCodeTtlDays: 90,
            remittanceSlaHours: 48,
            viewBonusRatePer1kUsd: '1.50',
            viewBonusCapUsd: '30.00',
            viewBonusWindowDays: 30,
            minGeoSharePct: '50.01',
            eligibleCountries: ['TH'],
            governingJurisdiction: 'dev-seed',
            localCourtVenue: 'dev-seed',
            agreementTemplateVersion: 'dev-seed',
            agreementLanguage: 'EN',
            scheduleASha256: 'd'.repeat(64),
            createdBy: 'dev-seed',
          },
          select: { id: true },
        });
        await tx.resellerContract.update({
          where: { id: contract.id },
          data: {
            signedAt: now,
            signedDocumentKey: `reseller-contracts/dev-seed/${run}.pdf`,
            status: 'ACTIVE',
          },
        });
        const batch = await tx.resellerCodeBatch.create({
          data: {
            resellerId: profile.id,
            contractId: contract.id,
            batchLabel: `DEV-${run}`,
            codeCount: codes,
            issuedBy: 'dev-seed',
          },
          select: { id: true },
        });
        const settlement = await tx.resellerSettlement.create({
          data: {
            reference: `RSDEV${run}`.toUpperCase(),
            resellerId: profile.id,
            contractId: contract.id,
            paymentMethod: 'SKRILL',
            codeCount: codes,
            unitWholesalePriceUsd: wholesale,
            totalAmountUsd: (Number(wholesale) * codes).toFixed(2),
            currency: 'USD',
            priceSource: 'CONTRACT_LOCKED',
            priceResolvedAt: now,
          },
          select: { id: true },
        });
        await tx.resellerSettlement.update({
          where: { id: settlement.id },
          data: {
            status: 'CONFIRMED',
            amountReceivedUsd: (Number(wholesale) * codes).toFixed(2),
            paidAt: now,
            verifiedBy: 'dev-seed',
            verifiedAt: now,
            externalTransactionRef: `dev-seed-${run}`,
          },
        });

        const made: string[] = [];
        for (let i = 1; i <= codes; i += 1) {
          const code = generateResellerCode(handle);
          const row = await tx.resellerCode.create({
            data: {
              code,
              sequenceLabel: `${handle}-${String(i).padStart(3, '0')}`,
              resellerId: profile.id,
              contractId: contract.id,
              batchId: batch.id,
              durationDays: days,
              pendingExpiresAt: new Date(now.getTime() + 90 * 86_400_000),
            },
            select: { id: true },
          });
          await tx.resellerCode.update({
            where: { id: row.id },
            data: {
              status: 'ACTIVE',
              settlementId: settlement.id,
              settledWholesalePriceUsd: wholesale,
              unlockedAt: now,
              unlockedBy: 'dev-seed',
            },
          });
          made.push(code);
        }

        await tx.systemConfig.upsert({
          where: { key: 'reseller_program_enabled' },
          update: { value: 'true', updatedBy: 'dev-seed' },
          create: {
            key: 'reseller_program_enabled',
            value: 'true',
            valueType: 'boolean',
            category: 'reseller',
            description: 'Master switch for code redemption (dev seed).',
            updatedBy: 'dev-seed',
          },
        });
        return { creatorId: creator.id, made };
      },
      { timeout: 60_000 }
    );

    console.log(`\nCreator (cannot redeem its own codes): ${creatorId}`);
    console.log('ACTIVE codes (redeem with any other signed-in account):');
    for (const code of made) console.log(`  ${code}`);
    console.log(
      '\nOpen /redeem (or /th/redeem), or  /redeem?code=<code>  to see it scrubbed from the address.'
    );
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    'reseller-dev-seed failed:',
    error instanceof Error ? error.message : String(error)
  );
  process.exit(1);
});
