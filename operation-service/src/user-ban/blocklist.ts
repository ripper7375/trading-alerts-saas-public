/**
 * What a terminated account puts on the sign-up block list (design §12.5, order UB-5b). Every
 * value comes from the database: the request names kinds only. Device and address hashes are
 * copied from the sign-up and sign-in record; the e-mail address and the social accounts are
 * hashed here. No identifier is stored, logged or returned.
 */

import type { Prisma } from '@prisma/client';
import {
  GMAIL_DOMAINS,
  TERMINATE_BLOCK_KINDS,
  canonicalEmail,
  identityValue,
  socialSubject,
  type TerminateBlockKind,
} from '@trading-alerts/types/user-ban';

/** "Other accounts seen with this" looks back this far. */
const RECENT_MS = 90 * 86_400_000;
/** At this many other accounts an entry counts half. */
const SHARED_AT = 2;
/** The address a social account without one is given: it identifies no mailbox. */
const PLACEHOLDER_EMAIL = '@twitter.placeholder';

type Client = Prisma.TransactionClient;

export interface BlockValue {
  kind: TerminateBlockKind;
  /** A hash already made, or the text still to be hashed. */
  stored?: { valueHash: string; kid: string };
  text?: string;
  osFamily: string | null;
  browser: string | null;
  /** Ids of other active accounts seen with it. */
  others: string[];
}

export interface BlockCandidate {
  kind: TerminateBlockKind;
  others: number;
  /** Whether the dialog ticks it. */
  suggested: boolean;
}

const ACTIVE = {
  accountStatus: 'ACTIVE',
  isActive: true,
  deletedAt: null,
} as const;

function firstOfEach<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Map<string, T>();
  for (const item of items) {
    if (!seen.has(key(item))) seen.set(key(item), item);
  }
  return [...seen.values()];
}

/** The ids among these that belong to active accounts. */
async function activeAmong(client: Client, ids: string[]) {
  if (ids.length === 0) return new Set<string>();
  const found = await client.user.findMany({
    where: { id: { in: [...new Set(ids)] }, ...ACTIVE },
    select: { id: true },
  });
  return new Set(found.map((user) => user.id));
}

async function deviceValues(
  client: Client,
  userId: string,
  since: Date
): Promise<BlockValue[]> {
  const links = await client.deviceUserLink.findMany({
    where: { userId },
    select: { didHash: true, kid: true, ipHash: true },
  });
  if (links.length === 0) return [];
  const records = await client.deviceRecord.findMany({
    where: { didHash: { in: links.map((link) => link.didHash) } },
    select: {
      didHash: true,
      kid: true,
      fpHash: true,
      osFamily: true,
      browser: true,
    },
  });
  const recordOf = new Map(records.map((record) => [record.didHash, record]));
  const fingerprints = firstOfEach(
    records.filter((record) => record.fpHash),
    (record) => record.fpHash!
  );
  const similar = fingerprints.length
    ? await client.deviceRecord.findMany({
        where: { fpHash: { in: fingerprints.map((r) => r.fpHash!) } },
        select: { didHash: true, fpHash: true, osFamily: true },
      })
    : [];
  const addresses = firstOfEach(
    links.filter((link) => link.ipHash),
    (link) => link.ipHash!
  );

  const seenElsewhere = { userId: { not: userId }, lastSeenAt: { gte: since } };
  const onSameDevices = await client.deviceUserLink.findMany({
    where: {
      didHash: {
        in: [...links, ...similar].map((row) => row.didHash),
      },
      ...seenElsewhere,
    },
    select: { didHash: true, userId: true },
  });
  const onSameAddresses = addresses.length
    ? await client.deviceUserLink.findMany({
        where: {
          ipHash: { in: addresses.map((link) => link.ipHash!) },
          ...seenElsewhere,
        },
        select: { ipHash: true, userId: true },
      })
    : [];
  const active = await activeAmong(
    client,
    [...onSameDevices, ...onSameAddresses].map((row) => row.userId)
  );
  const usersOn = (didHashes: Set<string>): string[] => [
    ...new Set(
      onSameDevices
        .filter((row) => didHashes.has(row.didHash) && active.has(row.userId))
        .map((row) => row.userId)
    ),
  ];

  const byCookie = firstOfEach(links, (link) => link.didHash).map(
    (link): BlockValue => ({
      kind: 'DEVICE_ID',
      stored: { valueHash: link.didHash, kid: link.kid },
      osFamily: null,
      browser: null,
      others: usersOn(new Set([link.didHash])),
    })
  );
  const byFingerprint = fingerprints.map(
    (record): BlockValue => ({
      kind: 'DEVICE_FP',
      stored: { valueHash: record.fpHash!, kid: record.kid },
      osFamily: record.osFamily,
      browser: null,
      others: usersOn(
        new Set(
          similar
            .filter(
              (other) =>
                other.fpHash === record.fpHash &&
                other.osFamily === record.osFamily
            )
            .map((other) => other.didHash)
        )
      ),
    })
  );
  const byAddress = addresses.map(
    (link): BlockValue => ({
      kind: 'IP',
      stored: { valueHash: link.ipHash!, kid: link.kid },
      osFamily: recordOf.get(link.didHash)?.osFamily ?? null,
      browser: recordOf.get(link.didHash)?.browser ?? null,
      others: [
        ...new Set(
          onSameAddresses
            .filter(
              (row) => row.ipHash === link.ipHash && active.has(row.userId)
            )
            .map((row) => row.userId)
        ),
      ],
    })
  );
  return [...byCookie, ...byFingerprint, ...byAddress];
}

async function emailValues(
  client: Client,
  userId: string
): Promise<BlockValue[]> {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  const email = user?.email;
  if (!email || email.toLowerCase().endsWith(PLACEHOLDER_EMAIL)) return [];
  const canonical = canonicalEmail(email);
  const at = canonical.lastIndexOf('@');
  const local = canonical.slice(0, at);
  const domain = canonical.slice(at + 1);
  const gmail = (GMAIL_DOMAINS as readonly string[]).includes(domain);
  const insensitive = 'insensitive' as const;
  // A broad query, narrowed by the rule itself: a Gmail address may be written with dots.
  const similar = await client.user.findMany({
    where: {
      id: { not: userId },
      ...ACTIVE,
      email: {
        startsWith: gmail ? local.slice(0, 1) : local,
        mode: insensitive,
      },
      OR: (gmail ? GMAIL_DOMAINS : [domain]).map((d) => ({
        email: { endsWith: `@${d}`, mode: insensitive },
      })),
    },
    select: { id: true, email: true },
  });
  return [
    {
      kind: 'EMAIL',
      text: identityValue('email', canonical),
      osFamily: null,
      browser: null,
      others: similar
        .filter((other) => canonicalEmail(other.email) === canonical)
        .map((other) => other.id),
    },
  ];
}

/** `Account` has no model in this service; one provider account belongs to one user only. */
async function socialValues(
  client: Client,
  userId: string
): Promise<BlockValue[]> {
  const accounts = await client.$queryRaw<
    { provider: string; providerAccountId: string }[]
  >`SELECT "provider", "providerAccountId" FROM "Account" WHERE "userId" = ${userId}`;
  return accounts.map((account) => ({
    kind: 'OAUTH_SUBJECT',
    text: identityValue(
      'social',
      socialSubject(account.provider, account.providerAccountId)
    ),
    osFamily: null,
    browser: null,
    others: [],
  }));
}

export async function blockValues(
  client: Client,
  userId: string,
  now = new Date()
): Promise<BlockValue[]> {
  const since = new Date(now.getTime() - RECENT_MS);
  // One after another: inside a transaction there is one connection.
  const devices = await deviceValues(client, userId, since);
  const email = await emailValues(client, userId);
  const social = await socialValues(client, userId);
  return [...devices, ...email, ...social];
}

export function candidatesOf(values: BlockValue[]): BlockCandidate[] {
  return TERMINATE_BLOCK_KINDS.flatMap((kind) => {
    const ofKind = values.filter((value) => value.kind === kind);
    if (ofKind.length === 0) return [];
    const others = new Set(ofKind.flatMap((value) => value.others)).size;
    return [{ kind, others, suggested: kind !== 'IP' || others === 0 }];
  });
}

export interface BlocklistWrite {
  values: BlockValue[];
  ticked: readonly TerminateBlockKind[];
  caseId: string;
  adminId: string;
  now: Date;
  ipMonths: number;
  hash: (text: string) => { hash: string; kid: string };
}

/** Writes the ticked entries. Returns the kinds written. */
export async function writeBlocklist(
  tx: Client,
  write: BlocklistWrite
): Promise<TerminateBlockKind[]> {
  const { caseId, adminId, now } = write;
  const ipEnds = new Date(now);
  ipEnds.setUTCMonth(ipEnds.getUTCMonth() + write.ipMonths);
  const chosen = write.values.filter((value) =>
    write.ticked.includes(value.kind)
  );

  for (const value of chosen) {
    let stored = value.stored;
    if (!stored) {
      const made = write.hash(value.text!);
      stored = { valueHash: made.hash, kid: made.kid };
    }
    const { valueHash, kid } = stored;
    const entry = {
      kid,
      osFamily: value.osFamily,
      browser: value.browser,
      shared: value.others.length >= SHARED_AT,
      createdBy: adminId,
      createdAt: now,
      expiresAt: value.kind === 'IP' ? ipEnds : null,
    };
    await tx.blockedIdentity.upsert({
      where: {
        kind_valueHash_caseId: { kind: value.kind, valueHash, caseId },
      },
      create: { caseId, kind: value.kind, valueHash, ...entry },
      // Terminated again after an undo: the revoked entry lives again.
      update: { ...entry, revokedAt: null, revokedBy: null },
    });
  }
  return TERMINATE_BLOCK_KINDS.filter((kind) =>
    chosen.some((value) => value.kind === kind)
  );
}
