/**
 * Records the browser an account signs up or signs in with, in `DeviceRecord` and
 * `DeviceUserLink`: keyed hashes, the operating-system and browser family, and dates. No raw
 * identifier is stored or logged.
 *
 * Best effort. The request is read while it is live and the database work runs in `after()`, so
 * a sign-in is neither delayed nor failed by it. Nothing here throws.
 *
 * @module lib/identity/record
 */

import 'server-only';

import { cookies, headers } from 'next/headers';
import { after } from 'next/server';

import { identityValue } from '@trading-alerts/types/user-ban';
import {
  CLIENT_IP_PROFILE_VERCEL,
  resolveClientIp,
  type UbKeyring,
} from '@trading-alerts/types/user-ban-server';

import { prisma } from '@/lib/db/prisma';
import { osFamilyOf } from '@/lib/sample-code/device-traits';
import { parseUserAgent } from '@/lib/security/device-detection';

import {
  DEVICE_COOKIE_NAME,
  DIGEST_COOKIE_NAME,
  identityKeyring,
  readDeviceId,
  readDigestCookie,
} from './device-cookies';
import { isIdentityCaptureOn } from './setting';

export type IdentityKind = 'SIGNUP' | 'LOGIN';

export interface IdentityInput {
  userId: string;
  kind: IdentityKind;
  deviceCookie: string | undefined;
  digestCookie: string | undefined;
  userAgent: string | null;
  /** Only an address the platform vouches for. */
  ip: string | null;
}

/** Longer user agents are cut here. */
const MAX_USER_AGENT_LENGTH = 512;

/** One value hashed under one key, prefixed with its kind, as the key ring asks. */
function hashOf(
  keyring: UbKeyring,
  kid: string,
  kind: 'fp' | 'ua' | 'ip',
  value: string
): string {
  return keyring
    .hmacCandidates(identityValue(kind, value))
    .find((candidate) => candidate.kid === kid)!.hash;
}

async function write(
  input: IdentityInput,
  keyring: UbKeyring,
  deviceId: string
): Promise<void> {
  // A row made before a key rotation is carried on under its own key.
  const candidates = keyring.hmacCandidates(identityValue('did', deviceId));
  const existing = await prisma.deviceRecord.findFirst({
    where: { didHash: { in: candidates.map((candidate) => candidate.hash) } },
    select: { didHash: true },
  });
  const { hash: didHash, kid } =
    candidates.find((candidate) => candidate.hash === existing?.didHash) ??
    candidates[0]!;

  const userAgent = input.userAgent?.slice(0, MAX_USER_AGENT_LENGTH);
  const digest = readDigestCookie(keyring, input.digestCookie);
  const lastSeenAt = new Date();

  // What this request does not say keeps its stored value.
  const seen = {
    lastSeenAt,
    ...(userAgent && {
      osFamily: osFamilyOf(userAgent),
      browser: parseUserAgent(userAgent).browser.toLowerCase(),
      uaHash: hashOf(keyring, kid, 'ua', userAgent),
    }),
    ...(digest && { fpHash: hashOf(keyring, kid, 'fp', digest) }),
  };
  await prisma.deviceRecord.upsert({
    where: { didHash },
    create: { didHash, kid, ...seen },
    update: seen,
  });

  const address = input.ip
    ? { ipHash: hashOf(keyring, kid, 'ip', input.ip) }
    : {};
  await prisma.deviceUserLink.upsert({
    where: { didHash_userId: { didHash, userId: input.userId } },
    create: {
      didHash,
      userId: input.userId,
      kid,
      kind: input.kind,
      lastSeenAt,
      ...address,
    },
    update: { lastSeenAt, ...address },
  });
}

/** Writes the record, if the setting is on and the browser carries a cookie this server signed. */
export async function recordIdentity(input: IdentityInput): Promise<void> {
  try {
    if (!(await isIdentityCaptureOn())) return;
    const keyring = identityKeyring();
    if (!keyring) return;
    const deviceId = readDeviceId(keyring, input.deviceCookie);
    if (!deviceId) return;
    await write(input, keyring, deviceId);
  } catch (error) {
    // The name and code only: a database message can quote the values it was given.
    console.warn(
      '[identity] not recorded:',
      error instanceof Error ? error.name : 'unknown',
      (error as { code?: string } | null)?.code ?? ''
    );
  }
}

/** Called at a sign-up or sign-in. Reads the request now; the rest runs after the response. */
export async function scheduleIdentityRecord(
  userId: string,
  kind: IdentityKind
): Promise<void> {
  try {
    const jar = await cookies();
    const deviceCookie = jar.get(DEVICE_COOKIE_NAME)?.value;
    // No cookie, nothing to record: the case of every browser while the setting is off.
    if (!deviceCookie) return;

    const requestHeaders = await headers();
    const client = resolveClientIp(requestHeaders, CLIENT_IP_PROFILE_VERCEL);
    const input: IdentityInput = {
      userId,
      kind,
      deviceCookie,
      digestCookie: jar.get(DIGEST_COOKIE_NAME)?.value,
      userAgent: requestHeaders.get('user-agent'),
      ip: client.trusted ? client.ip : null,
    };
    after(() => recordIdentity(input));
  } catch (error) {
    console.warn(
      '[identity] not scheduled:',
      error instanceof Error ? error.name : 'unknown'
    );
  }
}
