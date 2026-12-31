/**
 * UB-5b: what a termination puts on the block list, and what its undo takes off again.
 *
 * The database is the in-memory fake of `user-ban.service.spec.ts`; `user-ban.pg.spec.ts` covers
 * the same writes on a real PostgreSQL. Hashes of the device and address are copied from the rows;
 * those of the e-mail address and the social account are made with a test key ring.
 */

import { randomBytes } from 'crypto';

import { HttpException } from '@nestjs/common';
import { identityValue } from '@trading-alerts/types/user-ban';
import { parseKeyring } from '@trading-alerts/types/user-ban-server';

import {
  createFakeRedis,
  createFakeResellerStore,
  createUserBanDbFake,
  type Row,
  type UserBanDbFake,
} from '../../test/user-ban-db-fake';
import { clearUserActiveCache } from '../auth/user-active.util';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';

import type { BanBillingService } from './ban-billing.service';
import { BanGateService } from './ban-gate.service';
import type { ResellerProfileStore } from './reseller-profile.store';
import { UserBanConfigService } from './user-ban-config.service';
import { UserBanService } from './user-ban.service';

const DAY_MS = 86_400_000;
const KEYRING = JSON.stringify({
  active: 'k1',
  keys: { k1: randomBytes(32).toString('base64') },
});
const hashOf = (value: string): string =>
  parseKeyring({ UB_KEYRING: KEYRING }).hmacIdentifier(value).hash;

const ALL_KINDS = [
  'DEVICE_ID',
  'DEVICE_FP',
  'EMAIL',
  'OAUTH_SUBJECT',
  'IP',
] as const;

const account = (id: string, extra: Row = {}): Row => ({
  id,
  email: `${id}@example.com`,
  role: 'USER',
  tier: 'FREE',
  accountStatus: 'ACTIVE',
  isActive: true,
  deletedAt: null,
  sessionVersion: 0,
  ...extra,
});

const device = (didHash: string, extra: Row = {}): Row => ({
  didHash,
  kid: 'k0',
  fpHash: null,
  osFamily: 'windows',
  browser: 'chrome',
  ...extra,
});

const link = (didHash: string, userId: string, extra: Row = {}): Row => ({
  didHash,
  userId,
  kid: 'k0',
  ipHash: null,
  lastSeenAt: new Date(),
  ...extra,
});

interface Harness {
  db: UserBanDbFake;
  service: UserBanService;
}

/** `u1` is the account to terminate; the others share some of what it used. */
function harness(settings: Row[] = []): Harness {
  const db = createUserBanDbFake({
    systemConfig: settings,
    user: [
      account('u1', { email: 'J.ane+x@GoogleMail.com' }),
      account('u2'),
      account('u3'),
      account('u4'),
      account('u5', { accountStatus: 'BANNED' }),
      account('u6'),
      account('u7', { email: 'jane@gmail.com' }),
      account('u8'),
      account('u9'),
      account('admin1', { role: 'ADMIN', twoFactorEnabled: true }),
      account('admin2', { role: 'ADMIN', twoFactorEnabled: true }),
    ],
    account: [{ userId: 'u1', provider: 'google', providerAccountId: '1001' }],
    deviceRecord: [
      device('d1', { fpHash: 'f1' }),
      device('d8', { fpHash: 'f1' }),
      // The same browser digest on another system is another machine.
      device('d9', { fpHash: 'f1', osFamily: 'linux' }),
    ],
    deviceUserLink: [
      link('d1', 'u1', { ipHash: 'i1' }),
      link('d1', 'u2'),
      link('d3', 'u3', { ipHash: 'i1' }),
      link('d4', 'u4', { ipHash: 'i1' }),
      link('d5', 'u5', { ipHash: 'i1' }),
      link('d6', 'u6', {
        ipHash: 'i1',
        lastSeenAt: new Date(Date.now() - 100 * DAY_MS),
      }),
      link('d8', 'u8'),
      link('d9', 'u9'),
    ],
  });
  const redis = createFakeRedis();
  const prisma = db.prisma as unknown as PrismaService;
  return {
    db,
    service: new UserBanService(
      prisma,
      new UserBanConfigService(prisma),
      new BanGateService(prisma, redis.service as unknown as RedisService),
      createFakeResellerStore(db) as unknown as ResellerProfileStore,
      { reconcile: async () => 'none' } as unknown as BanBillingService
    ),
  };
}

async function bannedCase(
  settings: Row[] = []
): Promise<Harness & { ref: string }> {
  const h = harness(settings);
  const { caseRef } = await h.service.ban({
    userId: 'u1',
    actor: { type: 'ADMIN', id: 'admin1' },
    trigger: 'MANUAL_ADMIN',
    mode: 'manual',
    summary: 'Manual ban: abuse',
    reason: 'abuse',
  });
  return { ...h, ref: caseRef as string };
}

const terminate = (
  ref: string,
  block?: readonly string[],
  extra: { adminId?: string; expectedVersion?: number } = {}
) => ({
  caseRef: ref,
  adminId: extra.adminId ?? 'admin1',
  expectedVersion: extra.expectedVersion ?? 0,
  reason: 'repeated attacks',
  confirmation: `TERMINATE ${ref}`,
  stepUpToken: 'step-up-proof',
  ...(block && { block: [...block] as never }),
});

const undo = (ref: string) => ({
  caseRef: ref,
  adminId: 'admin1',
  expectedVersion: 1,
  stepUpToken: 'step-up-proof',
});

const listed = (h: Harness): Row[] => h.db.rows('blockedIdentity');
const kinds = (rows: Row[]): unknown[] => rows.map((row) => row['kind']).sort();

beforeEach(() => {
  process.env['UB_KEYRING'] = KEYRING;
  clearUserActiveCache();
});

afterAll(() => {
  delete process.env['UB_KEYRING'];
});

describe('the candidates of the Terminate dialog', () => {
  it('counts the other active accounts seen with each in the last 90 days', async () => {
    const h = await bannedCase();

    await expect(
      h.service.blockCandidates({ caseRef: h.ref })
    ).resolves.toEqual({
      candidates: [
        { kind: 'DEVICE_ID', others: 1, suggested: true },
        { kind: 'DEVICE_FP', others: 2, suggested: true },
        { kind: 'EMAIL', others: 1, suggested: true },
        { kind: 'OAUTH_SUBJECT', others: 0, suggested: true },
        // Ticked only when nobody else uses the address.
        { kind: 'IP', others: 2, suggested: false },
      ],
    });
  });

  it('suggests an address nobody else uses, and offers only what it has', async () => {
    const h = await bannedCase();
    const links = h.db.rows('deviceUserLink');
    links.splice(0, links.length, link('d1', 'u1', { ipHash: 'i1' }) as Row);
    h.db.rows('account').splice(0);
    Object.assign(h.db.rows('user')[0] as Row, {
      email: 'twitter_77@twitter.placeholder',
    });

    await expect(
      h.service.blockCandidates({ caseRef: h.ref })
    ).resolves.toEqual({
      candidates: [
        { kind: 'DEVICE_ID', others: 0, suggested: true },
        { kind: 'DEVICE_FP', others: 0, suggested: true },
        { kind: 'IP', others: 0, suggested: true },
      ],
    });
  });

  it('answers for a case that does not exist', async () => {
    const h = await bannedCase();

    await expect(
      h.service.blockCandidates({ caseRef: 'BC-000000' })
    ).rejects.toBeInstanceOf(HttpException);
  });
});

describe('terminate writes the ticked entries', () => {
  it('writes each kind from the database, never from the request', async () => {
    const h = await bannedCase();
    const caseId = h.db.rows('userBanCase')[0]!['id'];
    const before = Date.now();

    await h.service.terminate(terminate(h.ref, ALL_KINDS));

    const byKind = Object.fromEntries(
      listed(h).map((row) => [row['kind'] as string, row])
    );
    expect(Object.keys(byKind).sort()).toEqual([...ALL_KINDS].sort());
    for (const row of listed(h)) {
      expect(row).toMatchObject({
        caseId,
        createdBy: 'admin1',
        revokedAt: null,
      });
    }
    expect(byKind['DEVICE_ID']).toMatchObject({
      valueHash: 'd1',
      kid: 'k0',
      shared: false,
      expiresAt: null,
    });
    expect(byKind['DEVICE_FP']).toMatchObject({
      valueHash: 'f1',
      osFamily: 'windows',
      shared: true,
      expiresAt: null,
    });
    expect(byKind['EMAIL']).toMatchObject({
      valueHash: hashOf(identityValue('email', 'jane@gmail.com')),
      kid: 'k1',
      shared: false,
    });
    expect(byKind['OAUTH_SUBJECT']).toMatchObject({
      valueHash: hashOf(identityValue('social', 'google:1001')),
      kid: 'k1',
      shared: false,
    });
    expect(byKind['IP']).toMatchObject({
      valueHash: 'i1',
      osFamily: 'windows',
      browser: 'chrome',
      shared: true,
    });
    // An address entry ends after a year.
    const life = (byKind['IP']!['expiresAt'] as Date).getTime() - before;
    expect(Math.round(life / DAY_MS)).toBeGreaterThanOrEqual(365);
    expect(Math.round(life / DAY_MS)).toBeLessThanOrEqual(366);
  });

  it('writes the ticked kinds and nothing else', async () => {
    const h = await bannedCase();

    await h.service.terminate(terminate(h.ref, ['EMAIL', 'DEVICE_ID']));

    expect(kinds(listed(h))).toEqual(['DEVICE_ID', 'EMAIL']);
    const terminated = h.db
      .rows('userBanAuditLog')
      .find((row) => row['action'] === 'TERMINATE');
    expect(terminated!['detail']).toMatchObject({
      blocked: ['DEVICE_ID', 'EMAIL'],
    });
    expect(JSON.stringify(terminated)).not.toContain('jane');
  });

  it('writes and reads nothing when nothing is ticked', async () => {
    const h = await bannedCase();

    await h.service.terminate(terminate(h.ref));

    expect(listed(h)).toEqual([]);
    expect(
      h.db.log.filter((line) =>
        /device|blockedIdentity|FROM "Account"/.test(line)
      )
    ).toEqual([]);
  });

  it('applies the ticks of the administrator who approves, not of the one who asked', async () => {
    const h = await bannedCase([
      {
        key: 'user_ban.terminate.required_approvals',
        value: '2',
      },
    ]);

    await h.service.terminate(terminate(h.ref, ALL_KINDS));
    expect(listed(h)).toEqual([]);

    await h.service.terminate(
      terminate(h.ref, ['EMAIL'], { adminId: 'admin2', expectedVersion: 1 })
    );
    expect(kinds(listed(h))).toEqual(['EMAIL']);
    expect(listed(h)[0]).toMatchObject({ createdBy: 'admin2' });
  });

  it('terminates nothing when an entry cannot be written', async () => {
    const h = await bannedCase();
    h.db.failNext('blockedIdentity.upsert');

    await expect(
      h.service.terminate(terminate(h.ref, ['DEVICE_ID']))
    ).rejects.toThrow('forced failure');

    expect(h.db.rows('user')[0]).toMatchObject({ accountStatus: 'BANNED' });
    expect(listed(h)).toEqual([]);
  });

  it('refuses, changing nothing, when an address cannot be hashed for want of a key', async () => {
    const h = await bannedCase();
    delete process.env['UB_KEYRING'];

    const failure = await h.service
      .terminate(terminate(h.ref, ['DEVICE_ID', 'EMAIL']))
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(HttpException);
    expect((failure as HttpException).getStatus()).toBe(503);
    expect((failure as HttpException).getResponse()).toMatchObject({
      error: 'BLOCKLIST_UNAVAILABLE',
    });
    expect(h.db.rows('user')[0]).toMatchObject({ accountStatus: 'BANNED' });
    expect(listed(h)).toEqual([]);
  });

  it('needs no key for what is already hashed', async () => {
    const h = await bannedCase();
    delete process.env['UB_KEYRING'];

    await h.service.terminate(terminate(h.ref, ['DEVICE_ID', 'IP']));

    expect(kinds(listed(h))).toEqual(['DEVICE_ID', 'IP']);
  });
});

describe('undoing a termination', () => {
  it('revokes the entries of the case in the same step', async () => {
    const h = await bannedCase();
    await h.service.terminate(terminate(h.ref, ALL_KINDS));
    listed(h).push({
      id: 'other-case',
      caseId: 'another',
      kind: 'EMAIL',
      valueHash: 'x',
      revokedAt: null,
    });

    await h.service.undoTerminate(undo(h.ref));

    const [mine, other] = [
      listed(h).filter((row) => row['caseId'] !== 'another'),
      listed(h).find((row) => row['caseId'] === 'another'),
    ];
    expect(mine).toHaveLength(5);
    for (const row of mine) {
      expect(row['revokedAt']).toBeInstanceOf(Date);
      expect(row['revokedBy']).toBe('admin1');
    }
    expect(other!['revokedAt']).toBeNull();
  });

  it('revives the ticked entries of a second termination without doubling them', async () => {
    const h = await bannedCase();
    await h.service.terminate(terminate(h.ref, ALL_KINDS));
    await h.service.undoTerminate(undo(h.ref));

    await h.service.terminate(
      terminate(h.ref, ['EMAIL'], { expectedVersion: 2 })
    );

    expect(listed(h)).toHaveLength(5);
    expect(kinds(listed(h).filter((row) => row['revokedAt'] === null))).toEqual(
      ['EMAIL']
    );
  });
});
